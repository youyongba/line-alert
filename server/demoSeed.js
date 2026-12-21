import { runInTransaction } from "./db.js";
import { marketService } from "./market.js";
import {
  buildSignedWebhookUrl,
  encryptSecret,
  generateId,
  generateWebhookSecret
} from "./security.js";
import { roundPrice } from "../shared/alertMath.js";
import { DISABLED_REASON_DRAWING_DELETED } from "../shared/constants.js";
async function seedDemoWorkspace(userId) {
  const klines = await marketService.getHistoricalKlines({
    symbol: "BTCUSDT",
    interval: "15m",
    limit: 80
  });
  if (klines.length < 30) return;
  const now = Date.now();
  const latest = klines[klines.length - 1];
  const recent = klines.slice(-65);
  const price = latest.close;
  const recentHigh = Math.max(...recent.map((k) => k.high));
  const recentLow = Math.min(...recent.map((k) => k.low));
  const span = Math.max(price * 4e-3, recentHigh - recentLow);
  const pickLowest = (slice) => slice.reduce((best, cur) => cur.low < best.low ? cur : best, slice[0]);
  const barA = pickLowest(klines.slice(Math.max(0, klines.length - 58), klines.length - 36));
  const barB = pickLowest(klines.slice(klines.length - 26, klines.length - 12));
  const barStart = klines[Math.max(0, klines.length - 56)];
  const barHist = klines[klines.length - 8];
  const trendP1 = roundPrice(barA.low, 2);
  let trendP2 = roundPrice(barB.low, 2);
  if (trendP2 === trendP1) {
    trendP2 = roundPrice(trendP1 + Math.max(0.5, span * 0.04), 2);
  }
  const trendName = trendP2 >= trendP1 ? "\u77ED\u7EBF\u4E0A\u5347\u8D8B\u52BF\u7EBF" : "\u77ED\u7EBF\u4E0B\u964D\u8D8B\u52BF\u7EBF";
  const resistance = roundPrice(
    Math.max(price + span * 0.16, recentHigh + span * 0.05),
    2
  );
  const support = roundPrice(
    Math.min(price - span * 0.18, recentLow - span * 0.1, Math.min(trendP1, trendP2) - span * 0.12),
    2
  );
  const webhookId = generateId("wh");
  const secret = generateWebhookSecret();
  const sandboxUrl = `https://sandbox.local/receive/${webhookId}`;
  const signedGet = buildSignedWebhookUrl(sandboxUrl, secret);
  const dResId = generateId("drw");
  const dTrendId = generateId("drw");
  const dSupId = generateId("drw");
  const aResId = generateId("alt");
  const aTrendId = generateId("alt");
  const aOrphanId = generateId("alt");
  const triggerTime1 = barHist.closeTime;
  const triggerTime2 = barHist.closeTime + 18e3;
  const samplePayload = {
    alert_id: aTrendId,
    alert_name: "BTCUSDT 15m \u8D8B\u52BF\u7EBF\u6536\u7EBF\u786E\u8BA4",
    symbol: "BTCUSDT",
    interval: "15m",
    operator: "cross_down",
    trigger_price: roundPrice(barHist.close, 2),
    trigger_level: roundPrice(barHist.close * 1.0004, 2),
    drawing_type: "trendline",
    bar_close_confirmed: true,
    triggered_at: new Date(triggerTime1).toISOString(),
    bar_open_time: new Date(barHist.openTime).toISOString(),
    bar_close_time: new Date(barHist.closeTime).toISOString(),
    custom: { strategy: "trend_pullback", desk: "spot_core" }
  };
  const signedPost = buildSignedWebhookUrl(sandboxUrl, secret);
  runInTransaction((db) => {
    db.prepare(
      `INSERT INTO webhooks
       (id, user_id, name, url_enc, url_masked, secret_enc, is_sandbox, sandbox_fail_mode, verified, verified_at, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0, 1, ?, NULL, ?, ?)`
    ).run(
      webhookId,
      userId,
      "\u5185\u7F6E\u6D4B\u8BD5\u63A5\u6536\u7AEF",
      encryptSecret(sandboxUrl),
      "sandbox://\u5185\u7F6E\u6D4B\u8BD5\u63A5\u6536\u7AEF",
      encryptSecret(secret),
      now - 36e5,
      now - 36e5,
      now - 36e5
    );
    db.prepare(
      `INSERT INTO sandbox_deliveries
       (id, webhook_id, user_id, method, query_json, headers_json, body_json, signature_valid, response_status, response_body_json, received_at)
       VALUES (?, ?, ?, 'GET', ?, ?, NULL, 1, 200, ?, ?)`
    ).run(
      generateId("sbx"),
      webhookId,
      userId,
      JSON.stringify({
        timestamp: signedGet.timestamp,
        nonce: signedGet.nonce,
        signature: signedGet.signature
      }),
      JSON.stringify({ accept: "application/json" }),
      JSON.stringify({ code: 0, message: "ok" }),
      now - 36e5
    );
    db.prepare(
      `INSERT INTO sandbox_deliveries
       (id, webhook_id, user_id, method, query_json, headers_json, body_json, signature_valid, response_status, response_body_json, received_at)
       VALUES (?, ?, ?, 'POST', ?, ?, ?, 1, 200, ?, ?)`
    ).run(
      generateId("sbx"),
      webhookId,
      userId,
      JSON.stringify({
        timestamp: signedPost.timestamp,
        nonce: signedPost.nonce,
        signature: signedPost.signature
      }),
      JSON.stringify({ "content-type": "application/json" }),
      JSON.stringify(samplePayload),
      JSON.stringify({ code: 0, message: "received" }),
      triggerTime1
    );
    db.prepare(
      `INSERT INTO drawings (id, user_id, symbol, interval, type, name, t1, p1, t2, p2, color, created_at, updated_at)
       VALUES (?, ?, 'BTCUSDT', '15m', 'horizontal', '\u4E0A\u65B9\u5173\u952E\u963B\u529B\u4F4D', ?, ?, ?, ?, '#38BDF8', ?, ?)`
    ).run(dResId, userId, barStart.openTime, resistance, latest.openTime + 6 * 15 * 6e4, resistance, now - 3e6, now - 3e6);
    db.prepare(
      `INSERT INTO drawings (id, user_id, symbol, interval, type, name, t1, p1, t2, p2, color, created_at, updated_at)
       VALUES (?, ?, 'BTCUSDT', '15m', 'trendline', ?, ?, ?, ?, ?, '#3B82F6', ?, ?)`
    ).run(dTrendId, userId, trendName, barA.openTime, trendP1, barB.openTime, trendP2, now - 24e5, now - 24e5);
    db.prepare(
      `INSERT INTO drawings (id, user_id, symbol, interval, type, name, t1, p1, t2, p2, color, created_at, updated_at)
       VALUES (?, ?, 'BTCUSDT', '15m', 'horizontal', '\u4E0B\u65B9\u9632\u5B88\u652F\u6491\u4F4D', ?, ?, ?, ?, '#0ECB81', ?, ?)`
    ).run(dSupId, userId, barStart.openTime, support, latest.openTime + 2 * 15 * 6e4, support, now - 18e5, now - 18e5);
    db.prepare(
      `INSERT INTO alerts (
        id, user_id, drawing_id, drawing_name_snapshot, drawing_type_snapshot, webhook_id,
        name, symbol, interval, operator, bar_close_confirm, status, disabled_reason,
        cooldown_sec, valid_from, valid_until, note, custom_json,
        last_eval_price, last_eval_time, last_triggered_at, last_sent_at,
        failure_count, last_failure_reason, created_at, updated_at
      ) VALUES (?, ?, ?, '\u4E0A\u65B9\u5173\u952E\u963B\u529B\u4F4D', 'horizontal', ?, 'BTCUSDT \u7A81\u7834\u963B\u529B\u4F4D', 'BTCUSDT', '15m', 'cross_up', 0, 'enabled', NULL, 60, NULL, ?, '\u5173\u6CE8\u653E\u91CF\u4E0A\u7834\u540E\u7684\u5EF6\u7EED\u673A\u4F1A', ?, ?, ?, NULL, NULL, 0, NULL, ?, ?)`
    ).run(
      aResId,
      userId,
      dResId,
      webhookId,
      now + 7 * 24 * 36e5,
      JSON.stringify({ strategy: "breakout", priority: "high" }),
      price,
      now,
      now - 28e5,
      now - 28e5
    );
    db.prepare(
      `INSERT INTO alerts (
        id, user_id, drawing_id, drawing_name_snapshot, drawing_type_snapshot, webhook_id,
        name, symbol, interval, operator, bar_close_confirm, status, disabled_reason,
        cooldown_sec, valid_from, valid_until, note, custom_json,
        last_eval_price, last_eval_time, last_triggered_at, last_sent_at,
        failure_count, last_failure_reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'trendline', ?, 'BTCUSDT 15m \u8D8B\u52BF\u7EBF\u6536\u7EBF\u786E\u8BA4', 'BTCUSDT', '15m', 'cross_down', 1, 'enabled', NULL, 60, NULL, NULL, '\u8DCC\u7834\u52A8\u6001\u659C\u7EBF\u4E14\u6536\u7EBF\u5728\u4E0B\u65B9\u65F6\u9884\u8B66', ?, ?, ?, ?, ?, 0, NULL, ?, ?)`
    ).run(
      aTrendId,
      userId,
      dTrendId,
      trendName,
      webhookId,
      JSON.stringify({ strategy: "trend_pullback", desk: "spot_core" }),
      price,
      now,
      triggerTime2,
      triggerTime1,
      now - 22e5,
      now - 22e5
    );
    db.prepare(
      `INSERT INTO alerts (
        id, user_id, drawing_id, drawing_name_snapshot, drawing_type_snapshot, webhook_id,
        name, symbol, interval, operator, bar_close_confirm, status, disabled_reason,
        cooldown_sec, valid_from, valid_until, note, custom_json,
        last_eval_price, last_eval_time, last_triggered_at, last_sent_at,
        failure_count, last_failure_reason, created_at, updated_at
      ) VALUES (?, ?, NULL, '\u65E7\u7248\u533A\u95F4\u4E2D\u8F68', 'horizontal', ?, 'BTCUSDT \u4E2D\u8F68\u56DE\u6D4B\uFF08\u5F85\u91CD\u7ED1\uFF09', 'BTCUSDT', '1h', 'touch', 0, 'disabled', ?, 120, NULL, NULL, '\u539F\u753B\u7EBF\u5DF2\u79FB\u9664\uFF0C\u53EF\u91CD\u65B0\u7ED1\u5B9A\u5230\u65B0\u753B\u7EBF\u6062\u590D\u542F\u7528', ?, NULL, NULL, NULL, NULL, 0, NULL, ?, ?)`
    ).run(
      aOrphanId,
      userId,
      webhookId,
      DISABLED_REASON_DRAWING_DELETED,
      JSON.stringify({}),
      now - 5e6,
      now - 1e6
    );
    db.prepare(
      `INSERT INTO trigger_history (
        id, alert_id, user_id, alert_name_snapshot, symbol, interval,
        triggered_at, bar_open_time, bar_close_time, trigger_price, trigger_level,
        operator, bar_close_confirmed, suppressed, suppress_reason,
        delivery_status, http_status, retry_count, error_message, payload_json
      ) VALUES (?, ?, ?, 'BTCUSDT 15m \u8D8B\u52BF\u7EBF\u6536\u7EBF\u786E\u8BA4', 'BTCUSDT', '15m', ?, ?, ?, ?, ?, 'cross_down', 1, 0, NULL, 'success', 200, 0, NULL, ?)`
    ).run(
      generateId("trg"),
      aTrendId,
      userId,
      triggerTime1,
      barHist.openTime,
      barHist.closeTime,
      roundPrice(barHist.close, 2),
      roundPrice(barHist.close * 1.0004, 2),
      JSON.stringify(samplePayload)
    );
    db.prepare(
      `INSERT INTO trigger_history (
        id, alert_id, user_id, alert_name_snapshot, symbol, interval,
        triggered_at, bar_open_time, bar_close_time, trigger_price, trigger_level,
        operator, bar_close_confirmed, suppressed, suppress_reason,
        delivery_status, http_status, retry_count, error_message, payload_json
      ) VALUES (?, ?, ?, 'BTCUSDT \u7A81\u7834\u963B\u529B\u4F4D', 'BTCUSDT', '15m', ?, ?, ?, ?, ?, 'cross_up', 0, 1, '\u51B7\u5374\u7A97\u53E3\u5185\u6291\u5236\u91CD\u590D\u63A8\u9001\uFF08\u5269\u4F59 42 \u79D2\uFF09', 'suppressed', NULL, 0, NULL, ?)`
    ).run(
      generateId("trg"),
      aResId,
      userId,
      triggerTime2,
      barHist.openTime,
      barHist.closeTime,
      roundPrice(barHist.high, 2),
      roundPrice(barHist.high * 0.9999, 2),
      JSON.stringify({
        ...samplePayload,
        alert_id: aResId,
        alert_name: "BTCUSDT \u7A81\u7834\u963B\u529B\u4F4D",
        operator: "cross_up",
        bar_close_confirmed: false,
        triggered_at: new Date(triggerTime2).toISOString()
      })
    );
  });
}
export {
  seedDemoWorkspace
};
