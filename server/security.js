import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { config } from "./config.js";
function generateId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}
function generateNonce(bytes = 12) {
  return crypto.randomBytes(bytes).toString("hex");
}
function generateWebhookSecret() {
  return `whsec_${crypto.randomBytes(24).toString("base64url")}`;
}
function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt$16384$8$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}
async function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number.parseInt(parts[1], 10);
  const r = Number.parseInt(parts[2], 10);
  const p = Number.parseInt(parts[3], 10);
  const salt = Buffer.from(parts[4], "base64url");
  const expected = Buffer.from(parts[5], "base64url");
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || expected.length !== 64) {
    return false;
  }
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N, r, p }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return crypto.timingSafeEqual(derived, expected);
}
function b64urlEncode(input) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64url");
}
function b64urlDecodeJson(segment) {
  try {
    const raw = Buffer.from(segment, "base64url").toString("utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function signHs256(payload, key) {
  const header = b64urlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64urlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = crypto.createHmac("sha256", key).update(data).digest("base64url");
  return `${data}.${sig}`;
}
function verifyHs256(token, key, nowSec = Math.floor(Date.now() / 1e3)) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerSeg, bodySeg, sigSeg] = parts;
  const header = b64urlDecodeJson(headerSeg);
  if (!header || header.alg !== "HS256" || header.typ !== "JWT") return null;
  const expectedSig = crypto.createHmac("sha256", key).update(`${headerSeg}.${bodySeg}`).digest();
  let providedSig;
  try {
    providedSig = Buffer.from(sigSeg, "base64url");
  } catch {
    return null;
  }
  if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
    return null;
  }
  const payload = b64urlDecodeJson(bodySeg);
  if (!payload || typeof payload.exp !== "number" || payload.exp <= nowSec) {
    return null;
  }
  return payload;
}
function signAccessToken(params, key = config.accessTokenKey) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const claims = {
    sub: params.userId,
    sid: params.sessionId,
    jti: generateId("at"),
    email: params.email,
    token_use: "access",
    iat: nowSec,
    exp: nowSec + (params.ttlSec ?? config.accessTokenTtlSec)
  };
  return { token: signHs256(claims, key), claims };
}
function verifyAccessToken(token, key = config.accessTokenKey, nowSec) {
  const claims = verifyHs256(token, key, nowSec);
  if (!claims || claims.token_use !== "access" || !claims.sub || !claims.sid || !claims.jti) {
    return null;
  }
  return claims;
}
function signRefreshToken(params, key = config.refreshTokenKey) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const claims = {
    sub: params.userId,
    sid: params.sessionId,
    jti: generateId("rt"),
    token_use: "refresh",
    iat: nowSec,
    exp: nowSec + (params.ttlSec ?? config.refreshTokenTtlSec)
  };
  return { token: signHs256(claims, key), claims };
}
function verifyRefreshToken(token, key = config.refreshTokenKey, nowSec) {
  const claims = verifyHs256(token, key, nowSec);
  if (!claims || claims.token_use !== "refresh" || !claims.sub || !claims.sid || !claims.jti) {
    return null;
  }
  return claims;
}
function encryptSecret(plaintext, key = config.dataEncryptionKey) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}
function decryptSecret(encoded, key = config.dataEncryptionKey) {
  const parts = encoded.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("\u5BC6\u6587\u683C\u5F0F\u65E0\u6548");
  }
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString("utf8");
}
function computeWebhookSignature(timestamp, nonce, secret) {
  const joined = [timestamp, nonce, secret].sort().join("");
  return crypto.createHash("sha1").update(joined, "utf8").digest("hex");
}
function verifyWebhookSignature(timestamp, nonce, secret, signature) {
  if (!/^[0-9a-f]{40}$/i.test(signature)) return false;
  const expected = computeWebhookSignature(timestamp, nonce, secret);
  return crypto.timingSafeEqual(
    Buffer.from(expected, "utf8"),
    Buffer.from(signature.toLowerCase(), "utf8")
  );
}
function buildSignedWebhookUrl(rawUrl, secret) {
  const parsed = new URL(rawUrl);
  const timestamp = String(Math.floor(Date.now() / 1e3));
  const nonce = generateNonce(12);
  const signature = computeWebhookSignature(timestamp, nonce, secret);
  parsed.searchParams.set("timestamp", timestamp);
  parsed.searchParams.set("nonce", nonce);
  parsed.searchParams.set("signature", signature);
  return { signedUrl: parsed.toString(), timestamp, nonce, signature };
}
function maskWebhookUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname;
    const hostParts = host.split(".");
    let maskedHost = host;
    if (hostParts.length >= 2) {
      const first = hostParts[0];
      maskedHost = first.length <= 2 ? `${first[0]}***.${hostParts.slice(1).join(".")}` : `${first.slice(0, 2)}***${first.slice(-1)}.${hostParts.slice(1).join(".")}`;
    } else if (host.length > 3) {
      maskedHost = `${host.slice(0, 2)}***`;
    }
    const pathPart = parsed.pathname && parsed.pathname !== "/" ? `${parsed.pathname.slice(0, 10)}${parsed.pathname.length > 10 ? "/***" : ""}` : "";
    return `${parsed.protocol}//${maskedHost}${pathPart}`;
  } catch {
    return "***";
  }
}
function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}
function isPrivateOrReservedIp(ip) {
  const normalized = ip.trim().toLowerCase();
  const version = net.isIP(normalized);
  if (version === 4) {
    return isPrivateOrReservedIpv4(normalized);
  }
  if (version === 6) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(normalized)) return true;
    if (normalized.startsWith("ff")) return true;
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice("::ffff:".length);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    return false;
  }
  return true;
}
const BLOCKED_HOSTNAMES = /* @__PURE__ */ new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data"
]);
function validateWebhookUrlSyntax(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Webhook URL \u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u8F93\u5165\u5B8C\u6574\u7684 https:// \u5730\u5740" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "\u4EC5\u652F\u6301 http:// \u6216 https:// \u534F\u8BAE\u7684 Webhook URL" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Webhook URL \u4E0D\u5141\u8BB8\u5305\u542B\u5D4C\u5165\u7684\u7528\u6237\u540D\u6216\u5BC6\u7801" };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) {
    return { ok: false, error: "Webhook URL \u7F3A\u5C11\u4E3B\u673A\u540D" };
  }
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, error: "\u4E0D\u5141\u8BB8\u4F7F\u7528\u5185\u7F51\u3001\u56DE\u73AF\u6216\u4FDD\u7559\u5730\u5740\u4F5C\u4E3A Webhook URL" };
  }
  if (net.isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    return { ok: false, error: "\u4E0D\u5141\u8BB8\u4F7F\u7528\u5185\u7F51\u3001\u56DE\u73AF\u6216\u4FDD\u7559 IP \u5730\u5740\u4F5C\u4E3A Webhook URL" };
  }
  return { ok: true, url: parsed };
}
async function validateOutboundWebhookUrl(rawUrl) {
  const syntax = validateWebhookUrlSyntax(rawUrl);
  if (!syntax.ok) return syntax;
  const host = syntax.url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) !== 0) {
    return syntax;
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length) {
      return { ok: false, error: "\u65E0\u6CD5\u89E3\u6790 Webhook \u57DF\u540D" };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: "\u4E0D\u5141\u8BB8\u4F7F\u7528\u89E3\u6790\u5230\u5185\u7F51\u3001\u56DE\u73AF\u6216\u4FDD\u7559\u5730\u5740\u7684 Webhook \u57DF\u540D" };
      }
    }
    return syntax;
  } catch {
    return { ok: false, error: "\u65E0\u6CD5\u89E3\u6790 Webhook \u57DF\u540D\uFF0C\u8BF7\u68C0\u67E5\u5730\u5740\u662F\u5426\u6B63\u786E" };
  }
}
function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}
export {
  buildSignedWebhookUrl,
  computeWebhookSignature,
  decryptSecret,
  encryptSecret,
  generateId,
  generateNonce,
  generateWebhookSecret,
  hashPassword,
  isPrivateOrReservedIp,
  maskWebhookUrl,
  parseCookies,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  validateOutboundWebhookUrl,
  validateWebhookUrlSyntax,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
  verifyWebhookSignature
};
