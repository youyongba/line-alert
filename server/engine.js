import { hasWebhookAccess } from "./billing.js";
import { getDb } from "./db.js";
import { makeStreamKey, marketService } from "./market.js";
import { generateId } from "./security.js";
import { webhookService } from "./webhook.js";
import {
  checkCooldown,
  checkValidityWindow,
  evaluateAlertStep,
  roundPrice
} from "../shared/alertMath.js";
import {
  computeLatestIndicatorSnapshot,
  evaluateIndicatorStep
} from "../shared/indicatorMath.js";
import { SUPPRESS_REASON_ACCESS_EXPIRED } from "../shared/constants.js";
const INDICATOR_CACHE_MAX_BARS = 400;
const INDICATOR_WARM_RETRY_MS = 30 * 1e3;
class AlertEngine {
  hotState = /* @__PURE__ */ new Map();
  indicatorSeries = /* @__PURE__ */ new Map();
  queue = [];
  draining = false;
  flushTimer = null;
  unsubKline = null;
  unsubDelivery = null;
  onTriggerListeners = /* @__PURE__ */ new Set();
  onHistoryUpdateListeners = /* @__PURE__ */ new Set();
  onAlertExpiredListeners = /* @__PURE__ */ new Set();
  onTrigger(cb) {
    this.onTriggerListeners.add(cb);
    return () => this.onTriggerListeners.delete(cb);
  }
  onHistoryUpdate(cb) {
    this.onHistoryUpdateListeners.add(cb);
    return () => this.onHistoryUpdateListeners.delete(cb);
  }
  onAlertExpired(cb) {
    this.onAlertExpiredListeners.add(cb);
    return () => this.onAlertExpiredListeners.delete(cb);
  }
  start() {
    this.unsubKline = marketService.onKline((ev) => {
      this.queue.push(ev);
      if (!this.draining) {
        this.draining = true;
        setImmediate(() => this.drainQueue());
      }
    });
    this.unsubDelivery = webhookService.onDeliveryUpdate((update) => {
      const record = this.fetchTriggerRecord(update.recordId);
      if (!record) return;
      for (const cb of this.onHistoryUpdateListeners) {
        try {
          cb(update.userId, record);
        } catch {
        }
      }
    });
    this.flushTimer = setInterval(() => this.flushHotState(), 5e3);
    this.syncSubscriptions();
  }
  stop() {
    if (this.unsubKline) {
      this.unsubKline();
      this.unsubKline = null;
    }
    if (this.unsubDelivery) {
      this.unsubDelivery();
      this.unsubDelivery = null;
    }
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    this.flushHotState();
  }
  /**
   * Resets evaluation baseline for an alert (called on create, edit, re-enable, rebind)
   * so we never compare pre-edit state against post-edit conditions (PRD §3.6).
   */
  resetAlertBaseline(alertId, initialBaseline) {
    this.hotState.set(alertId, {
      prev: initialBaseline ?? null,
      prevSnapshot: null,
      lastBarOpenTime: null,
      lastBarClosePrice: null,
      lastBarCloseTime: null,
      lastClosedBarOpenTime: null,
      dirty: true
    });
  }
  dropAlert(alertId) {
    this.hotState.delete(alertId);
    webhookService.cancelForAlert(alertId);
  }
  syncSubscriptions() {
    const db = getDb();
    const rows = db.prepare(
      `SELECT DISTINCT symbol, interval, source_type FROM alerts
         WHERE status = 'enabled' AND (source_type IN ('macd', 'rsi') OR drawing_id IS NOT NULL)`
    ).all();
    const streams = Array.from(new Set(rows.map((r) => makeStreamKey(r.symbol, r.interval))));
    marketService.setAlertStreams(streams);
    for (const r of rows) {
      if (r.source_type === "macd" || r.source_type === "rsi") {
        void this.warmIndicatorSeries(r.symbol, r.interval);
      }
    }
  }
  async warmIndicatorSeries(symbol, interval) {
    const key = makeStreamKey(symbol, interval);
    let entry = this.indicatorSeries.get(key);
    const now = Date.now();
    if (!entry) {
      entry = { closedBars: [], warming: false, lastFetchedAt: 0 };
      this.indicatorSeries.set(key, entry);
    }
    if (entry.warming) return;
    if (entry.closedBars.length >= 60 && now - entry.lastFetchedAt < 5 * 60 * 1e3) return;
    if (entry.lastFetchedAt > 0 && now - entry.lastFetchedAt < INDICATOR_WARM_RETRY_MS) return;
    entry.warming = true;
    entry.lastFetchedAt = now;
    try {
      const bars = await marketService.getHistoricalKlines({
        symbol,
        interval,
        limit: 300
      });
      const closed = bars.filter((b) => b.isClosed);
      const merged = new Map();
      for (const b of entry.closedBars) merged.set(b.openTime, b);
      for (const b of closed) merged.set(b.openTime, b);
      const sorted = Array.from(merged.values()).sort((a, b) => a.openTime - b.openTime);
      entry.closedBars = sorted.slice(-INDICATOR_CACHE_MAX_BARS);
    } catch {
    } finally {
      entry.warming = false;
    }
  }
  updateIndicatorSeries(symbol, interval, bar) {
    const key = makeStreamKey(symbol, interval);
    let entry = this.indicatorSeries.get(key);
    if (!entry) {
      entry = { closedBars: [], warming: false, lastFetchedAt: 0 };
      this.indicatorSeries.set(key, entry);
    }
    if (entry.closedBars.length < 35) {
      void this.warmIndicatorSeries(symbol, interval);
    }
    if (bar.isClosed) {
      const last = entry.closedBars[entry.closedBars.length - 1];
      if (!last || bar.openTime > last.openTime) {
        entry.closedBars.push({ ...bar, isClosed: true });
      } else if (bar.openTime === last.openTime) {
        entry.closedBars[entry.closedBars.length - 1] = { ...bar, isClosed: true };
      } else {
        const idx = entry.closedBars.findIndex((b) => b.openTime === bar.openTime);
        if (idx >= 0) {
          entry.closedBars[idx] = { ...bar, isClosed: true };
        } else {
          entry.closedBars.push({ ...bar, isClosed: true });
          entry.closedBars.sort((a, b) => a.openTime - b.openTime);
        }
      }
      if (entry.closedBars.length > INDICATOR_CACHE_MAX_BARS) {
        entry.closedBars = entry.closedBars.slice(-INDICATOR_CACHE_MAX_BARS);
      }
    }
    const baseClosed = entry.closedBars;
    const series = [];
    for (let i = 0; i < baseClosed.length; i++) {
      if (baseClosed[i].openTime < bar.openTime) {
        series.push(baseClosed[i]);
      }
    }
    series.push(bar);
    return series;
  }
  drainQueue() {
    try {
      while (this.queue.length > 0) {
        const ev = this.queue.shift();
        this.processKline(ev);
      }
    } catch (err) {
      console.error("[engine] drain error:", err);
    } finally {
      this.draining = false;
    }
  }
  getOrLoadState(row) {
    const existing = this.hotState.get(row.id);
    if (existing) return existing;
    const loaded = {
      prev: row.last_eval_price !== null && row.last_eval_time !== null ? { price: row.last_eval_price, time: row.last_eval_time } : null,
      prevSnapshot: null,
      lastBarOpenTime: row.last_bar_open_time,
      lastBarClosePrice: row.last_bar_close_price,
      lastBarCloseTime: row.last_bar_close_time,
      lastClosedBarOpenTime: row.last_closed_bar_open_time,
      dirty: false
    };
    this.hotState.set(row.id, loaded);
    return loaded;
  }
  processKline(ev) {
    const db = getDb();
    const rows = db.prepare(
      `SELECT a.id, a.user_id, a.source_type, a.drawing_id, a.indicator_params_json,
                a.webhook_id, a.name, a.symbol, a.interval,
                a.operator, a.bar_close_confirm, a.cooldown_sec, a.valid_from, a.valid_until,
                a.custom_json, a.last_eval_price, a.last_eval_time,
                a.last_bar_open_time, a.last_bar_close_price, a.last_bar_close_time,
                a.last_closed_bar_open_time, a.last_sent_at,
                d.type AS drawing_type, d.t1, d.p1, d.t2, d.p2
         FROM alerts a
         LEFT JOIN drawings d ON d.id = a.drawing_id
         WHERE a.symbol = ? AND a.interval = ? AND a.status = 'enabled'
           AND (a.source_type IN ('macd', 'rsi') OR d.id IS NOT NULL)`
    ).all(ev.symbol, ev.interval);
    if (rows.length === 0) return;
    const hasIndicatorAlert = rows.some((r) => r.source_type === "macd" || r.source_type === "rsi");
    const indicatorBars = hasIndicatorAlert ? this.updateIndicatorSeries(ev.symbol, ev.interval, ev.kline) : null;
    const now = Date.now();
    const evalTime = ev.kline.eventTime ?? now;
    let expiredAny = false;
    for (const row of rows) {
      const validity = checkValidityWindow(row.valid_from, row.valid_until, now);
      if (validity === "expired") {
        db.prepare(
          `UPDATE alerts SET status = 'expired', disabled_reason = '\u5DF2\u8D85\u8FC7\u6709\u6548\u671F', updated_at = ? WHERE id = ?`
        ).run(now, row.id);
        this.hotState.delete(row.id);
        expiredAny = true;
        for (const cb of this.onAlertExpiredListeners) {
          try {
            cb(row.user_id, row.id);
          } catch {
          }
        }
        continue;
      }
      if (validity === "not_started") {
        continue;
      }
      const sourceType = row.source_type || "drawing";
      const state = this.getOrLoadState(row);
      let triggers = [];
      if (sourceType === "macd" || sourceType === "rsi") {
        let indParams = {};
        try {
          indParams = row.indicator_params_json ? JSON.parse(row.indicator_params_json) : {};
        } catch {
          indParams = {};
        }
        if (indicatorBars && indicatorBars.length >= 2) {
          if (!state.prevSnapshot && state.lastBarOpenTime === null) {
            state.prevSnapshot = computeLatestIndicatorSnapshot(
              sourceType,
              indicatorBars.slice(0, -1),
              indParams
            );
          }
          const indResult = evaluateIndicatorStep({
            sourceType,
            operator: row.operator,
            indicatorParams: indParams,
            barCloseConfirm: row.bar_close_confirm === 1,
            prevSnapshot: state.prevSnapshot,
            lastClosedBarOpenTime: state.lastClosedBarOpenTime,
            series: indicatorBars,
            bar: ev.kline,
            isBackfill: ev.isBackfill
          });
          triggers = indResult.triggers;
          state.prevSnapshot = indResult.nextPrevSnapshot;
          state.lastBarOpenTime = ev.kline.openTime;
          state.lastBarClosePrice = ev.kline.close;
          state.lastBarCloseTime = ev.kline.closeTime;
          state.lastClosedBarOpenTime = indResult.nextLastClosedBarOpenTime;
          state.dirty = true;
        }
      } else {
        const result = evaluateAlertStep({
          drawing: {
            type: row.drawing_type,
            t1: row.t1,
            p1: row.p1,
            t2: row.t2,
            p2: row.p2
          },
          operator: row.operator,
          barCloseConfirm: row.bar_close_confirm === 1,
          prev: state.prev,
          lastBarOpenTime: state.lastBarOpenTime,
          lastBarClosePrice: state.lastBarClosePrice,
          lastBarCloseTime: state.lastBarCloseTime,
          lastClosedBarOpenTime: state.lastClosedBarOpenTime,
          bar: ev.kline,
          evalTime,
          isBackfill: ev.isBackfill
        });
        triggers = result.triggers;
        state.prev = result.nextPrev;
        state.lastBarOpenTime = result.nextLastBarOpenTime;
        state.lastBarClosePrice = result.nextLastBarClosePrice;
        state.lastBarCloseTime = result.nextLastBarCloseTime;
        state.lastClosedBarOpenTime = result.nextLastClosedBarOpenTime;
        state.dirty = true;
      }
      if (triggers.length > 0) {
        let lastSentAt = row.last_sent_at;
        for (const trig of triggers) {
          const triggeredAt = Date.now();
          const accessActive = hasWebhookAccess(row.user_id, triggeredAt);
          const cooldown = accessActive
            ? checkCooldown(lastSentAt, row.cooldown_sec, triggeredAt)
            : { suppressed: true, reason: SUPPRESS_REASON_ACCESS_EXPIRED };
          const triggerPrice = roundPrice(trig.triggerPrice, 8);
          const triggerLevel = roundPrice(trig.triggerLevel, 8);
          let custom = {};
          try {
            const parsed = JSON.parse(row.custom_json);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              custom = parsed;
            }
          } catch {
            custom = {};
          }
          const payload = {
            alert_id: row.id,
            alert_name: row.name,
            source_type: sourceType,
            symbol: row.symbol,
            interval: row.interval,
            operator: row.operator,
            trigger_price: triggerPrice,
            trigger_level: triggerLevel,
            drawing_type: sourceType === "drawing" ? row.drawing_type : null,
            indicator: trig.indicatorPayload ?? null,
            bar_close_confirmed: trig.barCloseConfirmed,
            triggered_at: new Date(triggeredAt).toISOString(),
            bar_open_time: new Date(trig.barOpenTime).toISOString(),
            bar_close_time: new Date(trig.barCloseTime).toISOString(),
            custom
          };
          const recordId = generateId("trg");
          const deliveryStatus = cooldown.suppressed ? "suppressed" : "pending";
          if (!cooldown.suppressed) {
            lastSentAt = triggeredAt;
          }
          db.prepare(
            `INSERT INTO trigger_history (
              id, alert_id, user_id, source_type, alert_name_snapshot, symbol, interval,
              triggered_at, bar_open_time, bar_close_time, trigger_price, trigger_level,
              operator, bar_close_confirmed, suppressed, suppress_reason,
              delivery_status, http_status, retry_count, error_message, payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, ?)`
          ).run(
            recordId,
            row.id,
            row.user_id,
            sourceType,
            row.name,
            row.symbol,
            row.interval,
            triggeredAt,
            trig.barOpenTime,
            trig.barCloseTime,
            triggerPrice,
            triggerLevel,
            row.operator,
            trig.barCloseConfirmed ? 1 : 0,
            cooldown.suppressed ? 1 : 0,
            cooldown.reason,
            deliveryStatus,
            JSON.stringify(payload)
          );
          if (cooldown.suppressed) {
            db.prepare("UPDATE alerts SET last_triggered_at = ? WHERE id = ?").run(
              triggeredAt,
              row.id
            );
          } else {
            db.prepare(
              "UPDATE alerts SET last_triggered_at = ?, last_sent_at = ? WHERE id = ?"
            ).run(triggeredAt, triggeredAt, row.id);
            webhookService.enqueueDelivery({
              recordId,
              alertId: row.id,
              userId: row.user_id,
              webhookId: row.webhook_id,
              payload
            });
          }
          const record = {
            id: recordId,
            alertId: row.id,
            sourceType,
            alertName: row.name,
            symbol: row.symbol,
            interval: row.interval,
            triggeredAt,
            barOpenTime: trig.barOpenTime,
            barCloseTime: trig.barCloseTime,
            triggerPrice,
            triggerLevel,
            operator: row.operator,
            barCloseConfirmed: trig.barCloseConfirmed,
            suppressed: cooldown.suppressed,
            suppressReason: cooldown.reason,
            deliveryStatus,
            httpStatus: null,
            retryCount: 0,
            errorMessage: null,
            payload
          };
          for (const cb of this.onTriggerListeners) {
            try {
              cb(row.user_id, record);
            } catch {
            }
          }
        }
      }
      if (ev.kline.isClosed || triggers.length > 0) {
        this.persistSingleHotState(row.id, state);
      }
    }
    if (expiredAny) {
      this.syncSubscriptions();
    }
  }
  persistSingleHotState(alertId, state) {
    const db = getDb();
    db.prepare(
      `UPDATE alerts
       SET last_eval_price = ?, last_eval_time = ?,
           last_bar_open_time = ?, last_bar_close_price = ?,
           last_bar_close_time = ?, last_closed_bar_open_time = ?
       WHERE id = ?`
    ).run(
      state.prev?.price ?? null,
      state.prev?.time ?? null,
      state.lastBarOpenTime,
      state.lastBarClosePrice,
      state.lastBarCloseTime,
      state.lastClosedBarOpenTime,
      alertId
    );
    state.dirty = false;
  }
  flushHotState() {
    for (const [alertId, state] of this.hotState.entries()) {
      if (state.dirty) {
        try {
          this.persistSingleHotState(alertId, state);
        } catch {
        }
      }
    }
  }
  fetchTriggerRecord(recordId) {
    const db = getDb();
    const r = db.prepare("SELECT * FROM trigger_history WHERE id = ? LIMIT 1").get(recordId);
    if (!r) return null;
    return {
      id: r.id,
      alertId: r.alert_id,
      sourceType: r.source_type || "drawing",
      alertName: r.alert_name_snapshot,
      symbol: r.symbol,
      interval: r.interval,
      triggeredAt: r.triggered_at,
      barOpenTime: r.bar_open_time,
      barCloseTime: r.bar_close_time,
      triggerPrice: r.trigger_price,
      triggerLevel: r.trigger_level,
      operator: r.operator,
      barCloseConfirmed: r.bar_close_confirmed === 1,
      suppressed: r.suppressed === 1,
      suppressReason: r.suppress_reason,
      deliveryStatus: r.delivery_status,
      httpStatus: r.http_status,
      retryCount: r.retry_count,
      errorMessage: r.error_message,
      payload: r.payload_json ? JSON.parse(r.payload_json) : null
    };
  }
}
const alertEngine = new AlertEngine();
export {
  AlertEngine,
  alertEngine
};
