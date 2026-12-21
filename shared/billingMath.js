/**
 * Pure ERC-20 USDC.transfer encoding, Transfer log decoding, amount formatting,
 * and subscription expiry calculations shared between server and browser.
 * Uses relative imports and zero DOM/Node-only APIs so `node --test` runs directly.
 */
import { BASE_NETWORK, WEBHOOK_PLANS } from './constants.js';

export const ERC20_TRANSFER_SELECTOR = '0xa9059cbb';
export const ERC20_TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const UINT256_MAX = (1n << 256n) - 1n;

export function isValidEvmAddress(value) {
  return typeof value === 'string' && ADDRESS_RE.test(value.trim());
}

export function isValidTxHash(value) {
  return typeof value === 'string' && TX_HASH_RE.test(value.trim());
}

export function normalizeHexAddress(value) {
  if (!isValidEvmAddress(value)) return null;
  return value.trim().toLowerCase();
}

export function normalizeTxHash(value) {
  if (!isValidTxHash(value)) return null;
  return value.trim().toLowerCase();
}

export function getWebhookPlan(planId) {
  return WEBHOOK_PLANS.find((plan) => plan.id === planId) ?? null;
}

/**
 * ABI-encodes ERC-20 `transfer(address to, uint256 value)` calldata.
 */
export function encodeErc20TransferData(toAddress, amountUnits) {
  const normalizedTo = normalizeHexAddress(toAddress);
  if (!normalizedTo) {
    throw new Error('无效的收款地址');
  }
  const amount = typeof amountUnits === 'bigint' ? amountUnits : BigInt(amountUnits);
  if (amount <= 0n || amount > UINT256_MAX) {
    throw new Error('转账金额超出 uint256 有效范围');
  }
  const paddedTo = normalizedTo.slice(2).padStart(64, '0');
  const paddedAmount = amount.toString(16).padStart(64, '0');
  return `${ERC20_TRANSFER_SELECTOR}${paddedTo}${paddedAmount}`;
}

/**
 * Builds an EIP-681 payment URI for ERC-20 transfer (compatible with mobile wallets).
 */
export function buildEip681TransferUri({
  usdcContract,
  chainId = BASE_NETWORK.chainId,
  recipientAddress,
  amountUnits,
}) {
  const contract = normalizeHexAddress(usdcContract);
  const recipient = normalizeHexAddress(recipientAddress);
  if (!contract || !recipient) return '';
  const amount = typeof amountUnits === 'bigint' ? amountUnits : BigInt(amountUnits);
  return `ethereum:${contract}@${chainId}/transfer?address=${recipient}&uint256=${amount.toString(10)}`;
}

/**
 * Parses hex ("0x2105") or numeric/decimal ("8453" / 8453) EVM chain identifiers.
 */
export function parseEvmChainId(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (/^0x[0-9a-fA-F]+$/i.test(trimmed)) {
    const n = Number.parseInt(trimmed, 16);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  if (/^\d+$/.test(trimmed)) {
    const n = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

/**
 * Builds HTTPS universal deep-link URLs for popular mobile wallets from a WalletConnect v2 URI.
 */
export function buildMobileWalletLinks(wcUri) {
  if (typeof wcUri !== 'string') return [];
  const trimmed = wcUri.trim();
  if (!trimmed.startsWith('wc:') || trimmed.length > 2048) return [];
  const encoded = encodeURIComponent(trimmed);
  return [
    { id: 'metamask', name: 'MetaMask', href: `https://metamask.app.link/wc?uri=${encoded}` },
    { id: 'trust', name: 'Trust Wallet', href: `https://link.trustwallet.com/wc?uri=${encoded}` },
    { id: 'coinbase', name: 'Coinbase Wallet', href: `https://go.cb-w.com/wc?uri=${encoded}` },
    { id: 'rainbow', name: 'Rainbow', href: `https://rnbwapp.com/wc?uri=${encoded}` },
    { id: 'imtoken', name: 'imToken', href: `https://connect.token.im/wc?uri=${encoded}` },
  ];
}

/**
 * Formats integer USDC atomic units (6 decimals) using exact BigInt arithmetic.
 */
export function formatUsdcUnits(amountUnits, { trimTrailingZeros = false } = {}) {
  const units = typeof amountUnits === 'bigint' ? amountUnits : BigInt(Math.trunc(Number(amountUnits) || 0));
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const scale = 10n ** BigInt(BASE_NETWORK.tokenDecimals);
  const whole = abs / scale;
  let frac = (abs % scale).toString(10).padStart(BASE_NETWORK.tokenDecimals, '0');
  if (trimTrailingZeros) {
    frac = frac.replace(/0+$/, '');
    if (frac.length === 0) return `${negative ? '-' : ''}${whole.toString(10)}`;
    if (frac.length < 2) frac = frac.padEnd(2, '0');
  }
  return `${negative ? '-' : ''}${whole.toString(10)}.${frac}`;
}

function decodeTopicAddress(topic) {
  if (typeof topic !== 'string' || !BYTES32_RE.test(topic)) return null;
  // Upper 12 bytes (24 hex chars) of an indexed address must be zero-padded.
  if (!/^0{24}$/.test(topic.slice(2, 26))) return null;
  return `0x${topic.slice(26).toLowerCase()}`;
}

function parseHexUint(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]+$/.test(hex)) return null;
  return BigInt(hex);
}

/**
 * Decodes a standard ERC-20 `Transfer(address indexed from, address indexed to, uint256 value)` log.
 */
export function decodeErc20TransferLog(log) {
  if (!log || typeof log !== 'object') return null;
  if (log.removed === true) return null;
  const contract = normalizeHexAddress(log.address);
  if (!contract) return null;
  if (!Array.isArray(log.topics) || log.topics.length !== 3) return null;
  if (String(log.topics[0]).toLowerCase() !== ERC20_TRANSFER_TOPIC) return null;
  const from = decodeTopicAddress(log.topics[1]);
  const to = decodeTopicAddress(log.topics[2]);
  if (!from || !to) return null;
  if (typeof log.data !== 'string' || !BYTES32_RE.test(log.data)) return null;
  const value = parseHexUint(log.data);
  if (value === null) return null;
  const logIndexBig = parseHexUint(log.logIndex ?? '0x0');
  return {
    contract,
    from,
    to,
    value,
    logIndex: logIndexBig === null ? 0 : Number(logIndexBig),
  };
}

/**
 * Searches transaction receipt logs for the canonical Base USDC Transfer matching an order.
 * Returns `{ matched, reason, transfersToRecipient }`.
 */
export function findMatchingUsdcTransferLog({
  logs,
  usdcContract,
  recipientAddress,
  expectedAmountUnits,
  payerAddress = null,
}) {
  const targetContract = normalizeHexAddress(usdcContract);
  const targetRecipient = normalizeHexAddress(recipientAddress);
  const targetPayer = payerAddress ? normalizeHexAddress(payerAddress) : null;
  const expected =
    typeof expectedAmountUnits === 'bigint' ? expectedAmountUnits : BigInt(expectedAmountUnits);

  if (!targetContract || !targetRecipient) {
    return { matched: null, reason: 'INVALID_TARGET', observedValue: null, observedFrom: null };
  }

  const decoded = Array.isArray(logs) ? logs.map(decodeErc20TransferLog).filter(Boolean) : [];
  const toRecipientAnyToken = decoded.filter((t) => t.to === targetRecipient);
  const toRecipientUsdc = toRecipientAnyToken.filter((t) => t.contract === targetContract);

  if (toRecipientUsdc.length === 0) {
    if (toRecipientAnyToken.length > 0) {
      return {
        matched: null,
        reason: 'WRONG_TOKEN',
        observedValue: toRecipientAnyToken[0].value,
        observedFrom: toRecipientAnyToken[0].from,
      };
    }
    return { matched: null, reason: 'NO_TRANSFER_TO_RECIPIENT', observedValue: null, observedFrom: null };
  }

  const amountMatched = toRecipientUsdc.filter((t) => t.value === expected);
  if (amountMatched.length === 0) {
    return {
      matched: null,
      reason: 'WRONG_AMOUNT',
      observedValue: toRecipientUsdc[0].value,
      observedFrom: toRecipientUsdc[0].from,
    };
  }

  if (targetPayer) {
    const payerMatched = amountMatched.find((t) => t.from === targetPayer);
    if (!payerMatched) {
      return {
        matched: null,
        reason: 'WRONG_PAYER',
        observedValue: amountMatched[0].value,
        observedFrom: amountMatched[0].from,
      };
    }
    return { matched: payerMatched, reason: null, observedValue: payerMatched.value, observedFrom: payerMatched.from };
  }

  return {
    matched: amountMatched[0],
    reason: null,
    observedValue: amountMatched[0].value,
    observedFrom: amountMatched[0].from,
  };
}

/**
 * Extends active access seamlessly without losing unused remaining duration.
 */
export function computeNewExpiry(currentExpiresAt, durationMs, nowMs) {
  const base = typeof currentExpiresAt === 'number' && currentExpiresAt > nowMs ? currentExpiresAt : nowMs;
  return base + durationMs;
}

export function formatRemainingDuration(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return '未解锁';
  const diff = expiresAt - nowMs;
  if (diff <= 0) return '已过期';
  const totalMinutes = Math.ceil(diff / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `剩余 ${days} 天 ${hours} 小时` : `剩余 ${days} 天`;
  }
  if (hours > 0) {
    return minutes > 0 ? `剩余 ${hours} 小时 ${minutes} 分` : `剩余 ${hours} 小时`;
  }
  return `剩余 ${Math.max(1, minutes)} 分钟`;
}

export function formatCountdownMmSs(expiresAt, nowMs = Date.now()) {
  const diffSec = Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function shortHex(hex, head = 6, tail = 4) {
  if (typeof hex !== 'string' || hex.length <= head + tail + 2) return hex || '';
  return `${hex.slice(0, head)}...${hex.slice(-tail)}`;
}
