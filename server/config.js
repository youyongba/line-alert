import crypto from "node:crypto";
import path from "node:path";
function parsePositiveInt(raw, fallback, min, max) {
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
function parseKey(raw) {
  if (raw && raw.trim().length > 0) {
    const trimmed = raw.trim();
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      return Buffer.from(trimmed, "hex");
    }
    const b64 = Buffer.from(trimmed, "base64");
    if (b64.length === 32) {
      return b64;
    }
    return crypto.createHash("sha256").update(trimmed).digest();
  }
  return crypto.randomBytes(32);
}
const sessionPolicyRaw = (process.env.SESSION_POLICY || "multi").toLowerCase();
const SESSION_POLICY = sessionPolicyRaw === "single" ? "single" : "multi";
const config = {
  port: parsePositiveInt(process.env.PORT, 3e3, 1, 65535),
  isProd: process.env.NODE_ENV === "production",
  sessionPolicy: SESSION_POLICY,
  maxActiveSessions: SESSION_POLICY === "single" ? 1 : parsePositiveInt(process.env.MAX_ACTIVE_SESSIONS, 3, 1, 20),
  accessTokenTtlSec: parsePositiveInt(process.env.ACCESS_TOKEN_TTL_SEC, 1200, 300, 3600),
  refreshTokenTtlSec: parsePositiveInt(
    process.env.REFRESH_TOKEN_TTL_SEC,
    7 * 24 * 3600,
    3600,
    90 * 24 * 3600
  ),
  minCooldownSec: parsePositiveInt(process.env.MIN_COOLDOWN_SEC, 5, 1, 3600),
  webhookTimeoutMs: parsePositiveInt(process.env.WEBHOOK_TIMEOUT_MS, 8e3, 1e3, 3e4),
  dbPath: path.resolve(process.cwd(), process.env.DB_PATH || "./data/kline_alerts.db"),
  // Strictly separated signing keys so a Refresh Token can never validate as an Access Token
  accessTokenKey: parseKey(process.env.JWT_ACCESS_SECRET),
  refreshTokenKey: parseKey(process.env.JWT_REFRESH_SECRET),
  dataEncryptionKey: parseKey(process.env.DATA_ENCRYPTION_KEY),
  hasPersistentEncryptionKey: Boolean(process.env.DATA_ENCRYPTION_KEY?.trim()),
  baseChainId: 8453,
  baseRpcUrl: (() => {
    const raw = (process.env.BASE_RPC_URL || "https://mainnet.base.org").trim();
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "https:" || parsed.protocol === "http:"
        ? parsed.toString()
        : "https://mainnet.base.org";
    } catch {
      return "https://mainnet.base.org";
    }
  })(),
  baseUsdcContract: /^(?!0x0{40}$)0x[0-9a-fA-F]{40}$/.test((process.env.BASE_USDC_CONTRACT || "").trim())
    ? process.env.BASE_USDC_CONTRACT.trim()
    : "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  baseUsdcRecipient: /^(?!0x0{40}$)0x[0-9a-fA-F]{40}$/.test((process.env.BASE_USDC_RECIPIENT || "").trim())
    ? process.env.BASE_USDC_RECIPIENT.trim()
    : null,
  basePaymentConfirmations: parsePositiveInt(process.env.BASE_PAYMENT_CONFIRMATIONS, 1, 1, 64),
  walletConnectProjectId: (() => {
    const raw = (process.env.WALLETCONNECT_PROJECT_ID || process.env.VITE_WALLETCONNECT_PROJECT_ID || "").trim();
    return /^[a-zA-Z0-9_-]{8,128}$/.test(raw) ? raw : null;
  })()
};
function getPublicSystemConfig() {
  return {
    sessionPolicy: config.sessionPolicy,
    maxActiveSessions: config.maxActiveSessions,
    accessTokenTtlSec: config.accessTokenTtlSec,
    minCooldownSec: config.minCooldownSec
  };
}
export {
  SESSION_POLICY,
  config,
  getPublicSystemConfig
};
