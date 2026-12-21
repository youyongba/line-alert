import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  BASE_NETWORK,
  PAYMENT_MICRO_SUFFIX_MAX,
  PAYMENT_ORDER_TTL_MS,
  WEBHOOK_PLANS,
} from '../shared/constants.js';
import {
  computeNewExpiry,
  findMatchingUsdcTransferLog,
  formatUsdcUnits,
  getWebhookPlan,
  isValidEvmAddress,
  normalizeHexAddress,
  normalizeTxHash,
} from '../shared/billingMath.js';
import { requireAuth } from './auth.js';
import { config } from './config.js';
import { getDb, runInTransaction } from './db.js';
import { generateId } from './security.js';

const MAX_ACTIVE_PENDING_ORDERS_PER_USER = 3;
const ORDER_REUSE_MIN_REMAINING_MS = 5 * 60 * 1000;
const BLOCK_CLOCK_SKEW_BEFORE_MS = 2 * 60 * 1000;
const BLOCK_GRACE_AFTER_EXPIRY_MS = 5 * 60 * 1000;
const SUFFIX_RESERVATION_WINDOW_MS = 24 * 60 * 60 * 1000;
const RPC_TIMEOUT_MS = 12_000;

const billingRateBuckets = new Map();
let cachedVerifiedRpc = { url: null, checkedAt: 0 };

function checkRateLimit(key, limit, windowMs = 60_000) {
  const now = Date.now();
  if (billingRateBuckets.size > 2000) {
    for (const [k, stamps] of billingRateBuckets.entries()) {
      if (stamps.every((t) => now - t >= windowMs)) {
        billingRateBuckets.delete(k);
      }
    }
  }
  const list = (billingRateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    billingRateBuckets.set(key, list);
    return false;
  }
  list.push(now);
  billingRateBuckets.set(key, list);
  return true;
}

export function getPublicBillingConfig() {
  return {
    configured: Boolean(config.baseUsdcRecipient),
    chainId: BASE_NETWORK.chainId,
    chainIdHex: BASE_NETWORK.chainIdHex,
    networkName: BASE_NETWORK.displayName,
    tokenSymbol: BASE_NETWORK.tokenSymbol,
    tokenDecimals: BASE_NETWORK.tokenDecimals,
    usdcContract: config.baseUsdcContract,
    recipientAddress: config.baseUsdcRecipient,
    explorerUrl: BASE_NETWORK.explorerUrl,
    requiredConfirmations: config.basePaymentConfirmations,
    orderTtlMs: PAYMENT_ORDER_TTL_MS,
    walletConnectProjectId: config.walletConnectProjectId,
    plans: WEBHOOK_PLANS,
  };
}

export function getUserWebhookAccess(userId, nowMs = Date.now()) {
  const row = getDb()
    .prepare('SELECT webhook_access_until FROM users WHERE id = ? LIMIT 1')
    .get(userId);
  const expiresAt =
    row && row.webhook_access_until !== null && row.webhook_access_until !== undefined
      ? Number(row.webhook_access_until)
      : null;
  const active = expiresAt !== null && expiresAt > nowMs;
  return {
    active,
    expiresAt,
    remainingMs: active ? expiresAt - nowMs : 0,
  };
}

export function hasWebhookAccess(userId, nowMs = Date.now()) {
  return getUserWebhookAccess(userId, nowMs).active;
}

export function requireWebhookAccess(req, res, next) {
  const userId = req.auth?.userId;
  if (!userId) {
    res.status(401).json({ error: '请先登录', code: 'UNAUTHORIZED' });
    return;
  }
  const access = getUserWebhookAccess(userId);
  if (!access.active) {
    res.status(402).json({
      error: '请先通过 Base 主网 USDC 支付解锁 Webhook 使用权限',
      code: 'WEBHOOK_ACCESS_REQUIRED',
      access,
    });
    return;
  }
  next();
}

function mapOrder(row) {
  const plan = getWebhookPlan(row.plan_id);
  return {
    id: String(row.id),
    planId: String(row.plan_id),
    planName: plan ? plan.name : String(row.plan_id),
    chainId: Number(row.chain_id),
    tokenContract: String(row.token_contract),
    tokenSymbol: String(row.token_symbol),
    recipientAddress: String(row.recipient_address),
    payerAddress: row.payer_address === null ? null : String(row.payer_address),
    baseAmountUnits: Number(row.base_amount_units),
    expectedAmountUnits: Number(row.expected_amount_units),
    expectedAmountDisplay: formatUsdcUnits(row.expected_amount_units),
    durationMs: Number(row.duration_ms),
    status: String(row.status),
    txHash: row.tx_hash === null ? null : String(row.tx_hash),
    logIndex: row.log_index === null ? null : Number(row.log_index),
    confirmedFrom: row.confirmed_from === null ? null : String(row.confirmed_from),
    blockNumber: row.block_number === null ? null : Number(row.block_number),
    blockTimestamp: row.block_timestamp === null ? null : Number(row.block_timestamp),
    grantedFrom: row.granted_from === null ? null : Number(row.granted_from),
    grantedUntil: row.granted_until === null ? null : Number(row.granted_until),
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    confirmedAt: row.confirmed_at === null ? null : Number(row.confirmed_at),
  };
}

function expireStaleOrders(db, userId, nowMs) {
  db.prepare(
    `UPDATE payment_orders
     SET status = 'expired', updated_at = ?
     WHERE user_id = ? AND status = 'pending' AND expires_at <= ?`,
  ).run(nowMs, userId, nowMs);
}

function pickUniqueExpectedAmount(db, baseAmountUnits, nowMs) {
  const cutoff = nowMs - SUFFIX_RESERVATION_WINDOW_MS;
  const rows = db
    .prepare(
      `SELECT expected_amount_units FROM payment_orders
       WHERE expected_amount_units > ? AND expected_amount_units <= ?
         AND (status = 'pending' OR created_at >= ?)`,
    )
    .all(baseAmountUnits, baseAmountUnits + PAYMENT_MICRO_SUFFIX_MAX, cutoff);
  const used = new Set(rows.map((r) => Number(r.expected_amount_units)));
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const suffix = crypto.randomInt(1, PAYMENT_MICRO_SUFFIX_MAX + 1);
    const candidate = baseAmountUnits + suffix;
    if (!used.has(candidate)) return candidate;
  }
  for (let suffix = 1; suffix <= PAYMENT_MICRO_SUFFIX_MAX; suffix += 1) {
    const candidate = baseAmountUnits + suffix;
    if (!used.has(candidate)) return candidate;
  }
  return null;
}

export async function callBaseRpc(method, params = [], rpcUrl = config.baseRpcUrl) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Base RPC 请求失败（HTTP ${res.status}）`);
  }
  const json = await res.json();
  if (json.error) {
    throw new Error(json.error.message || 'Base RPC 返回错误');
  }
  return json.result;
}

function parseHexInt(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]+$/.test(hex)) return null;
  const val = Number.parseInt(hex, 16);
  return Number.isSafeInteger(val) ? val : null;
}

/**
 * Verifies an ERC-20 `USDC.transfer` transaction against Base mainnet JSON-RPC.
 * Accepts an injectable `rpcCall` so unit tests can exercise every rejection branch.
 */
export async function verifyOnChainTransfer({
  order,
  txHash,
  requiredConfirmations = config.basePaymentConfirmations,
  rpcCall = callBaseRpc,
  skipChainCache = false,
}) {
  const normalizedHash = normalizeTxHash(txHash);
  if (!normalizedHash) {
    return { ok: false, retryable: false, error: '交易哈希格式无效，请输入 0x 开头的 64 位十六进制哈希' };
  }

  try {
    const now = Date.now();
    if (skipChainCache || cachedVerifiedRpc.url !== config.baseRpcUrl || now - cachedVerifiedRpc.checkedAt > 5 * 60_000) {
      const chainIdHex = await rpcCall('eth_chainId', []);
      const chainId = parseHexInt(chainIdHex);
      if (chainId !== BASE_NETWORK.chainId) {
        return {
          ok: false,
          retryable: false,
          error: `服务端 RPC 网络不匹配（期望 Base 主网 ${BASE_NETWORK.chainId}，实际 ${chainId ?? '未知'}）`,
        };
      }
      if (!skipChainCache) {
        cachedVerifiedRpc = { url: config.baseRpcUrl, checkedAt: now };
      }
    }

    const receipt = await rpcCall('eth_getTransactionReceipt', [normalizedHash]);
    if (!receipt) {
      return {
        ok: false,
        retryable: true,
        error: 'Base 主网尚未打包该交易，请等待几秒后重试验证',
      };
    }

    if (String(receipt.status).toLowerCase() !== '0x1') {
      return {
        ok: false,
        retryable: false,
        error: '该笔交易在链上执行失败（reverted），无法用于解锁',
      };
    }

    const receiptBlock = parseHexInt(receipt.blockNumber);
    if (receiptBlock === null) {
      return { ok: false, retryable: true, error: '交易尚在确认中，请稍后重试' };
    }

    const latestBlockHex = await rpcCall('eth_blockNumber', []);
    const latestBlock = parseHexInt(latestBlockHex);
    const confirmations = latestBlock !== null ? latestBlock - receiptBlock + 1 : 0;
    if (confirmations < requiredConfirmations) {
      return {
        ok: false,
        retryable: true,
        confirmations,
        requiredConfirmations,
        error: `交易正在等待区块确认（当前 ${Math.max(0, confirmations)} / ${requiredConfirmations}），请稍后重试`,
      };
    }

    const block = await rpcCall('eth_getBlockByNumber', [receipt.blockNumber, false]);
    const blockTsSec = parseHexInt(block?.timestamp);
    if (blockTsSec === null) {
      return { ok: false, retryable: true, error: '暂时无法读取区块时间戳，请稍后重试' };
    }
    const blockTimestampMs = blockTsSec * 1000;
    if (blockTimestampMs < order.createdAt - BLOCK_CLOCK_SKEW_BEFORE_MS) {
      return {
        ok: false,
        retryable: false,
        error: '该笔交易发生在订单创建之前，不能重复使用历史转账记录',
      };
    }
    if (blockTimestampMs > order.expiresAt + BLOCK_GRACE_AFTER_EXPIRY_MS) {
      return {
        ok: false,
        retryable: false,
        error: '该笔交易打包时间已超过订单有效期，请重新创建订单后再支付',
      };
    }

    const match = findMatchingUsdcTransferLog({
      logs: receipt.logs,
      usdcContract: order.tokenContract,
      recipientAddress: order.recipientAddress,
      expectedAmountUnits: BigInt(order.expectedAmountUnits),
      payerAddress: order.payerAddress,
    });

    if (!match.matched) {
      if (match.reason === 'WRONG_TOKEN') {
        return {
          ok: false,
          retryable: false,
          error: '检测到转入收款地址的代币不是 Base 主网原生 USDC，请确认合约地址后重新转账',
        };
      }
      if (match.reason === 'WRONG_AMOUNT') {
        return {
          ok: false,
          retryable: false,
          error: `转账金额不匹配：订单精确应付 ${formatUsdcUnits(order.expectedAmountUnits)} USDC，链上实收 ${formatUsdcUnits(match.observedValue)} USDC`,
        };
      }
      if (match.reason === 'WRONG_PAYER') {
        return {
          ok: false,
          retryable: false,
          error: `付款钱包地址与订单绑定地址不一致（链上为 ${match.observedFrom}）`,
        };
      }
      return {
        ok: false,
        retryable: false,
        error: '该笔交易中未找到转入指定收款地址的 Base 主网 USDC.transfer 记录',
      };
    }

    return {
      ok: true,
      txHash: normalizedHash,
      logIndex: match.matched.logIndex,
      confirmedFrom: match.matched.from,
      blockNumber: receiptBlock,
      blockTimestamp: blockTimestampMs,
    };
  } catch (err) {
    const safeMsg =
      err instanceof Error ? err.message.replace(/https?:\/\/\S+/gi, '[RPC]') : '';
    return {
      ok: false,
      retryable: true,
      error:
        err instanceof Error && err.name === 'TimeoutError'
          ? '连接 Base 主网 RPC 节点超时，请稍后重试'
          : safeMsg
            ? `链上查询暂时失败：${safeMsg}`
            : '链上查询暂时失败，请稍后重试',
    };
  }
}

const createOrderSchema = z.object({
  planId: z.enum(['24h', '7d', '30d'], { message: '请选择有效的解锁套餐' }),
  payerAddress: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine((v) => v === null || isValidEvmAddress(v), '付款钱包地址格式无效（需为 0x 开头的 40 位十六进制地址）'),
});

const verifyOrderSchema = z.object({
  txHash: z.string().trim().min(10, '请输入交易哈希（Tx Hash）'),
});

export function createBillingRouter({ onAccessRevoked } = {}) {
  const router = Router();

  router.get('/status', requireAuth, (req, res) => {
    const userId = req.auth.userId;
    const nowMs = Date.now();
    const db = getDb();
    expireStaleOrders(db, userId, nowMs);
    const rows = db
      .prepare('SELECT * FROM payment_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(userId);
    const orders = rows.map(mapOrder);
    const activeOrder = orders.find((o) => o.status === 'pending' && o.expiresAt > nowMs) ?? null;
    res.json({
      config: getPublicBillingConfig(),
      access: getUserWebhookAccess(userId, nowMs),
      activeOrder,
      orders,
    });
  });

  router.post('/orders', requireAuth, (req, res) => {
    const userId = req.auth.userId;
    if (!checkRateLimit(`order:${userId}`, 10, 60_000)) {
      res.status(429).json({ error: '创建订单过于频繁，请稍后再试' });
      return;
    }
    const db = getDb();
    const userRow = db.prepare('SELECT is_demo FROM users WHERE id = ? LIMIT 1').get(userId);
    if (!userRow) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }
    if (Number(userRow.is_demo) === 1) {
      res.status(403).json({
        error: '临时体验账号在会话失效后无法找回，请先退出并注册正式邮箱账号后再发起 USDC 支付',
        code: 'DEMO_ACCOUNT_CANNOT_PAY',
      });
      return;
    }
    if (!config.baseUsdcRecipient) {
      res.status(503).json({
        error: '支付通道尚未配置收款地址，请联系管理员在服务端环境变量中设置 BASE_USDC_RECIPIENT',
        code: 'BILLING_NOT_CONFIGURED',
      });
      return;
    }

    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '订单参数无效' });
      return;
    }
    const plan = getWebhookPlan(parsed.data.planId);
    if (!plan) {
      res.status(400).json({ error: '无效的解锁套餐' });
      return;
    }
    const payerAddress = parsed.data.payerAddress ? normalizeHexAddress(parsed.data.payerAddress) : null;
    const nowMs = Date.now();

    const outcome = runInTransaction((tx) => {
      expireStaleOrders(tx, userId, nowMs);
      const pendingRows = tx
        .prepare(
          `SELECT * FROM payment_orders
           WHERE user_id = ? AND status = 'pending' AND expires_at > ?
           ORDER BY created_at DESC`,
        )
        .all(userId, nowMs);

      const reusable = pendingRows.find(
        (r) =>
          r.plan_id === plan.id &&
          (r.payer_address ?? null) === payerAddress &&
          Number(r.expires_at) - nowMs >= ORDER_REUSE_MIN_REMAINING_MS,
      );
      if (reusable) {
        return { kind: 'reused', row: reusable };
      }

      if (pendingRows.length >= MAX_ACTIVE_PENDING_ORDERS_PER_USER) {
        return { kind: 'too_many' };
      }

      const expectedAmountUnits = pickUniqueExpectedAmount(tx, plan.baseAmountUnits, nowMs);
      if (expectedAmountUnits === null) {
        return { kind: 'busy' };
      }

      const id = generateId('ord');
      const expiresAt = nowMs + PAYMENT_ORDER_TTL_MS;
      tx.prepare(
        `INSERT INTO payment_orders (
          id, user_id, plan_id, chain_id, token_contract, token_symbol,
          recipient_address, payer_address, base_amount_units, expected_amount_units,
          duration_ms, status, created_at, expires_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      ).run(
        id,
        userId,
        plan.id,
        BASE_NETWORK.chainId,
        config.baseUsdcContract,
        BASE_NETWORK.tokenSymbol,
        config.baseUsdcRecipient,
        payerAddress,
        plan.baseAmountUnits,
        expectedAmountUnits,
        plan.durationMs,
        nowMs,
        expiresAt,
        nowMs,
      );
      const created = tx.prepare('SELECT * FROM payment_orders WHERE id = ?').get(id);
      return { kind: 'created', row: created };
    });

    if (outcome.kind === 'too_many') {
      res.status(409).json({ error: '您已有未完成的待支付订单，请先完成或取消旧订单后再创建' });
      return;
    }
    if (outcome.kind === 'busy') {
      res.status(503).json({ error: '当前支付队列繁忙，请稍后再试' });
      return;
    }
    res.status(outcome.kind === 'created' ? 201 : 200).json({
      order: mapOrder(outcome.row),
      reused: outcome.kind === 'reused',
      config: getPublicBillingConfig(),
    });
  });

  router.post('/orders/:id/verify', requireAuth, async (req, res) => {
    const userId = req.auth.userId;
    if (!checkRateLimit(`verify:${userId}`, 25, 60_000)) {
      res.status(429).json({ error: '验证请求过于频繁，请稍后再试' });
      return;
    }
    if (!config.baseUsdcRecipient) {
      res.status(503).json({
        error: '支付通道尚未配置收款地址',
        code: 'BILLING_NOT_CONFIGURED',
      });
      return;
    }

    const orderId = String(req.params.id || '');
    const parsed = verifyOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '请提供有效的交易哈希' });
      return;
    }
    const txHash = normalizeTxHash(parsed.data.txHash);
    if (!txHash) {
      res.status(400).json({ error: '交易哈希格式无效，请输入 0x 开头的 64 位十六进制哈希' });
      return;
    }

    const db = getDb();
    const row = db
      .prepare('SELECT * FROM payment_orders WHERE id = ? AND user_id = ? LIMIT 1')
      .get(orderId, userId);
    if (!row) {
      res.status(404).json({ error: '支付订单不存在' });
      return;
    }
    if (row.status === 'confirmed') {
      res.json({
        ok: true,
        order: mapOrder(row),
        access: getUserWebhookAccess(userId),
      });
      return;
    }
    if (row.status === 'cancelled') {
      res.status(400).json({ error: '该订单已取消，请重新创建订单' });
      return;
    }

    const nowMs = Date.now();
    // Allow brief grace window after expiry in case the user broadcast just in time.
    if (row.status === 'expired' && nowMs > Number(row.expires_at) + BLOCK_GRACE_AFTER_EXPIRY_MS) {
      res.status(400).json({ error: '该订单已过期，请重新创建订单' });
      return;
    }

    const consumed = db
      .prepare('SELECT order_id FROM consumed_tx_hashes WHERE tx_hash = ? LIMIT 1')
      .get(txHash);
    if (consumed && consumed.order_id !== orderId) {
      res.status(409).json({ error: '该笔交易哈希已被核销，无法重复使用' });
      return;
    }

    const duplicate = db
      .prepare('SELECT id FROM payment_orders WHERE tx_hash = ? LIMIT 1')
      .get(txHash);
    if (duplicate && duplicate.id !== orderId) {
      res.status(409).json({ error: '该笔交易哈希已被其他订单核销，无法重复使用' });
      return;
    }

    const mapped = mapOrder(row);
    const verified = await verifyOnChainTransfer({
      order: mapped,
      txHash,
    });

    if (!verified.ok) {
      res.status(verified.retryable ? 202 : 400).json({
        ok: false,
        retryable: Boolean(verified.retryable),
        error: verified.error,
        confirmations: verified.confirmations ?? null,
        requiredConfirmations: verified.requiredConfirmations ?? null,
      });
      return;
    }

    const commitTime = Date.now();
    const result = runInTransaction((tx) => {
      const fresh = tx
        .prepare('SELECT * FROM payment_orders WHERE id = ? AND user_id = ? LIMIT 1')
        .get(orderId, userId);
      if (!fresh) return { kind: 'missing' };
      if (fresh.status === 'confirmed') {
        return { kind: 'already_confirmed', row: fresh };
      }
      if (fresh.status === 'cancelled') {
        return { kind: 'cancelled' };
      }
      const existingConsumed = tx
        .prepare('SELECT order_id FROM consumed_tx_hashes WHERE tx_hash = ? LIMIT 1')
        .get(verified.txHash);
      if (existingConsumed && existingConsumed.order_id !== orderId) {
        return { kind: 'duplicate' };
      }
      const existingTx = tx
        .prepare('SELECT id FROM payment_orders WHERE tx_hash = ? LIMIT 1')
        .get(verified.txHash);
      if (existingTx && existingTx.id !== orderId) {
        return { kind: 'duplicate' };
      }

      const userRow = tx
        .prepare('SELECT webhook_access_until FROM users WHERE id = ? LIMIT 1')
        .get(userId);
      const currentUntil =
        userRow && userRow.webhook_access_until !== null ? Number(userRow.webhook_access_until) : null;
      const grantedFrom = currentUntil !== null && currentUntil > commitTime ? currentUntil : commitTime;
      const grantedUntil = computeNewExpiry(currentUntil, Number(fresh.duration_ms), commitTime);

      tx.prepare('UPDATE users SET webhook_access_until = ? WHERE id = ?').run(grantedUntil, userId);
      tx.prepare(
        `INSERT OR IGNORE INTO consumed_tx_hashes (tx_hash, user_id, order_id, consumed_at)
         VALUES (?, ?, ?, ?)`,
      ).run(verified.txHash, userId, orderId, commitTime);
      tx.prepare(
        `UPDATE payment_orders
         SET status = 'confirmed',
             tx_hash = ?,
             log_index = ?,
             confirmed_from = ?,
             block_number = ?,
             block_timestamp = ?,
             granted_from = ?,
             granted_until = ?,
             confirmed_at = ?,
             updated_at = ?
         WHERE id = ? AND user_id = ?`,
      ).run(
        verified.txHash,
        verified.logIndex,
        verified.confirmedFrom,
        verified.blockNumber,
        verified.blockTimestamp,
        grantedFrom,
        grantedUntil,
        commitTime,
        commitTime,
        orderId,
        userId,
      );
      const updated = tx.prepare('SELECT * FROM payment_orders WHERE id = ?').get(orderId);
      return { kind: 'confirmed', row: updated };
    });

    if (result.kind === 'duplicate') {
      res.status(409).json({ error: '该笔交易哈希已被其他订单核销，无法重复使用' });
      return;
    }
    if (result.kind === 'cancelled' || result.kind === 'missing') {
      res.status(400).json({ error: '订单状态已变更，无法核销' });
      return;
    }

    res.json({
      ok: true,
      order: mapOrder(result.row),
      access: getUserWebhookAccess(userId),
    });
  });

  router.post('/orders/:id/cancel', requireAuth, (req, res) => {
    const userId = req.auth.userId;
    const orderId = String(req.params.id || '');
    const nowMs = Date.now();
    const db = getDb();
    const result = db
      .prepare(
        `UPDATE payment_orders
         SET status = 'cancelled', updated_at = ?
         WHERE id = ? AND user_id = ? AND status = 'pending'`,
      )
      .run(nowMs, orderId, userId);
    if (result.changes === 0) {
      res.status(404).json({ error: '未找到可取消的待支付订单' });
      return;
    }
    const row = db.prepare('SELECT * FROM payment_orders WHERE id = ?').get(orderId);
    res.json({ ok: true, order: mapOrder(row) });
  });

  router.post('/access/revoke', requireAuth, (req, res) => {
    const userId = req.auth.userId;
    if (!checkRateLimit(`revoke:${userId}`, 15, 60_000)) {
      res.status(429).json({ error: '操作过于频繁，请稍后再试' });
      return;
    }
    const found = runInTransaction((tx) => {
      const userRow = tx.prepare('SELECT id FROM users WHERE id = ? LIMIT 1').get(userId);
      if (!userRow) return false;
      tx.prepare('UPDATE users SET webhook_access_until = NULL WHERE id = ?').run(userId);
      return true;
    });
    if (!found) {
      res.status(404).json({ error: '用户不存在' });
      return;
    }
    const cancelledDeliveries = Number(onAccessRevoked?.(userId) ?? 0);
    res.json({
      ok: true,
      access: getUserWebhookAccess(userId),
      cancelledDeliveries,
    });
  });

  router.delete('/orders/:id', requireAuth, (req, res) => {
    const userId = req.auth.userId;
    if (!checkRateLimit(`del-order:${userId}`, 30, 60_000)) {
      res.status(429).json({ error: '删除请求过于频繁，请稍后再试' });
      return;
    }
    const orderId = String(req.params.id || '');
    const nowMs = Date.now();
    const outcome = runInTransaction((tx) => {
      expireStaleOrders(tx, userId, nowMs);
      const row = tx
        .prepare('SELECT id, status FROM payment_orders WHERE id = ? AND user_id = ? LIMIT 1')
        .get(orderId, userId);
      if (!row) return { kind: 'missing' };
      if (row.status === 'pending') return { kind: 'pending' };
      tx.prepare('DELETE FROM payment_orders WHERE id = ? AND user_id = ?').run(orderId, userId);
      return { kind: 'deleted' };
    });
    if (outcome.kind === 'missing') {
      res.status(404).json({ error: '支付订单不存在' });
      return;
    }
    if (outcome.kind === 'pending') {
      res.status(409).json({ error: '待支付订单请先取消后再删除' });
      return;
    }
    res.json({ ok: true, deletedId: orderId });
  });

  router.delete('/orders', requireAuth, (req, res) => {
    const userId = req.auth.userId;
    if (!checkRateLimit(`del-orders:${userId}`, 15, 60_000)) {
      res.status(429).json({ error: '清理请求过于频繁，请稍后再试' });
      return;
    }
    const nowMs = Date.now();
    const deletedCount = runInTransaction((tx) => {
      expireStaleOrders(tx, userId, nowMs);
      const result = tx
        .prepare(
          `DELETE FROM payment_orders
           WHERE user_id = ? AND status IN ('cancelled', 'expired')`,
        )
        .run(userId);
      return Number(result.changes);
    });
    res.json({ ok: true, deletedCount });
  });

  return router;
}
