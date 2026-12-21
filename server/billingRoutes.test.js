import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kline-billing-test-'));
const tempDbPath = path.join(tempDir, 'test.db');
process.env.DB_PATH = tempDbPath;
process.env.BASE_USDC_RECIPIENT = '0x1111111111111111111111111111111111111111';

const express = (await import('express')).default;
const { closeDb, getDb } = await import('./db.js');
const { signAccessToken } = await import('./security.js');
const { createBillingRouter } = await import('./billing.js');

async function requestJson(baseUrl, method, urlPath, token, body) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('billing management routes support revoke, order deletion guards, batch cleanup, and tx replay protection', async (t) => {
  const db = getDb();
  const now = Date.now();
  const userId = 'usr_billing_mgr';
  const otherUserId = 'usr_other';
  db.prepare(
    'INSERT INTO users (id, email, password_hash, is_demo, created_at, webhook_access_until) VALUES (?, ?, ?, 0, ?, ?)',
  ).run(userId, 'mgr@example.com', 'hash', now, now + 3_600_000);
  db.prepare(
    'INSERT INTO users (id, email, password_hash, is_demo, created_at, webhook_access_until) VALUES (?, ?, ?, 0, ?, NULL)',
  ).run(otherUserId, 'other@example.com', 'hash', now);

  db.prepare(
    'INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, ip, created_at, last_used_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)',
  ).run('ses_mgr', userId, 'rt_hash_1', 'test', '127.0.0.1', now, now, now + 3_600_000);
  db.prepare(
    'INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, ip, created_at, last_used_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)',
  ).run('ses_other', otherUserId, 'rt_hash_2', 'test', '127.0.0.1', now, now, now + 3_600_000);

  const { token: accessToken } = signAccessToken({
    userId,
    sessionId: 'ses_mgr',
    email: 'mgr@example.com',
  });
  const { token: otherToken } = signAccessToken({
    userId: otherUserId,
    sessionId: 'ses_other',
    email: 'other@example.com',
  });

  const confirmedTx = `0x${'cc'.repeat(32)}`;
  const orderPending = 'ord_pending_1';
  const orderConfirmed = 'ord_confirmed_1';
  const orderCancelled = 'ord_cancelled_1';
  const orderExpiredPending = 'ord_expired_pending_1';

  const insertOrder = db.prepare(`
    INSERT INTO payment_orders (
      id, user_id, plan_id, chain_id, token_contract, token_symbol,
      recipient_address, payer_address, base_amount_units, expected_amount_units,
      duration_ms, status, tx_hash, granted_from, granted_until,
      created_at, expires_at, confirmed_at, updated_at
    ) VALUES (?, ?, ?, 8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'USDC',
      '0x1111111111111111111111111111111111111111', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertOrder.run(
    orderPending,
    userId,
    '24h',
    1_000_000,
    1_000_111,
    86_400_000,
    'pending',
    null,
    null,
    null,
    now,
    now + 1_800_000,
    null,
    now,
  );
  insertOrder.run(
    orderConfirmed,
    userId,
    '7d',
    5_000_000,
    5_000_222,
    604_800_000,
    'confirmed',
    confirmedTx,
    now,
    now + 604_800_000,
    now - 5000,
    now + 1_800_000,
    now - 1000,
    now - 1000,
  );
  db.prepare(
    'INSERT INTO consumed_tx_hashes (tx_hash, user_id, order_id, consumed_at) VALUES (?, ?, ?, ?)',
  ).run(confirmedTx, userId, orderConfirmed, now - 1000);

  insertOrder.run(
    orderCancelled,
    userId,
    '24h',
    1_000_000,
    1_000_333,
    86_400_000,
    'cancelled',
    null,
    null,
    null,
    now - 10_000,
    now + 1_800_000,
    null,
    now - 9000,
  );
  insertOrder.run(
    orderExpiredPending,
    userId,
    '24h',
    1_000_000,
    1_000_444,
    86_400_000,
    'pending',
    null,
    null,
    null,
    now - 3_600_000,
    now - 60_000, // already expired by clock
    null,
    now - 3_600_000,
  );

  let revokedUserSeen = null;
  const app = express();
  app.use(express.json());
  app.use(
    '/api/billing',
    createBillingRouter({
      onAccessRevoked: (uid) => {
        revokedUserSeen = uid;
        return 2;
      },
    }),
  );

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDb();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  // 1. Revoke access updates DB, clears active access, and triggers onAccessRevoked
  const revokeRes = await requestJson(baseUrl, 'POST', '/api/billing/access/revoke', accessToken);
  assert.equal(revokeRes.status, 200);
  assert.equal(revokeRes.data.ok, true);
  assert.equal(revokeRes.data.access.active, false);
  assert.equal(revokeRes.data.access.expiresAt, null);
  assert.equal(revokeRes.data.cancelledDeliveries, 2);
  assert.equal(revokedUserSeen, userId);

  // 2. Other user cannot delete userId's orders
  const crossDelete = await requestJson(
    baseUrl,
    'DELETE',
    `/api/billing/orders/${orderCancelled}`,
    otherToken,
  );
  assert.equal(crossDelete.status, 404);

  // 3. Active pending order cannot be deleted directly (409)
  const pendingDelete = await requestJson(
    baseUrl,
    'DELETE',
    `/api/billing/orders/${orderPending}`,
    accessToken,
  );
  assert.equal(pendingDelete.status, 409);

  // 4. Delete confirmed order succeeds, and replaying confirmedTx on pending order is still blocked (409)
  const confirmedDelete = await requestJson(
    baseUrl,
    'DELETE',
    `/api/billing/orders/${orderConfirmed}`,
    accessToken,
  );
  assert.equal(confirmedDelete.status, 200);

  const replayRes = await requestJson(
    baseUrl,
    'POST',
    `/api/billing/orders/${orderPending}/verify`,
    accessToken,
    { txHash: confirmedTx },
  );
  assert.equal(replayRes.status, 409);
  assert.match(replayRes.data.error, /核销|重复/);

  // 5. Batch clear inactive orders expires stale pending and removes cancelled + expired, preserving active pending
  const clearRes = await requestJson(baseUrl, 'DELETE', '/api/billing/orders', accessToken);
  assert.equal(clearRes.status, 200);
  assert.equal(clearRes.data.deletedCount, 2);

  const statusRes = await requestJson(baseUrl, 'GET', '/api/billing/status', accessToken);
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.data.orders.length, 1);
  assert.equal(statusRes.data.orders[0].id, orderPending);
});
