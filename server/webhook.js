import { hasWebhookAccess } from "./billing.js";
import { config } from "./config.js";
import { getDb } from "./db.js";
import {
  buildSignedWebhookUrl,
  decryptSecret,
  generateId,
  validateOutboundWebhookUrl,
  verifyWebhookSignature
} from "./security.js";
import {
  WEBHOOK_RETRY_DELAYS_MS
} from "../shared/constants.js";
class WebhookDeliveryService {
  // Tracks active timers & in-flight requests per alertId so deletion immediately cancels retries (PRD §5)
  pendingByAlert = /* @__PURE__ */ new Map();
  listeners = /* @__PURE__ */ new Set();
  onDeliveryUpdate(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  emitUpdate(params) {
    for (const cb of this.listeners) {
      try {
        cb(params);
      } catch {
      }
    }
  }
  trackJob(alertId, job) {
    let set = this.pendingByAlert.get(alertId);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.pendingByAlert.set(alertId, set);
    }
    set.add(job);
  }
  untrackJob(alertId, job) {
    const set = this.pendingByAlert.get(alertId);
    if (!set) return;
    set.delete(job);
    if (set.size === 0) {
      this.pendingByAlert.delete(alertId);
    }
  }
  cancelForAlert(alertId) {
    const set = this.pendingByAlert.get(alertId);
    if (!set) return 0;
    let count = 0;
    for (const job of set) {
      job.cancelled = true;
      if (job.timer) clearTimeout(job.timer);
      if (job.controller) job.controller.abort();
      count += 1;
    }
    this.pendingByAlert.delete(alertId);
    return count;
  }
  cancelForUser(userId) {
    if (!userId || this.pendingByAlert.size === 0) return 0;
    const rows = getDb().prepare("SELECT id FROM alerts WHERE user_id = ?").all(userId);
    let cancelled = 0;
    for (const row of rows) {
      cancelled += this.cancelForAlert(String(row.id));
    }
    return cancelled;
  }
  cancelAll() {
    for (const alertId of Array.from(this.pendingByAlert.keys())) {
      this.cancelForAlert(alertId);
    }
  }
  getWebhookRow(webhookId, userId) {
    const db = getDb();
    const row = userId ? db.prepare("SELECT * FROM webhooks WHERE id = ? AND user_id = ? LIMIT 1").get(webhookId, userId) : db.prepare("SELECT * FROM webhooks WHERE id = ? LIMIT 1").get(webhookId);
    return row ?? null;
  }
  recordSandboxRequest(params) {
    const db = getDb();
    const id = generateId("sbx");
    db.prepare(
      `INSERT INTO sandbox_deliveries
       (id, webhook_id, user_id, method, query_json, headers_json, body_json, signature_valid, response_status, response_body_json, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.webhookId,
      params.userId,
      params.method,
      JSON.stringify(params.query),
      JSON.stringify(params.headers),
      params.body === void 0 ? null : JSON.stringify(params.body),
      params.signatureValid ? 1 : 0,
      params.responseStatus,
      JSON.stringify(params.responseBody),
      Date.now()
    );
    db.prepare(
      `DELETE FROM sandbox_deliveries
       WHERE webhook_id = ? AND id NOT IN (
         SELECT id FROM sandbox_deliveries WHERE webhook_id = ? ORDER BY received_at DESC LIMIT 100
       )`
    ).run(params.webhookId, params.webhookId);
  }
  listSandboxDeliveries(webhookId, userId) {
    const db = getDb();
    const rows = db.prepare(
      `SELECT * FROM sandbox_deliveries
         WHERE webhook_id = ? AND user_id = ?
         ORDER BY received_at DESC LIMIT 50`
    ).all(webhookId, userId);
    return rows.map((r) => ({
      id: r.id,
      webhookId: r.webhook_id,
      method: r.method,
      query: JSON.parse(r.query_json),
      headers: JSON.parse(r.headers_json),
      body: r.body_json ? JSON.parse(r.body_json) : null,
      signatureValid: r.signature_valid === 1,
      responseStatus: r.response_status,
      responseBody: r.response_body_json ? JSON.parse(r.response_body_json) : null,
      receivedAt: r.received_at
    }));
  }
  /**
   * PRD §3.5: Send GET request with `timestamp`, `nonce`, `signature` query params.
   * Only HTTP 2xx returning JSON `code === 0` marks the webhook as verified.
   */
  async verifyWebhook(webhookId, userId) {
    const row = this.getWebhookRow(webhookId, userId);
    if (!row) {
      return { verified: false, error: "Webhook \u4E0D\u5B58\u5728", httpStatus: null };
    }
    let rawUrl;
    let secret;
    try {
      rawUrl = decryptSecret(row.url_enc);
      secret = decryptSecret(row.secret_enc);
    } catch {
      const msg = "\u670D\u52A1\u7AEF\u52A0\u5BC6\u5BC6\u94A5\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u6DFB\u52A0\u8BE5 Webhook";
      getDb().prepare("UPDATE webhooks SET verified = 0, last_error = ?, updated_at = ? WHERE id = ?").run(msg, Date.now(), webhookId);
      return { verified: false, error: msg, httpStatus: null };
    }
    if (row.is_sandbox === 1) {
      const { timestamp, nonce, signature } = buildSignedWebhookUrl(
        `https://sandbox.local/receive/${row.id}`,
        secret
      );
      const sigOk = verifyWebhookSignature(timestamp, nonce, secret, signature);
      const shouldFail = row.sandbox_fail_mode === 1 || !sigOk;
      const responseStatus = shouldFail ? 500 : 200;
      const responseBody = shouldFail ? { code: 500, message: "\u6A21\u62DF\u63A5\u6536\u7AEF\u5F02\u5E38" } : { code: 0, message: "ok" };
      this.recordSandboxRequest({
        webhookId: row.id,
        userId: row.user_id,
        method: "GET",
        query: { timestamp, nonce, signature },
        headers: { accept: "application/json" },
        body: void 0,
        signatureValid: sigOk,
        responseStatus,
        responseBody
      });
      const now = Date.now();
      if (!shouldFail) {
        getDb().prepare(
          "UPDATE webhooks SET verified = 1, verified_at = ?, last_error = NULL, updated_at = ? WHERE id = ?"
        ).run(now, now, row.id);
        return { verified: true, error: null, httpStatus: 200 };
      }
      const err = "\u5185\u7F6E\u6D4B\u8BD5\u63A5\u6536\u7AEF\u5F53\u524D\u5904\u4E8E\u6A21\u62DF\u5931\u8D25\u6A21\u5F0F\uFF08\u8FD4\u56DE HTTP 500\uFF09";
      getDb().prepare("UPDATE webhooks SET verified = 0, last_error = ?, updated_at = ? WHERE id = ?").run(err, now, row.id);
      return { verified: false, error: err, httpStatus: 500 };
    }
    const ssrf = await validateOutboundWebhookUrl(rawUrl);
    if (!ssrf.ok) {
      getDb().prepare("UPDATE webhooks SET verified = 0, last_error = ?, updated_at = ? WHERE id = ?").run(ssrf.error, Date.now(), row.id);
      return { verified: false, error: ssrf.error, httpStatus: null };
    }
    const { signedUrl } = buildSignedWebhookUrl(rawUrl, secret);
    let httpStatus = null;
    try {
      const res = await fetch(signedUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        redirect: "manual",
        signal: AbortSignal.timeout(config.webhookTimeoutMs)
      });
      httpStatus = res.status;
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`\u9A8C\u8BC1\u8BF7\u6C42\u4E0D\u5141\u8BB8\u91CD\u5B9A\u5411\uFF08HTTP ${res.status}\uFF09`);
      }
      if (!res.ok) {
        throw new Error(`\u63A5\u6536\u7AEF\u8FD4\u56DE\u975E 2xx \u72B6\u6001\u7801\uFF08HTTP ${res.status}\uFF09`);
      }
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('\u63A5\u6536\u7AEF\u54CD\u5E94\u4E0D\u662F\u6709\u6548\u7684 JSON\uFF0C\u9700\u8FD4\u56DE {"code": 0}');
      }
      if (!data || data.code !== 0) {
        throw new Error(`\u9A8C\u8BC1\u5931\u8D25\uFF1A\u54CD\u5E94 JSON \u9700\u5305\u542B code === 0\uFF08\u5B9E\u9645\u4E3A ${String(data?.code)}\uFF09`);
      }
      const now = Date.now();
      getDb().prepare(
        "UPDATE webhooks SET verified = 1, verified_at = ?, last_error = NULL, updated_at = ? WHERE id = ?"
      ).run(now, now, row.id);
      return { verified: true, error: null, httpStatus };
    } catch (err) {
      const msg = err instanceof Error ? err.name === "TimeoutError" ? `\u9A8C\u8BC1\u8BF7\u6C42\u8D85\u65F6\uFF08\u8D85\u8FC7 ${config.webhookTimeoutMs}ms\uFF09` : err.message : "\u9A8C\u8BC1\u8BF7\u6C42\u5931\u8D25";
      getDb().prepare("UPDATE webhooks SET verified = 0, last_error = ?, updated_at = ? WHERE id = ?").run(msg, Date.now(), row.id);
      return { verified: false, error: msg, httpStatus };
    }
  }
  enqueueDelivery(params) {
    const job = { timer: null, controller: null, cancelled: false };
    this.trackJob(params.alertId, job);
    setImmediate(() => {
      if (job.cancelled) {
        this.untrackJob(params.alertId, job);
        return;
      }
      void this.attemptDelivery(params, job, 0);
    });
  }
  async attemptDelivery(params, job, attempt) {
    if (job.cancelled) {
      this.untrackJob(params.alertId, job);
      return;
    }
    const db = getDb();
    const alertExists = db.prepare("SELECT 1 FROM alerts WHERE id = ? AND user_id = ? LIMIT 1").get(params.alertId, params.userId);
    if (!alertExists) {
      this.untrackJob(params.alertId, job);
      return;
    }
    if (!hasWebhookAccess(params.userId)) {
      this.markFinalFailure(params, attempt, null, "Webhook 授权已过期，已停止推送与重试");
      this.untrackJob(params.alertId, job);
      return;
    }
    const row = this.getWebhookRow(params.webhookId, params.userId);
    if (!row || row.verified !== 1) {
      this.markFinalFailure(params, attempt, null, "Webhook \u4E0D\u5B58\u5728\u6216\u672A\u901A\u8FC7\u9A8C\u8BC1");
      this.untrackJob(params.alertId, job);
      return;
    }
    let rawUrl;
    let secret;
    try {
      rawUrl = decryptSecret(row.url_enc);
      secret = decryptSecret(row.secret_enc);
    } catch {
      this.markFinalFailure(params, attempt, null, "\u670D\u52A1\u7AEF\u52A0\u5BC6\u5BC6\u94A5\u5DF2\u53D8\u66F4\uFF0C\u65E0\u6CD5\u89E3\u5BC6 Webhook");
      this.untrackJob(params.alertId, job);
      return;
    }
    let httpStatus = null;
    let errorMessage = null;
    let succeeded = false;
    if (row.is_sandbox === 1) {
      const { timestamp, nonce, signature } = buildSignedWebhookUrl(
        `https://sandbox.local/receive/${row.id}`,
        secret
      );
      const sigOk = verifyWebhookSignature(timestamp, nonce, secret, signature);
      const shouldFail = row.sandbox_fail_mode === 1;
      httpStatus = shouldFail ? 500 : 200;
      const responseBody = shouldFail ? { code: 500, message: "\u6A21\u62DF\u63A5\u6536\u7AEF\u5931\u8D25" } : { code: 0, message: "received" };
      this.recordSandboxRequest({
        webhookId: row.id,
        userId: row.user_id,
        method: "POST",
        query: { timestamp, nonce, signature },
        headers: { "content-type": "application/json" },
        body: params.payload,
        signatureValid: sigOk,
        responseStatus: httpStatus,
        responseBody
      });
      if (!shouldFail) {
        succeeded = true;
      } else {
        errorMessage = "\u5185\u7F6E\u6D4B\u8BD5\u63A5\u6536\u7AEF\u8FD4\u56DE HTTP 500\uFF08\u6A21\u62DF\u5931\u8D25\u6A21\u5F0F\uFF09";
      }
    } else {
      const ssrf = await validateOutboundWebhookUrl(rawUrl);
      if (!ssrf.ok) {
        this.markFinalFailure(params, attempt, null, ssrf.error);
        this.untrackJob(params.alertId, job);
        return;
      }
      const { signedUrl } = buildSignedWebhookUrl(rawUrl, secret);
      const controller = new AbortController();
      job.controller = controller;
      const timeout = setTimeout(() => controller.abort(), config.webhookTimeoutMs);
      try {
        const res = await fetch(signedUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params.payload),
          redirect: "manual",
          signal: controller.signal
        });
        httpStatus = res.status;
        if (res.status >= 300 && res.status < 400) {
          errorMessage = `Webhook \u4E0D\u5141\u8BB8\u91CD\u5B9A\u5411\uFF08HTTP ${res.status}\uFF09`;
        } else if (res.ok) {
          succeeded = true;
        } else {
          errorMessage = `\u63A5\u6536\u7AEF\u8FD4\u56DE HTTP ${res.status}`;
        }
      } catch (err) {
        if (job.cancelled) {
          clearTimeout(timeout);
          this.untrackJob(params.alertId, job);
          return;
        }
        errorMessage = err instanceof Error && err.name === "AbortError" ? `\u8BF7\u6C42\u8D85\u65F6\uFF08\u8D85\u8FC7 ${config.webhookTimeoutMs}ms\uFF09` : err instanceof Error ? err.message : "\u7F51\u7EDC\u8FDE\u63A5\u9519\u8BEF";
      } finally {
        clearTimeout(timeout);
        job.controller = null;
      }
    }
    if (job.cancelled) {
      this.untrackJob(params.alertId, job);
      return;
    }
    if (succeeded) {
      db.prepare(
        `UPDATE trigger_history
         SET delivery_status = 'success', http_status = ?, retry_count = ?, error_message = NULL
         WHERE id = ?`
      ).run(httpStatus, attempt, params.recordId);
      this.emitUpdate({
        userId: params.userId,
        recordId: params.recordId,
        alertId: params.alertId,
        deliveryStatus: "success",
        httpStatus,
        retryCount: attempt,
        errorMessage: null
      });
      this.untrackJob(params.alertId, job);
      return;
    }
    if (attempt < WEBHOOK_RETRY_DELAYS_MS.length) {
      const delayMs = WEBHOOK_RETRY_DELAYS_MS[attempt];
      const nextRetry = attempt + 1;
      db.prepare(
        `UPDATE trigger_history
         SET delivery_status = 'retrying', http_status = ?, retry_count = ?, error_message = ?
         WHERE id = ?`
      ).run(httpStatus, nextRetry, `${errorMessage}\uFF08\u5C06\u5728 ${delayMs / 1e3}s \u540E\u7B2C ${nextRetry} \u6B21\u91CD\u8BD5\uFF09`, params.recordId);
      this.emitUpdate({
        userId: params.userId,
        recordId: params.recordId,
        alertId: params.alertId,
        deliveryStatus: "retrying",
        httpStatus,
        retryCount: nextRetry,
        errorMessage: `${errorMessage}\uFF08\u5C06\u5728 ${delayMs / 1e3}s \u540E\u91CD\u8BD5\uFF09`
      });
      job.timer = setTimeout(() => {
        job.timer = null;
        void this.attemptDelivery(params, job, nextRetry);
      }, delayMs);
      return;
    }
    this.markFinalFailure(params, attempt, httpStatus, errorMessage || "\u63A8\u9001\u5931\u8D25");
    this.untrackJob(params.alertId, job);
  }
  markFinalFailure(params, retryCount, httpStatus, errorMessage) {
    const db = getDb();
    db.prepare(
      `UPDATE trigger_history
       SET delivery_status = 'failed', http_status = ?, retry_count = ?, error_message = ?
       WHERE id = ?`
    ).run(httpStatus, retryCount, errorMessage, params.recordId);
    db.prepare(
      `UPDATE alerts
       SET failure_count = failure_count + 1, last_failure_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(errorMessage, Date.now(), params.alertId);
    this.emitUpdate({
      userId: params.userId,
      recordId: params.recordId,
      alertId: params.alertId,
      deliveryStatus: "failed",
      httpStatus,
      retryCount,
      errorMessage
    });
  }
}
const webhookService = new WebhookDeliveryService();
export {
  WebhookDeliveryService,
  webhookService
};
