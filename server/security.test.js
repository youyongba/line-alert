import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  computeWebhookSignature,
  decryptSecret,
  encryptSecret,
  hashPassword,
  maskWebhookUrl,
  signAccessToken,
  signRefreshToken,
  validateWebhookUrlSyntax,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
  verifyWebhookSignature
} from "./security.js";
test("password hashing verifies correct password and rejects wrong password", async () => {
  const hash = await hashPassword("S3cureTraderPass!");
  assert.ok(hash.startsWith("scrypt$"));
  assert.equal(await verifyPassword("S3cureTraderPass!", hash), true);
  assert.equal(await verifyPassword("WrongPass!", hash), false);
  assert.equal(await verifyPassword("anything", null), false);
});
test("access and refresh tokens are strictly separated and reject tampering", () => {
  const accessKey = crypto.randomBytes(32);
  const refreshKey = crypto.randomBytes(32);
  const { token: access } = signAccessToken(
    { userId: "u_1", sessionId: "s_1", email: "a@b.com", ttlSec: 600 },
    accessKey
  );
  const { token: refresh } = signRefreshToken(
    { userId: "u_1", sessionId: "s_1", ttlSec: 3600 },
    refreshKey
  );
  assert.equal(verifyAccessToken(access, accessKey)?.sub, "u_1");
  assert.equal(verifyRefreshToken(refresh, refreshKey)?.sub, "u_1");
  assert.equal(verifyAccessToken(refresh, accessKey), null);
  assert.equal(verifyAccessToken(refresh, refreshKey), null);
  const parts = access.split(".");
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ sub: "u_admin", token_use: "access", exp: 9999999999 })).toString("base64url")}.${parts[2]}`;
  assert.equal(verifyAccessToken(tampered, accessKey), null);
  assert.equal(verifyAccessToken(access, accessKey, Math.floor(Date.now() / 1e3) + 1e3), null);
  const noneTok = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${parts[1]}.`;
  assert.equal(verifyAccessToken(noneTok, accessKey), null);
});
test("AES-256-GCM encryption round-trips and rejects wrong key", () => {
  const key = crypto.randomBytes(32);
  const otherKey = crypto.randomBytes(32);
  const enc = encryptSecret("https://hooks.example.com/secret/token", key);
  assert.notEqual(enc, "https://hooks.example.com/secret/token");
  assert.equal(decryptSecret(enc, key), "https://hooks.example.com/secret/token");
  assert.throws(() => decryptSecret(enc, otherKey));
});
test("SHA-1 webhook signature matches lexicographical sort + concat spec", () => {
  const ts = "1700000000";
  const nonce = "abc123";
  const secret = "my_secret";
  const expected = crypto.createHash("sha1").update("1700000000abc123my_secret").digest("hex");
  const actual = computeWebhookSignature(ts, nonce, secret);
  assert.equal(actual, expected);
  assert.equal(verifyWebhookSignature(ts, nonce, secret, actual), true);
  assert.equal(verifyWebhookSignature(ts, nonce, "wrong", actual), false);
});
test("SSRF validator blocks local, private, metadata, and non-http URLs", () => {
  const blocked = [
    "http://localhost:3000/hook",
    "http://127.0.0.1:8080/hook",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/internal",
    "http://172.16.5.1/internal",
    "http://192.168.1.1/internal",
    "http://[::1]/hook",
    "http://[fc00::1]/hook",
    "http://metadata.google.internal/computeMetadata/v1/",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://user:pass@example.com/hook"
  ];
  for (const url of blocked) {
    assert.equal(validateWebhookUrlSyntax(url).ok, false, `Expected blocked: ${url}`);
  }
  assert.equal(validateWebhookUrlSyntax("https://hooks.example.com/binance").ok, true);
  assert.equal(maskWebhookUrl("https://hooks.example.com/binance/secret-token?k=1"), "https://ho***s.example.com/binance/s/***");
});
