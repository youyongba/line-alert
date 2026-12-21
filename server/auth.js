import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { config, getPublicSystemConfig } from "./config.js";
import { getDb, runInTransaction } from "./db.js";
import {
  generateId,
  hashPassword,
  parseCookies,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken
} from "./security.js";
const REFRESH_COOKIE_NAME = "ka_rt";
const authRateBuckets = /* @__PURE__ */ new Map();
function checkAuthRateLimit(ip, limit = 30, windowMs = 6e4) {
  const now = Date.now();
  const timestamps = (authRateBuckets.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= limit) {
    authRateBuckets.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  authRateBuckets.set(ip, timestamps);
  return true;
}
function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "unknown";
}
function setRefreshCookie(res, token, maxAgeSec) {
  const value = encodeURIComponent(token);
  const attrs = [
    `${REFRESH_COOKIE_NAME}=${value}`,
    "HttpOnly",
    "Secure",
    "SameSite=None",
    "Partitioned",
    "Path=/api/auth",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`
  ];
  res.setHeader("Set-Cookie", attrs.join("; "));
}
function clearRefreshCookie(res) {
  setRefreshCookie(res, "", 0);
}
function verifyCsrf(req) {
  const xrw = req.headers["x-requested-with"];
  if (typeof xrw === "string" && xrw.toLowerCase() === "xmlhttprequest") {
    return true;
  }
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (typeof origin === "string" && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost.toLowerCase() === host.split(",")[0].trim().toLowerCase();
    } catch {
      return false;
    }
  }
  return false;
}
function authenticateBearerToken(token) {
  const claims = verifyAccessToken(token);
  if (!claims) return null;
  const db = getDb();
  const blacklisted = db.prepare("SELECT 1 FROM token_blacklist WHERE jti = ? LIMIT 1").get(claims.jti);
  if (blacklisted) return null;
  const session = db.prepare("SELECT id, revoked_at, expires_at FROM sessions WHERE id = ? AND user_id = ? LIMIT 1").get(claims.sid, claims.sub);
  if (!session || session.revoked_at !== null || session.expires_at <= Date.now()) {
    return null;
  }
  return {
    userId: claims.sub,
    sessionId: claims.sid,
    email: claims.email,
    jti: claims.jti,
    exp: claims.exp
  };
}
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "\u8BF7\u5148\u767B\u5F55", code: "UNAUTHORIZED" });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const auth = authenticateBearerToken(token);
  if (!auth) {
    res.status(401).json({ error: "\u767B\u5F55\u6001\u5DF2\u8FC7\u671F\u6216\u5DF2\u6CE8\u9500\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55", code: "TOKEN_INVALID" });
    return;
  }
  req.auth = auth;
  next();
}
function issueSessionTokens(user, req, res) {
  const nowMs = Date.now();
  const sessionId = generateId("ses");
  const { token: refreshToken } = signRefreshToken({ userId: user.id, sessionId });
  const { token: accessToken } = signAccessToken({
    userId: user.id,
    sessionId,
    email: user.email
  });
  const refreshHash = sha256Hex(refreshToken);
  const expiresAt = nowMs + config.refreshTokenTtlSec * 1e3;
  const userAgent = String(req.headers["user-agent"] || "\u672A\u77E5\u8BBE\u5907").slice(0, 240);
  const ip = getClientIp(req).slice(0, 64);
  runInTransaction((db) => {
    const active = db.prepare(
      `SELECT id FROM sessions
         WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
         ORDER BY last_used_at ASC, created_at ASC`
    ).all(user.id, nowMs);
    const excess = active.length - (config.maxActiveSessions - 1);
    if (excess > 0) {
      const revokeStmt = db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?");
      for (let i = 0; i < excess; i++) {
        revokeStmt.run(nowMs, active[i].id);
      }
    }
    db.prepare(
      `INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, ip, created_at, last_used_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(sessionId, user.id, refreshHash, userAgent, ip, nowMs, nowMs, expiresAt);
  });
  setRefreshCookie(res, refreshToken, config.refreshTokenTtlSec);
  return { accessToken, expiresIn: config.accessTokenTtlSec, sessionId };
}
function rowToUserProfile(row) {
  return {
    id: row.id,
    email: row.email,
    isDemo: row.is_demo === 1,
    createdAt: row.created_at
  };
}
const registerSchema = z.object({
  email: z.string().trim().email("\u8BF7\u8F93\u5165\u6709\u6548\u7684\u90AE\u7BB1\u5730\u5740").max(120),
  password: z.string().min(8, "\u5BC6\u7801\u957F\u5EA6\u81F3\u5C11\u4E3A 8 \u4F4D").max(128, "\u5BC6\u7801\u957F\u5EA6\u4E0D\u80FD\u8D85\u8FC7 128 \u4F4D")
});
const loginSchema = z.object({
  email: z.string().trim().email("\u8BF7\u8F93\u5165\u6709\u6548\u7684\u90AE\u7BB1\u5730\u5740").max(120),
  password: z.string().min(1, "\u8BF7\u8F93\u5165\u5BC6\u7801").max(128)
});
function createAuthRouter(deps) {
  const router = Router();
  router.get("/config", (_req, res) => {
    res.json({ config: getPublicSystemConfig() });
  });
  router.post("/register", async (req, res) => {
    const ip = getClientIp(req);
    if (!checkAuthRateLimit(ip, 20, 6e4)) {
      res.status(429).json({ error: "\u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5" });
      return;
    }
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "\u53C2\u6570\u6821\u9A8C\u5931\u8D25" });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const db = getDb();
    const existing = db.prepare("SELECT id FROM users WHERE email = ? LIMIT 1").get(email);
    if (existing) {
      res.status(409).json({ error: "\u8BE5\u90AE\u7BB1\u5DF2\u6CE8\u518C\uFF0C\u8BF7\u76F4\u63A5\u767B\u5F55" });
      return;
    }
    const passwordHash = await hashPassword(parsed.data.password);
    const nowMs = Date.now();
    const userId = generateId("usr");
    db.prepare(
      "INSERT INTO users (id, email, password_hash, is_demo, created_at) VALUES (?, ?, ?, 0, ?)"
    ).run(userId, email, passwordHash, nowMs);
    const user = { id: userId, email, isDemo: false, createdAt: nowMs };
    const tokens = issueSessionTokens(user, req, res);
    res.status(201).json({
      user,
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
      sessionId: tokens.sessionId,
      config: getPublicSystemConfig()
    });
  });
  router.post("/login", async (req, res) => {
    const ip = getClientIp(req);
    if (!checkAuthRateLimit(ip, 25, 6e4)) {
      res.status(429).json({ error: "\u767B\u5F55\u5C1D\u8BD5\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5" });
      return;
    }
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "\u53C2\u6570\u6821\u9A8C\u5931\u8D25" });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const db = getDb();
    const row = db.prepare("SELECT id, email, password_hash, is_demo, created_at FROM users WHERE email = ? LIMIT 1").get(email);
    if (!row || !await verifyPassword(parsed.data.password, row.password_hash)) {
      res.status(401).json({ error: "\u90AE\u7BB1\u6216\u5BC6\u7801\u9519\u8BEF" });
      return;
    }
    const user = rowToUserProfile(row);
    const tokens = issueSessionTokens(user, req, res);
    res.json({
      user,
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
      sessionId: tokens.sessionId,
      config: getPublicSystemConfig()
    });
  });
  router.post("/demo", async (req, res) => {
    const ip = getClientIp(req);
    if (!checkAuthRateLimit(ip, 15, 6e4)) {
      res.status(429).json({ error: "\u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5" });
      return;
    }
    if (!verifyCsrf(req)) {
      res.status(403).json({ error: "\u8BF7\u6C42\u6765\u6E90\u6821\u9A8C\u5931\u8D25" });
      return;
    }
    const shortTag = crypto.randomBytes(3).toString("hex");
    const email = `demo-${shortTag}@sandbox.local`;
    const userId = generateId("usr");
    const nowMs = Date.now();
    const db = getDb();
    db.prepare(
      "INSERT INTO users (id, email, password_hash, is_demo, created_at) VALUES (?, ?, NULL, 1, ?)"
    ).run(userId, email, nowMs);
    try {
      await deps.seedDemoWorkspace(userId);
      deps.onUserAlertsChanged();
    } catch {
    }
    const user = { id: userId, email, isDemo: true, createdAt: nowMs };
    const tokens = issueSessionTokens(user, req, res);
    res.status(201).json({
      user,
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
      sessionId: tokens.sessionId,
      config: getPublicSystemConfig()
    });
  });
  router.post("/refresh", (req, res) => {
    if (!verifyCsrf(req)) {
      res.status(403).json({ error: "\u8BF7\u6C42\u6765\u6E90\u6821\u9A8C\u5931\u8D25" });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const refreshToken = cookies[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      res.status(200).json({ authenticated: false, config: getPublicSystemConfig() });
      return;
    }
    const claims = verifyRefreshToken(refreshToken);
    if (!claims) {
      clearRefreshCookie(res);
      res.status(401).json({ error: "\u5237\u65B0\u51ED\u8BC1\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55", code: "REFRESH_INVALID" });
      return;
    }
    const db = getDb();
    const nowMs = Date.now();
    const session = db.prepare(
      `SELECT s.id, s.user_id, s.refresh_token_hash, s.revoked_at, s.expires_at,
                u.email, u.is_demo, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.user_id = ? LIMIT 1`
    ).get(claims.sid, claims.sub);
    if (!session || session.revoked_at !== null || session.expires_at <= nowMs) {
      clearRefreshCookie(res);
      res.status(401).json({ error: "\u4F1A\u8BDD\u5DF2\u8FC7\u671F\u6216\u5DF2\u540A\u9500\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55", code: "SESSION_REVOKED" });
      return;
    }
    const incomingHash = sha256Hex(refreshToken);
    if (incomingHash.length !== session.refresh_token_hash.length || !crypto.timingSafeEqual(Buffer.from(incomingHash), Buffer.from(session.refresh_token_hash))) {
      clearRefreshCookie(res);
      res.status(401).json({ error: "\u5237\u65B0\u51ED\u8BC1\u4E0D\u5339\u914D\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55", code: "REFRESH_MISMATCH" });
      return;
    }
    const { token: nextRefresh } = signRefreshToken({ userId: session.user_id, sessionId: session.id });
    const nextRefreshHash = sha256Hex(nextRefresh);
    const nextExpiresAt = nowMs + config.refreshTokenTtlSec * 1e3;
    db.prepare(
      "UPDATE sessions SET refresh_token_hash = ?, last_used_at = ?, expires_at = ? WHERE id = ?"
    ).run(nextRefreshHash, nowMs, nextExpiresAt, session.id);
    const { token: accessToken } = signAccessToken({
      userId: session.user_id,
      sessionId: session.id,
      email: session.email
    });
    setRefreshCookie(res, nextRefresh, config.refreshTokenTtlSec);
    res.json({
      user: {
        id: session.user_id,
        email: session.email,
        isDemo: session.is_demo === 1,
        createdAt: session.created_at
      },
      accessToken,
      expiresIn: config.accessTokenTtlSec,
      sessionId: session.id,
      config: getPublicSystemConfig()
    });
  });
  router.post("/logout", (req, res) => {
    if (!verifyCsrf(req)) {
      res.status(403).json({ error: "\u8BF7\u6C42\u6765\u6E90\u6821\u9A8C\u5931\u8D25" });
      return;
    }
    const db = getDb();
    const nowMs = Date.now();
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      const claims = verifyAccessToken(authHeader.slice("Bearer ".length).trim());
      if (claims) {
        db.prepare("INSERT OR IGNORE INTO token_blacklist (jti, expires_at) VALUES (?, ?)").run(
          claims.jti,
          claims.exp
        );
        db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?").run(
          nowMs,
          claims.sid,
          claims.sub
        );
      }
    }
    const cookies = parseCookies(req.headers.cookie);
    const rt = cookies[REFRESH_COOKIE_NAME];
    if (rt) {
      const rtClaims = verifyRefreshToken(rt);
      if (rtClaims) {
        db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?").run(
          nowMs,
          rtClaims.sid,
          rtClaims.sub
        );
      }
    }
    clearRefreshCookie(res);
    res.json({ ok: true });
  });
  router.post("/logout-all", requireAuth, (req, res) => {
    if (!verifyCsrf(req)) {
      res.status(403).json({ error: "\u8BF7\u6C42\u6765\u6E90\u6821\u9A8C\u5931\u8D25" });
      return;
    }
    const auth = req.auth;
    const nowMs = Date.now();
    runInTransaction((tx) => {
      tx.prepare("INSERT OR IGNORE INTO token_blacklist (jti, expires_at) VALUES (?, ?)").run(
        auth.jti,
        auth.exp
      );
      tx.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(
        nowMs,
        auth.userId
      );
    });
    clearRefreshCookie(res);
    res.json({ ok: true });
  });
  router.get("/me", requireAuth, (req, res) => {
    const db = getDb();
    const row = db.prepare("SELECT id, email, is_demo, created_at FROM users WHERE id = ? LIMIT 1").get(req.auth.userId);
    if (!row) {
      res.status(404).json({ error: "\u7528\u6237\u4E0D\u5B58\u5728" });
      return;
    }
    res.json({
      user: rowToUserProfile(row),
      sessionId: req.auth.sessionId,
      config: getPublicSystemConfig()
    });
  });
  router.get("/sessions", requireAuth, (req, res) => {
    const db = getDb();
    const nowMs = Date.now();
    const rows = db.prepare(
      `SELECT id, user_agent, ip, created_at, last_used_at, expires_at
         FROM sessions
         WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
         ORDER BY last_used_at DESC`
    ).all(req.auth.userId, nowMs);
    const sessions = rows.map((r) => ({
      id: r.id,
      userAgent: r.user_agent,
      ip: r.ip,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
      expiresAt: r.expires_at,
      isCurrent: r.id === req.auth.sessionId
    }));
    res.json({ sessions, config: getPublicSystemConfig() });
  });
  router.delete("/sessions/:id", requireAuth, (req, res) => {
    const sessionId = String(req.params.id || "");
    const db = getDb();
    const nowMs = Date.now();
    const result = db.prepare(
      "UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL"
    ).run(nowMs, sessionId, req.auth.userId);
    if (result.changes === 0) {
      res.status(404).json({ error: "\u4F1A\u8BDD\u4E0D\u5B58\u5728\u6216\u5DF2\u540A\u9500" });
      return;
    }
    if (sessionId === req.auth.sessionId) {
      db.prepare("INSERT OR IGNORE INTO token_blacklist (jti, expires_at) VALUES (?, ?)").run(
        req.auth.jti,
        req.auth.exp
      );
      clearRefreshCookie(res);
    }
    res.json({ ok: true, revokedCurrent: sessionId === req.auth.sessionId });
  });
  return router;
}
export {
  REFRESH_COOKIE_NAME,
  authenticateBearerToken,
  createAuthRouter,
  requireAuth
};
