import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "./auth.js";
import { getUserWebhookAccess, hasWebhookAccess, requireWebhookAccess } from "./billing.js";
import { config } from "./config.js";
import { getDb, runInTransaction } from "./db.js";
import { alertEngine } from "./engine.js";
import { marketService } from "./market.js";
import {
  encryptSecret,
  generateId,
  generateWebhookSecret,
  maskWebhookUrl,
  validateWebhookUrlSyntax
} from "./security.js";
import { webhookService } from "./webhook.js";
import {
  DISABLED_REASON_DRAWING_DELETED,
  SUPPORTED_INTERVALS
} from "../shared/constants.js";
import {
  getAllowedOperatorsForSource,
  normalizeIndicatorParams
} from "../shared/indicatorMath.js";
const intervalSchema = z.enum(SUPPORTED_INTERVALS);
const symbolSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,20}$/, "\u4EA4\u6613\u5BF9\u683C\u5F0F\u65E0\u6548");
const drawingTypeSchema = z.enum(["horizontal", "trendline"]);
const alertSourceSchema = z.enum(["drawing", "macd", "rsi"]);
const operatorSchema = z.enum([
  "cross_up",
  "cross_down",
  "touch",
  "macd_golden_cross",
  "macd_death_cross",
  "macd_zero_up",
  "macd_zero_down",
  "rsi_cross_up",
  "rsi_cross_down"
]);
function mapDrawing(r) {
  return {
    id: String(r.id),
    symbol: String(r.symbol),
    interval: r.interval,
    type: r.type,
    name: String(r.name),
    t1: Number(r.t1),
    p1: Number(r.p1),
    t2: Number(r.t2),
    p2: Number(r.p2),
    color: String(r.color),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at)
  };
}
function mapWebhook(r) {
  return {
    id: String(r.id),
    name: String(r.name),
    urlMasked: String(r.url_masked),
    isSandbox: Number(r.is_sandbox) === 1,
    sandboxFailMode: Number(r.sandbox_fail_mode) === 1,
    verified: Number(r.verified) === 1,
    verifiedAt: r.verified_at === null ? null : Number(r.verified_at),
    lastError: r.last_error === null ? null : String(r.last_error),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at)
  };
}
function mapAlert(r) {
  let custom = {};
  try {
    const parsed = JSON.parse(String(r.custom_json || "{}"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      custom = parsed;
    }
  } catch {
    custom = {};
  }
  let indicatorParams = null;
  if (r.indicator_params_json) {
    try {
      const parsed = JSON.parse(String(r.indicator_params_json));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        indicatorParams = parsed;
      }
    } catch {
      indicatorParams = null;
    }
  }
  const sourceType = r.source_type || "drawing";
  return {
    id: String(r.id),
    sourceType,
    drawingId: r.drawing_id === null ? null : String(r.drawing_id),
    drawingName: sourceType === "drawing" ? String(r.current_drawing_name ?? r.drawing_name_snapshot ?? "\u5DF2\u5220\u9664\u753B\u7EBF") : null,
    drawingType: sourceType === "drawing" ? r.current_drawing_type ?? r.drawing_type_snapshot : null,
    indicatorParams,
    webhookId: String(r.webhook_id),
    webhookName: String(r.webhook_name ?? ""),
    webhookUrlMasked: String(r.webhook_url_masked ?? ""),
    name: String(r.name),
    symbol: String(r.symbol),
    interval: r.interval,
    operator: r.operator,
    barCloseConfirm: Number(r.bar_close_confirm) === 1,
    status: r.status,
    disabledReason: r.disabled_reason === null ? null : String(r.disabled_reason),
    cooldownSec: Number(r.cooldown_sec),
    validFrom: r.valid_from === null ? null : Number(r.valid_from),
    validUntil: r.valid_until === null ? null : Number(r.valid_until),
    note: String(r.note ?? ""),
    custom,
    lastTriggeredAt: r.last_triggered_at === null ? null : Number(r.last_triggered_at),
    lastSentAt: r.last_sent_at === null ? null : Number(r.last_sent_at),
    failureCount: Number(r.failure_count ?? 0),
    lastFailureReason: r.last_failure_reason === null ? null : String(r.last_failure_reason),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at)
  };
}
function mapHistory(r) {
  return {
    id: String(r.id),
    alertId: String(r.alert_id),
    sourceType: r.source_type || "drawing",
    alertName: String(r.alert_name_snapshot),
    symbol: String(r.symbol),
    interval: r.interval,
    triggeredAt: Number(r.triggered_at),
    barOpenTime: Number(r.bar_open_time),
    barCloseTime: Number(r.bar_close_time),
    triggerPrice: Number(r.trigger_price),
    triggerLevel: Number(r.trigger_level),
    operator: r.operator,
    barCloseConfirmed: Number(r.bar_close_confirmed) === 1,
    suppressed: Number(r.suppressed) === 1,
    suppressReason: r.suppress_reason === null ? null : String(r.suppress_reason),
    deliveryStatus: r.delivery_status,
    httpStatus: r.http_status === null ? null : Number(r.http_status),
    retryCount: Number(r.retry_count ?? 0),
    errorMessage: r.error_message === null ? null : String(r.error_message),
    payload: r.payload_json ? JSON.parse(String(r.payload_json)) : null
  };
}
function selectAlertWithJoins(alertId, userId) {
  const row = getDb().prepare(
    `SELECT a.*,
              d.name AS current_drawing_name,
              d.type AS current_drawing_type,
              w.name AS webhook_name,
              w.url_masked AS webhook_url_masked
       FROM alerts a
       LEFT JOIN drawings d ON d.id = a.drawing_id
       LEFT JOIN webhooks w ON w.id = a.webhook_id
       WHERE a.id = ? AND a.user_id = ? LIMIT 1`
  ).get(alertId, userId);
  return row ? mapAlert(row) : null;
}
function createApiRouter() {
  const router = Router();
  router.get("/market/symbols", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 30) : "";
    const symbols = await marketService.searchSymbols(q);
    res.json({ symbols });
  });
  router.get("/market/status", (_req, res) => {
    res.json({ status: marketService.getStatus() });
  });
  router.get("/market/klines", async (req, res) => {
    const sym = symbolSchema.safeParse(req.query.symbol ?? "BTCUSDT");
    const itv = intervalSchema.safeParse(req.query.interval ?? "15m");
    if (!sym.success || !itv.success) {
      res.status(400).json({ error: "\u65E0\u6548\u7684\u4EA4\u6613\u5BF9\u6216\u65F6\u95F4\u5468\u671F" });
      return;
    }
    const limitRaw = Number.parseInt(String(req.query.limit ?? "300"), 10);
    const limit = Number.isFinite(limitRaw) ? Math.max(10, Math.min(1e3, limitRaw)) : 300;
    const endTimeRaw = req.query.endTime ? Number(req.query.endTime) : void 0;
    const endTime = endTimeRaw !== void 0 && Number.isFinite(endTimeRaw) ? endTimeRaw : void 0;
    try {
      const klines = await marketService.getHistoricalKlines({
        symbol: sym.data,
        interval: itv.data,
        limit,
        endTime
      });
      res.json({ symbol: sym.data, interval: itv.data, klines });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "\u62C9\u53D6\u5E01\u5B89\u5386\u53F2 K \u7EBF\u5931\u8D25"
      });
    }
  });
  const createDrawingSchema = z.object({
    symbol: symbolSchema,
    interval: intervalSchema,
    type: drawingTypeSchema,
    name: z.string().trim().min(1, "\u8BF7\u8F93\u5165\u753B\u7EBF\u540D\u79F0").max(60),
    t1: z.number().finite(),
    p1: z.number().finite().positive("\u4EF7\u683C\u5FC5\u987B\u5927\u4E8E 0"),
    t2: z.number().finite(),
    p2: z.number().finite().positive("\u4EF7\u683C\u5FC5\u987B\u5927\u4E8E 0"),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
  });
  const updateDrawingSchema = z.object({
    name: z.string().trim().min(1, "\u753B\u7EBF\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A").max(60).optional(),
    t1: z.number().finite().optional(),
    p1: z.number().finite().positive("\u4EF7\u683C\u5FC5\u987B\u5927\u4E8E 0").optional(),
    t2: z.number().finite().optional(),
    p2: z.number().finite().positive("\u4EF7\u683C\u5FC5\u987B\u5927\u4E8E 0").optional(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
  });
  router.get("/drawings", requireAuth, (req, res) => {
    const userId = req.auth.userId;
    const symbolQ = typeof req.query.symbol === "string" ? req.query.symbol.trim().toUpperCase() : "";
    const db = getDb();
    const rows = symbolQ ? db.prepare("SELECT * FROM drawings WHERE user_id = ? AND symbol = ? ORDER BY created_at DESC").all(userId, symbolQ) : db.prepare("SELECT * FROM drawings WHERE user_id = ? ORDER BY created_at DESC").all(userId);
    res.json({ drawings: rows.map(mapDrawing) });
  });
  router.post("/drawings", requireAuth, (req, res) => {
    const parsed = createDrawingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "\u753B\u7EBF\u53C2\u6570\u65E0\u6548" });
      return;
    }
    const data = parsed.data;
    if (data.type === "trendline" && data.t1 === data.t2) {
      res.status(400).json({ error: "\u659C\u7EBF\u4E24\u4E2A\u951A\u70B9\u7684\u65F6\u95F4\u5750\u6807\u4E0D\u80FD\u76F8\u540C" });
      return;
    }
    const p2 = data.type === "horizontal" ? data.p1 : data.p2;
    const color = data.color ?? (data.type === "horizontal" ? "#38BDF8" : "#3B82F6");
    const id = generateId("drw");
    const now = Date.now();
    getDb().prepare(
      `INSERT INTO drawings (id, user_id, symbol, interval, type, name, t1, p1, t2, p2, color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.auth.userId, data.symbol, data.interval, data.type, data.name, data.t1, data.p1, data.t2, p2, color, now, now);
    const row = getDb().prepare("SELECT * FROM drawings WHERE id = ?").get(id);
    res.status(201).json({ drawing: mapDrawing(row) });
  });
  router.patch("/drawings/:id", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    const parsed = updateDrawingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "\u753B\u7EBF\u53C2\u6570\u65E0\u6548" });
      return;
    }
    const db = getDb();
    const existing = db.prepare("SELECT * FROM drawings WHERE id = ? AND user_id = ? LIMIT 1").get(id, userId);
    if (!existing) {
      res.status(404).json({ error: "\u753B\u7EBF\u4E0D\u5B58\u5728" });
      return;
    }
    const type = existing.type;
    const t1 = parsed.data.t1 ?? Number(existing.t1);
    const p1 = parsed.data.p1 ?? Number(existing.p1);
    const t2 = parsed.data.t2 ?? Number(existing.t2);
    const p2 = type === "horizontal" ? p1 : parsed.data.p2 ?? Number(existing.p2);
    if (type === "trendline" && t1 === t2) {
      res.status(400).json({ error: "\u659C\u7EBF\u4E24\u4E2A\u951A\u70B9\u7684\u65F6\u95F4\u5750\u6807\u4E0D\u80FD\u76F8\u540C" });
      return;
    }
    const name = parsed.data.name ?? String(existing.name);
    const color = parsed.data.color ?? String(existing.color);
    const now = Date.now();
    runInTransaction((tx) => {
      tx.prepare(
        `UPDATE drawings SET name = ?, t1 = ?, p1 = ?, t2 = ?, p2 = ?, color = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(name, t1, p1, t2, p2, color, now, id, userId);
      tx.prepare(
        `UPDATE alerts SET drawing_name_snapshot = ?, updated_at = ? WHERE drawing_id = ? AND user_id = ?`
      ).run(name, now, id, userId);
    });
    const updated = db.prepare("SELECT * FROM drawings WHERE id = ?").get(id);
    res.json({ drawing: mapDrawing(updated) });
  });
  router.delete("/drawings/:id", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    const now = Date.now();
    const affected = runInTransaction((tx) => {
      const existing = tx.prepare("SELECT id, name, type FROM drawings WHERE id = ? AND user_id = ? LIMIT 1").get(id, userId);
      if (!existing) return null;
      const boundAlerts = tx.prepare("SELECT id, status FROM alerts WHERE drawing_id = ? AND user_id = ?").all(id, userId);
      tx.prepare(
        `UPDATE alerts
         SET drawing_id = NULL,
             drawing_name_snapshot = ?,
             drawing_type_snapshot = ?,
             status = CASE WHEN status = 'enabled' THEN 'disabled' ELSE status END,
             disabled_reason = ?,
             updated_at = ?
         WHERE drawing_id = ? AND user_id = ?`
      ).run(existing.name, existing.type, DISABLED_REASON_DRAWING_DELETED, now, id, userId);
      tx.prepare("DELETE FROM drawings WHERE id = ? AND user_id = ?").run(id, userId);
      return boundAlerts.map((a) => a.id);
    });
    if (affected === null) {
      res.status(404).json({ error: "\u753B\u7EBF\u4E0D\u5B58\u5728" });
      return;
    }
    for (const alertId of affected) {
      alertEngine.dropAlert(alertId);
    }
    alertEngine.syncSubscriptions();
    res.json({ ok: true, disabledAlertIds: affected });
  });
  const createWebhookSchema = z.object({
    name: z.string().trim().min(1, "\u8BF7\u8F93\u5165 Webhook \u540D\u79F0").max(60),
    url: z.string().trim().min(8, "\u8BF7\u8F93\u5165\u6709\u6548\u7684 Webhook URL").max(500),
    secret: z.string().min(6, "\u7B7E\u540D\u5BC6\u94A5\u81F3\u5C11 6 \u4F4D").max(200)
  });
  router.get("/webhooks", requireAuth, (req, res) => {
    const rows = getDb().prepare("SELECT * FROM webhooks WHERE user_id = ? ORDER BY created_at DESC").all(req.auth.userId);
    res.json({ webhooks: rows.map(mapWebhook) });
  });
  router.post("/webhooks", requireAuth, requireWebhookAccess, async (req, res) => {
    const parsed = createWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Webhook \u53C2\u6570\u65E0\u6548" });
      return;
    }
    const syntax = validateWebhookUrlSyntax(parsed.data.url);
    if (!syntax.ok) {
      res.status(400).json({ error: syntax.error });
      return;
    }
    const id = generateId("wh");
    const now = Date.now();
    getDb().prepare(
      `INSERT INTO webhooks
         (id, user_id, name, url_enc, url_masked, secret_enc, is_sandbox, sandbox_fail_mode, verified, verified_at, last_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, NULL, NULL, ?, ?)`
    ).run(
      id,
      req.auth.userId,
      parsed.data.name,
      encryptSecret(parsed.data.url),
      maskWebhookUrl(parsed.data.url),
      encryptSecret(parsed.data.secret),
      now,
      now
    );
    const verification = await webhookService.verifyWebhook(id, req.auth.userId);
    const row = getDb().prepare("SELECT * FROM webhooks WHERE id = ?").get(id);
    res.status(201).json({ webhook: mapWebhook(row), verification });
  });
  router.post("/webhooks/sandbox", requireAuth, requireWebhookAccess, async (req, res) => {
    const nameRaw = typeof req.body?.name === "string" && req.body.name.trim().length > 0 ? req.body.name.trim().slice(0, 60) : "\u5185\u7F6E\u6D4B\u8BD5\u63A5\u6536\u7AEF";
    const id = generateId("wh");
    const secret = generateWebhookSecret();
    const sandboxUrl = `https://sandbox.local/receive/${id}`;
    const now = Date.now();
    getDb().prepare(
      `INSERT INTO webhooks
         (id, user_id, name, url_enc, url_masked, secret_enc, is_sandbox, sandbox_fail_mode, verified, verified_at, last_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, NULL, NULL, ?, ?)`
    ).run(
      id,
      req.auth.userId,
      nameRaw,
      encryptSecret(sandboxUrl),
      `sandbox://${nameRaw}`,
      encryptSecret(secret),
      now,
      now
    );
    const verification = await webhookService.verifyWebhook(id, req.auth.userId);
    const row = getDb().prepare("SELECT * FROM webhooks WHERE id = ?").get(id);
    res.status(201).json({ webhook: mapWebhook(row), verification });
  });
  router.post("/webhooks/:id/verify", requireAuth, requireWebhookAccess, async (req, res) => {
    const id = String(req.params.id || "");
    const verification = await webhookService.verifyWebhook(id, req.auth.userId);
    const row = getDb().prepare("SELECT * FROM webhooks WHERE id = ? AND user_id = ? LIMIT 1").get(id, req.auth.userId);
    if (!row) {
      res.status(404).json({ error: "Webhook \u4E0D\u5B58\u5728" });
      return;
    }
    res.json({ webhook: mapWebhook(row), verification });
  });
  router.patch("/webhooks/:id/sandbox-mode", requireAuth, requireWebhookAccess, (req, res) => {
    const id = String(req.params.id || "");
    const failMode = Boolean(req.body?.failMode);
    const db = getDb();
    const result = db.prepare(
      "UPDATE webhooks SET sandbox_fail_mode = ?, updated_at = ? WHERE id = ? AND user_id = ? AND is_sandbox = 1"
    ).run(failMode ? 1 : 0, Date.now(), id, req.auth.userId);
    if (result.changes === 0) {
      res.status(404).json({ error: "\u5185\u7F6E\u6D4B\u8BD5\u63A5\u6536\u7AEF\u4E0D\u5B58\u5728" });
      return;
    }
    const row = db.prepare("SELECT * FROM webhooks WHERE id = ?").get(id);
    res.json({ webhook: mapWebhook(row) });
  });
  router.get("/webhooks/:id/deliveries", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const row = getDb().prepare("SELECT id, is_sandbox FROM webhooks WHERE id = ? AND user_id = ? LIMIT 1").get(id, req.auth.userId);
    if (!row || row.is_sandbox !== 1) {
      res.status(404).json({ error: "\u5185\u7F6E\u6D4B\u8BD5\u63A5\u6536\u7AEF\u4E0D\u5B58\u5728" });
      return;
    }
    res.json({ deliveries: webhookService.listSandboxDeliveries(id, req.auth.userId) });
  });
  router.delete("/webhooks/:id", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    const db = getDb();
    const inUse = db.prepare("SELECT COUNT(*) AS cnt FROM alerts WHERE webhook_id = ? AND user_id = ?").get(id, userId);
    if (inUse.cnt > 0) {
      res.status(409).json({
        error: `\u8BE5 Webhook \u4ECD\u88AB ${inUse.cnt} \u6761\u8B66\u62A5\u4F7F\u7528\uFF0C\u8BF7\u5148\u5207\u6362\u6216\u5220\u9664\u76F8\u5173\u8B66\u62A5`
      });
      return;
    }
    const result = db.prepare("DELETE FROM webhooks WHERE id = ? AND user_id = ?").run(id, userId);
    if (result.changes === 0) {
      res.status(404).json({ error: "Webhook \u4E0D\u5B58\u5728" });
      return;
    }
    res.json({ ok: true });
  });
  const createAlertSchema = z.object({
    sourceType: alertSourceSchema.default("drawing"),
    drawingId: z.string().min(1).nullable().optional(),
    symbol: symbolSchema.optional(),
    indicatorParams: z.record(z.string(), z.unknown()).nullable().optional(),
    webhookId: z.string().min(1, "\u8BF7\u9009\u62E9\u4E00\u4E2A\u5DF2\u9A8C\u8BC1\u7684 Webhook \u76EE\u6807"),
    name: z.string().trim().min(1, "\u8BF7\u8F93\u5165\u8B66\u62A5\u540D\u79F0").max(80),
    interval: intervalSchema,
    operator: operatorSchema,
    barCloseConfirm: z.boolean().default(false),
    cooldownSec: z.number().int().min(config.minCooldownSec, `\u51B7\u5374\u65F6\u95F4\u4E0D\u80FD\u4F4E\u4E8E ${config.minCooldownSec} \u79D2`).max(86400, "\u51B7\u5374\u65F6\u95F4\u4E0D\u80FD\u8D85\u8FC7 86400 \u79D2").default(60),
    validFrom: z.number().finite().nullable().optional(),
    validUntil: z.number().finite().nullable().optional(),
    note: z.string().max(400).default(""),
    custom: z.record(z.string(), z.unknown()).default({})
  });
  const updateAlertSchema = z.object({
    webhookId: z.string().min(1).optional(),
    name: z.string().trim().min(1, "\u8B66\u62A5\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A").max(80).optional(),
    interval: intervalSchema.optional(),
    operator: operatorSchema.optional(),
    indicatorParams: z.record(z.string(), z.unknown()).nullable().optional(),
    barCloseConfirm: z.boolean().optional(),
    cooldownSec: z.number().int().min(config.minCooldownSec, `\u51B7\u5374\u65F6\u95F4\u4E0D\u80FD\u4F4E\u4E8E ${config.minCooldownSec} \u79D2`).max(86400).optional(),
    validFrom: z.number().finite().nullable().optional(),
    validUntil: z.number().finite().nullable().optional(),
    note: z.string().max(400).optional(),
    custom: z.record(z.string(), z.unknown()).optional()
  });
  router.get("/alerts", requireAuth, (req, res) => {
    const userId = req.auth.userId;
    const clauses = ["a.user_id = ?"];
    const params = [userId];
    if (typeof req.query.status === "string" && ["enabled", "disabled", "expired"].includes(req.query.status)) {
      clauses.push("a.status = ?");
      params.push(req.query.status);
    }
    if (typeof req.query.symbol === "string" && req.query.symbol.trim()) {
      clauses.push("a.symbol = ?");
      params.push(req.query.symbol.trim().toUpperCase());
    }
    if (typeof req.query.interval === "string" && SUPPORTED_INTERVALS.includes(req.query.interval)) {
      clauses.push("a.interval = ?");
      params.push(req.query.interval);
    }
    const rows = getDb().prepare(
      `SELECT a.*,
                d.name AS current_drawing_name,
                d.type AS current_drawing_type,
                w.name AS webhook_name,
                w.url_masked AS webhook_url_masked
         FROM alerts a
         LEFT JOIN drawings d ON d.id = a.drawing_id
         LEFT JOIN webhooks w ON w.id = a.webhook_id
         WHERE ${clauses.join(" AND ")}
         ORDER BY a.created_at DESC`
    ).all(...params);
    res.json({ alerts: rows.map(mapAlert) });
  });
  router.post("/alerts", requireAuth, requireWebhookAccess, (req, res) => {
    const parsed = createAlertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "\u8B66\u62A5\u53C2\u6570\u65E0\u6548" });
      return;
    }
    const d = parsed.data;
    const userId = req.auth.userId;
    const sourceType = d.sourceType || "drawing";
    if (!getAllowedOperatorsForSource(sourceType).includes(d.operator)) {
      res.status(400).json({ error: "所选触发算子与警报类型不匹配" });
      return;
    }
    if (d.validFrom !== null && d.validFrom !== void 0 && d.validUntil !== null && d.validUntil !== void 0 && d.validFrom >= d.validUntil) {
      res.status(400).json({ error: "\u751F\u6548\u7ED3\u675F\u65F6\u95F4\u5FC5\u987B\u665A\u4E8E\u5F00\u59CB\u65F6\u95F4" });
      return;
    }
    const now = Date.now();
    if (d.validUntil !== null && d.validUntil !== void 0 && d.validUntil <= now) {
      res.status(400).json({ error: "\u751F\u6548\u7ED3\u675F\u65F6\u95F4\u5FC5\u987B\u665A\u4E8E\u5F53\u524D\u65F6\u95F4" });
      return;
    }
    const db = getDb();
    let drawing = null;
    let targetSymbol = d.symbol || null;
    let normalizedIndicatorParams = null;
    if (sourceType === "drawing") {
      if (!d.drawingId) {
        res.status(400).json({ error: "画线警报必须绑定到一条画线" });
        return;
      }
      drawing = db.prepare("SELECT id, symbol, name, type FROM drawings WHERE id = ? AND user_id = ? LIMIT 1").get(d.drawingId, userId);
      if (!drawing) {
        res.status(400).json({ error: "\u6307\u5B9A\u7684\u753B\u7EBF\u4E0D\u5B58\u5728\uFF0C\u8BF7\u5148\u5728\u4E3B\u56FE\u7ED8\u5236\u5E76\u9009\u62E9\u753B\u7EBF" });
        return;
      }
      targetSymbol = drawing.symbol;
    } else {
      if (!targetSymbol) {
        res.status(400).json({ error: "指标警报必须指定交易对" });
        return;
      }
      normalizedIndicatorParams = normalizeIndicatorParams(sourceType, d.indicatorParams || {});
    }
    const webhook = db.prepare("SELECT id, verified FROM webhooks WHERE id = ? AND user_id = ? LIMIT 1").get(d.webhookId, userId);
    if (!webhook) {
      res.status(400).json({ error: "\u6307\u5B9A\u7684 Webhook \u4E0D\u5B58\u5728" });
      return;
    }
    if (webhook.verified !== 1) {
      res.status(400).json({ error: "\u4EC5\u5141\u8BB8\u7ED1\u5B9A\u5DF2\u901A\u8FC7\u9A8C\u8BC1\u7684 Webhook" });
      return;
    }
    const latest = marketService.getLatestKline(targetSymbol, d.interval);
    const baselinePrice = sourceType === "drawing" && !d.barCloseConfirm && latest ? latest.close : null;
    const baselineTime = baselinePrice !== null ? latest?.eventTime ?? now : null;
    const id = generateId("alt");
    db.prepare(
      `INSERT INTO alerts (
        id, user_id, source_type, drawing_id, drawing_name_snapshot, drawing_type_snapshot,
        indicator_params_json, webhook_id,
        name, symbol, interval, operator, bar_close_confirm, status, disabled_reason,
        cooldown_sec, valid_from, valid_until, note, custom_json,
        last_eval_price, last_eval_time, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'enabled', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      userId,
      sourceType,
      drawing ? drawing.id : null,
      drawing ? drawing.name : null,
      drawing ? drawing.type : null,
      normalizedIndicatorParams ? JSON.stringify(normalizedIndicatorParams) : null,
      webhook.id,
      d.name,
      targetSymbol,
      d.interval,
      d.operator,
      d.barCloseConfirm ? 1 : 0,
      d.cooldownSec,
      d.validFrom ?? null,
      d.validUntil ?? null,
      d.note,
      JSON.stringify(d.custom),
      baselinePrice,
      baselineTime,
      now,
      now
    );
    alertEngine.resetAlertBaseline(
      id,
      baselinePrice !== null && baselineTime !== null ? { price: baselinePrice, time: baselineTime } : null
    );
    if (sourceType !== "drawing") {
      void alertEngine.warmIndicatorSeries(targetSymbol, d.interval);
    }
    alertEngine.syncSubscriptions();
    res.status(201).json({ alert: selectAlertWithJoins(id, userId) });
  });
  router.patch("/alerts/:id", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    const parsed = updateAlertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "\u8B66\u62A5\u53C2\u6570\u65E0\u6548" });
      return;
    }
    const db = getDb();
    const existing = db.prepare("SELECT * FROM alerts WHERE id = ? AND user_id = ? LIMIT 1").get(id, userId);
    if (!existing) {
      res.status(404).json({ error: "\u8B66\u62A5\u4E0D\u5B58\u5728" });
      return;
    }
    const d = parsed.data;
    const sourceType = existing.source_type || "drawing";
    if (d.operator !== void 0 && !getAllowedOperatorsForSource(sourceType).includes(d.operator)) {
      res.status(400).json({ error: "所选触发算子与警报类型不匹配" });
      return;
    }
    if (d.webhookId !== void 0) {
      const wh = db.prepare("SELECT id, verified FROM webhooks WHERE id = ? AND user_id = ? LIMIT 1").get(d.webhookId, userId);
      if (!wh) {
        res.status(400).json({ error: "\u6307\u5B9A\u7684 Webhook \u4E0D\u5B58\u5728" });
        return;
      }
      if (wh.verified !== 1) {
        res.status(400).json({ error: "\u4EC5\u5141\u8BB8\u7ED1\u5B9A\u5DF2\u901A\u8FC7\u9A8C\u8BC1\u7684 Webhook" });
        return;
      }
    }
    const nextValidFrom = d.validFrom !== void 0 ? d.validFrom : existing.valid_from;
    const nextValidUntil = d.validUntil !== void 0 ? d.validUntil : existing.valid_until;
    if (nextValidFrom !== null && nextValidUntil !== null && nextValidFrom >= nextValidUntil) {
      res.status(400).json({ error: "\u751F\u6548\u7ED3\u675F\u65F6\u95F4\u5FC5\u987B\u665A\u4E8E\u5F00\u59CB\u65F6\u95F4" });
      return;
    }
    const nextIndicatorParamsJson = sourceType !== "drawing" && d.indicatorParams !== void 0
      ? JSON.stringify(normalizeIndicatorParams(sourceType, d.indicatorParams || {}))
      : existing.indicator_params_json;
    const indicatorChanged = sourceType !== "drawing" && nextIndicatorParamsJson !== existing.indicator_params_json;
    const conditionChanged = indicatorChanged || d.operator !== void 0 && d.operator !== existing.operator || d.barCloseConfirm !== void 0 && (d.barCloseConfirm ? 1 : 0) !== existing.bar_close_confirm || d.interval !== void 0 && d.interval !== existing.interval;
    const now = Date.now();
    const nextInterval = d.interval ?? existing.interval;
    const nextBarClose = d.barCloseConfirm !== void 0 ? d.barCloseConfirm : existing.bar_close_confirm === 1;
    let status = existing.status;
    let disabledReason = existing.disabled_reason;
    if (status === "expired" && (nextValidUntil === null || nextValidUntil > now)) {
      status = "disabled";
      disabledReason = "\u6709\u6548\u671F\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u624B\u52A8\u542F\u7528";
    }
    db.prepare(
      `UPDATE alerts
       SET webhook_id = ?, name = ?, interval = ?, operator = ?, indicator_params_json = ?,
           bar_close_confirm = ?,
           cooldown_sec = ?, valid_from = ?, valid_until = ?, note = ?, custom_json = ?,
           status = ?, disabled_reason = ?,
           last_eval_price = CASE WHEN ? THEN NULL ELSE last_eval_price END,
           last_eval_time = CASE WHEN ? THEN NULL ELSE last_eval_time END,
           last_bar_open_time = CASE WHEN ? THEN NULL ELSE last_bar_open_time END,
           last_bar_close_price = CASE WHEN ? THEN NULL ELSE last_bar_close_price END,
           last_bar_close_time = CASE WHEN ? THEN NULL ELSE last_bar_close_time END,
           last_closed_bar_open_time = CASE WHEN ? THEN NULL ELSE last_closed_bar_open_time END,
           updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      d.webhookId ?? String(existing.webhook_id),
      d.name ?? String(existing.name),
      nextInterval,
      d.operator ?? String(existing.operator),
      nextIndicatorParamsJson,
      nextBarClose ? 1 : 0,
      d.cooldownSec ?? Number(existing.cooldown_sec),
      nextValidFrom,
      nextValidUntil,
      d.note ?? String(existing.note ?? ""),
      d.custom !== void 0 ? JSON.stringify(d.custom) : String(existing.custom_json ?? "{}"),
      status,
      disabledReason,
      conditionChanged ? 1 : 0,
      conditionChanged ? 1 : 0,
      conditionChanged ? 1 : 0,
      conditionChanged ? 1 : 0,
      conditionChanged ? 1 : 0,
      conditionChanged ? 1 : 0,
      now,
      id,
      userId
    );
    if (conditionChanged) {
      alertEngine.resetAlertBaseline(id, null);
    }
    if (sourceType !== "drawing") {
      void alertEngine.warmIndicatorSeries(String(existing.symbol), nextInterval);
    }
    alertEngine.syncSubscriptions();
    res.json({ alert: selectAlertWithJoins(id, userId) });
  });
  router.post("/alerts/:id/toggle", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    const db = getDb();
    const existing = db.prepare("SELECT * FROM alerts WHERE id = ? AND user_id = ? LIMIT 1").get(id, userId);
    if (!existing) {
      res.status(404).json({ error: "\u8B66\u62A5\u4E0D\u5B58\u5728" });
      return;
    }
    const sourceType = existing.source_type || "drawing";
    const currentStatus = existing.status;
    const enable = req.body?.enabled !== void 0 ? Boolean(req.body.enabled) : currentStatus !== "enabled";
    const now = Date.now();
    if (enable) {
      if (!hasWebhookAccess(userId, now)) {
        res.status(402).json({
          error: "请先通过 Base 主网 USDC 支付解锁 Webhook 使用权限后再启用警报",
          code: "WEBHOOK_ACCESS_REQUIRED",
          access: getUserWebhookAccess(userId, now)
        });
        return;
      }
      if (existing.status === "expired" || existing.valid_until !== null && Number(existing.valid_until) <= now) {
        res.status(400).json({ error: "\u8BE5\u8B66\u62A5\u5DF2\u8FC7\u671F\uFF0C\u65E0\u6CD5\u76F4\u63A5\u542F\u7528\uFF0C\u8BF7\u5148\u5EF6\u957F\u6709\u6548\u671F" });
        return;
      }
      if (sourceType === "drawing" && !existing.drawing_id) {
        res.status(400).json({ error: "\u5173\u8054\u753B\u7EBF\u5DF2\u5220\u9664\uFF0C\u8BF7\u5148\u91CD\u65B0\u7ED1\u5B9A\u5230\u65B0\u753B\u7EBF\u540E\u518D\u542F\u7528" });
        return;
      }
      const wh = db.prepare("SELECT verified FROM webhooks WHERE id = ? AND user_id = ? LIMIT 1").get(existing.webhook_id, userId);
      if (!wh || wh.verified !== 1) {
        res.status(400).json({ error: "\u7ED1\u5B9A\u7684 Webhook \u5C1A\u672A\u9A8C\u8BC1\uFF0C\u8BF7\u5148\u9A8C\u8BC1\u6216\u66F4\u6362 Webhook" });
        return;
      }
      const symbol = String(existing.symbol);
      const interval = existing.interval;
      const barClose = existing.bar_close_confirm === 1;
      const latest = marketService.getLatestKline(symbol, interval);
      const baselinePrice = sourceType === "drawing" && !barClose && latest ? latest.close : null;
      const baselineTime = baselinePrice !== null ? latest?.eventTime ?? now : null;
      db.prepare(
        `UPDATE alerts
         SET status = 'enabled', disabled_reason = NULL,
             last_eval_price = ?, last_eval_time = ?,
             last_bar_open_time = NULL, last_bar_close_price = NULL,
             last_bar_close_time = NULL, last_closed_bar_open_time = NULL,
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(baselinePrice, baselineTime, now, id, userId);
      alertEngine.resetAlertBaseline(
        id,
        baselinePrice !== null && baselineTime !== null ? { price: baselinePrice, time: baselineTime } : null
      );
      if (sourceType !== "drawing") {
        void alertEngine.warmIndicatorSeries(symbol, interval);
      }
    } else {
      db.prepare(
        `UPDATE alerts SET status = 'disabled', disabled_reason = '\u624B\u52A8\u7981\u7528', updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(now, id, userId);
      alertEngine.dropAlert(id);
    }
    alertEngine.syncSubscriptions();
    res.json({ alert: selectAlertWithJoins(id, userId) });
  });
  router.post("/alerts/:id/rebind", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    const drawingId = typeof req.body?.drawingId === "string" ? req.body.drawingId : "";
    const autoEnable = Boolean(req.body?.enable ?? true);
    const db = getDb();
    const existing = db.prepare("SELECT * FROM alerts WHERE id = ? AND user_id = ? LIMIT 1").get(id, userId);
    if (!existing) {
      res.status(404).json({ error: "\u8B66\u62A5\u4E0D\u5B58\u5728" });
      return;
    }
    if ((existing.source_type || "drawing") !== "drawing") {
      res.status(400).json({ error: "指标警报无需绑定画线" });
      return;
    }
    const drawing = db.prepare("SELECT id, symbol, name, type FROM drawings WHERE id = ? AND user_id = ? LIMIT 1").get(drawingId, userId);
    if (!drawing) {
      res.status(400).json({ error: "\u76EE\u6807\u753B\u7EBF\u4E0D\u5B58\u5728" });
      return;
    }
    if (drawing.symbol !== existing.symbol) {
      res.status(400).json({ error: `\u4EC5\u652F\u6301\u91CD\u65B0\u7ED1\u5B9A\u5230\u76F8\u540C\u4EA4\u6613\u5BF9\uFF08${existing.symbol}\uFF09\u7684\u753B\u7EBF` });
      return;
    }
    const now = Date.now();
    const isExpired = existing.valid_until !== null && Number(existing.valid_until) <= now;
    if (autoEnable && !isExpired && !hasWebhookAccess(userId, now)) {
      res.status(402).json({
        error: "请先解锁 Webhook 权限后再启用警报（或取消勾选“绑定后立即恢复启用”）",
        code: "WEBHOOK_ACCESS_REQUIRED",
        access: getUserWebhookAccess(userId, now)
      });
      return;
    }
    const nextStatus = autoEnable && !isExpired ? "enabled" : isExpired ? "expired" : "disabled";
    db.prepare(
      `UPDATE alerts
       SET drawing_id = ?, drawing_name_snapshot = ?, drawing_type_snapshot = ?,
           status = ?, disabled_reason = CASE WHEN ? = 'enabled' THEN NULL ELSE disabled_reason END,
           last_eval_price = NULL, last_eval_time = NULL,
           last_bar_open_time = NULL, last_bar_close_price = NULL,
           last_bar_close_time = NULL, last_closed_bar_open_time = NULL,
           updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(drawing.id, drawing.name, drawing.type, nextStatus, nextStatus, now, id, userId);
    alertEngine.resetAlertBaseline(id, null);
    alertEngine.syncSubscriptions();
    res.json({ alert: selectAlertWithJoins(id, userId) });
  });
  router.delete("/alerts/:id", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    alertEngine.dropAlert(id);
    const result = getDb().prepare("DELETE FROM alerts WHERE id = ? AND user_id = ?").run(id, userId);
    if (result.changes === 0) {
      res.status(404).json({ error: "\u8B66\u62A5\u4E0D\u5B58\u5728" });
      return;
    }
    alertEngine.syncSubscriptions();
    res.json({ ok: true });
  });
  router.get("/history", requireAuth, (req, res) => {
    const userId = req.auth.userId;
    const clauses = ["user_id = ?"];
    const params = [userId];
    if (typeof req.query.alertId === "string" && req.query.alertId.trim()) {
      clauses.push("alert_id = ?");
      params.push(req.query.alertId.trim());
    }
    if (typeof req.query.symbol === "string" && req.query.symbol.trim()) {
      clauses.push("symbol = ?");
      params.push(req.query.symbol.trim().toUpperCase());
    }
    if (typeof req.query.status === "string" && ["pending", "retrying", "success", "failed", "suppressed"].includes(req.query.status)) {
      clauses.push("delivery_status = ?");
      params.push(req.query.status);
    }
    const pageRaw = Number.parseInt(String(req.query.page ?? "1"), 10);
    const sizeRaw = Number.parseInt(String(req.query.pageSize ?? "20"), 10);
    const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
    const pageSize = Number.isFinite(sizeRaw) ? Math.max(5, Math.min(100, sizeRaw)) : 20;
    const offset = (page - 1) * pageSize;
    const db = getDb();
    const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM trigger_history WHERE ${clauses.join(" AND ")}`).get(...params);
    const rows = db.prepare(
      `SELECT * FROM trigger_history
         WHERE ${clauses.join(" AND ")}
         ORDER BY triggered_at DESC
         LIMIT ? OFFSET ?`
    ).all(...params, pageSize, offset);
    res.json({
      records: rows.map(mapHistory),
      total: totalRow.cnt,
      page,
      pageSize
    });
  });
  router.delete("/alerts/:id/history", requireAuth, (req, res) => {
    const id = String(req.params.id || "");
    const userId = req.auth.userId;
    const db = getDb();
    const alert = db.prepare("SELECT id FROM alerts WHERE id = ? AND user_id = ? LIMIT 1").get(id, userId);
    if (!alert) {
      res.status(404).json({ error: "\u8B66\u62A5\u4E0D\u5B58\u5728" });
      return;
    }
    const result = db.prepare("DELETE FROM trigger_history WHERE alert_id = ? AND user_id = ?").run(id, userId);
    res.json({ ok: true, deletedCount: Number(result.changes) });
  });
  return router;
}
export {
  createApiRouter
};
