import WebSocket from "ws";
import {
  BINANCE_LIMITS,
  DEFAULT_SYMBOLS,
  SUPPORTED_INTERVALS
} from "../shared/constants.js";
import { countMissedBars } from "../shared/alertMath.js";
const REST_BASES = [
  "https://api.binance.com",
  "https://data-api.binance.vision"
];
const WS_ENDPOINTS = [
  "wss://stream.binance.com:9443/stream",
  "wss://stream.binance.com:443/stream",
  "wss://data-stream.binance.vision/stream"
];
function makeStreamKey(symbol, interval) {
  return `${symbol.toLowerCase()}@kline_${interval}`;
}
function parseStreamKey(key) {
  const idx = key.indexOf("@kline_");
  if (idx <= 0) return null;
  const symbol = key.slice(0, idx).toUpperCase();
  const interval = key.slice(idx + "@kline_".length);
  if (!SUPPORTED_INTERVALS.includes(interval)) return null;
  return { symbol, interval };
}
class BinanceShard {
  id;
  ws = null;
  endpointIdx = 0;
  desired = /* @__PURE__ */ new Set();
  subscribed = /* @__PURE__ */ new Set();
  pendingSub = /* @__PURE__ */ new Set();
  pendingUnsub = /* @__PURE__ */ new Set();
  state = "disconnected";
  reconnectAttempt = 0;
  reconnectTimer = null;
  rotateTimer = null;
  flushTimer = null;
  sentTimestamps = [];
  msgId = 1;
  closed = false;
  everConnected = false;
  onKline;
  onStateChange;
  onReconnected;
  canAttemptConnect;
  recordConnectAttempt;
  constructor(id, callbacks) {
    this.id = id;
    this.onKline = callbacks.onKline;
    this.onStateChange = callbacks.onStateChange;
    this.onReconnected = callbacks.onReconnected;
    this.canAttemptConnect = callbacks.canAttemptConnect;
    this.recordConnectAttempt = callbacks.recordConnectAttempt;
  }
  get size() {
    return this.desired.size;
  }
  get connectionState() {
    return this.state;
  }
  get reconnectAttempts() {
    return this.reconnectAttempt;
  }
  has(stream) {
    return this.desired.has(stream);
  }
  setStreams(next) {
    for (const s of next) {
      if (!this.desired.has(s)) {
        this.desired.add(s);
        this.pendingUnsub.delete(s);
        if (!this.subscribed.has(s)) {
          this.pendingSub.add(s);
        }
      }
    }
    for (const s of Array.from(this.desired)) {
      if (!next.has(s)) {
        this.desired.delete(s);
        this.pendingSub.delete(s);
        if (this.subscribed.has(s)) {
          this.pendingUnsub.add(s);
        }
      }
    }
    if (this.desired.size === 0) {
      this.disconnect();
      return;
    }
    if (!this.ws && !this.reconnectTimer && !this.closed) {
      this.connect();
    } else if (this.state === "connected") {
      this.scheduleFlush();
    }
  }
  setState(next) {
    if (this.state !== next) {
      this.state = next;
      this.onStateChange();
    }
  }
  connect() {
    if (this.closed || this.desired.size === 0) return;
    if (!this.canAttemptConnect()) {
      this.setState("reconnecting");
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, 5e3);
      return;
    }
    this.recordConnectAttempt();
    this.setState(this.everConnected ? "reconnecting" : "connecting");
    const base = WS_ENDPOINTS[this.endpointIdx % WS_ENDPOINTS.length];
    const ws = new WebSocket(base);
    this.ws = ws;
    ws.on("open", () => {
      if (this.ws !== ws) return;
      const wasReconnect = this.everConnected;
      this.everConnected = true;
      this.reconnectAttempt = 0;
      this.subscribed.clear();
      this.pendingSub = new Set(this.desired);
      this.pendingUnsub.clear();
      this.setState("connected");
      this.scheduleFlush(0);
      if (this.rotateTimer) clearTimeout(this.rotateTimer);
      this.rotateTimer = setTimeout(() => {
        if (this.ws === ws) {
          this.endpointIdx = (this.endpointIdx + 1) % WS_ENDPOINTS.length;
          ws.close(1e3, "24h proactive rotation");
        }
      }, BINANCE_LIMITS.PROACTIVE_ROTATE_MS);
      if (wasReconnect && this.desired.size > 0) {
        this.onReconnected(Array.from(this.desired));
      }
    });
    ws.on("ping", (payload) => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.pong(payload);
        } catch {
        }
      }
    });
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString("utf8"));
      } catch {
        return;
      }
      const data = msg?.data;
      if (!data || data.e !== "kline" || !data.k) return;
      const k = data.k;
      const interval = k.i;
      if (!SUPPORTED_INTERVALS.includes(interval)) return;
      this.onKline({
        symbol: k.s.toUpperCase(),
        interval,
        kline: {
          openTime: k.t,
          closeTime: k.T,
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
          isClosed: Boolean(k.x),
          eventTime: data.E ?? Date.now()
        },
        isBackfill: false
      });
    });
    ws.on("error", () => {
      this.endpointIdx = (this.endpointIdx + 1) % WS_ENDPOINTS.length;
    });
    ws.on("close", () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      if (this.rotateTimer) {
        clearTimeout(this.rotateTimer);
        this.rotateTimer = null;
      }
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      this.subscribed.clear();
      if (this.closed || this.desired.size === 0) {
        this.setState("disconnected");
        return;
      }
      this.scheduleReconnect();
    });
  }
  scheduleReconnect() {
    if (this.reconnectTimer || this.closed) return;
    this.setState("reconnecting");
    const backoffs = BINANCE_LIMITS.RECONNECT_BACKOFF_MS;
    const baseDelay = backoffs[Math.min(this.reconnectAttempt, backoffs.length - 1)];
    const jitter = Math.floor(Math.random() * 400);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, baseDelay + jitter);
  }
  canSendInbound() {
    const now = Date.now();
    this.sentTimestamps = this.sentTimestamps.filter((t) => now - t < 1050);
    return this.sentTimestamps.length < Math.max(1, BINANCE_LIMITS.MAX_INBOUND_MSG_PER_SEC - 1);
  }
  scheduleFlush(delayMs = 250) {
    if (this.flushTimer || this.closed) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushSubscriptions();
    }, delayMs);
  }
  flushSubscriptions() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.pendingSub.size === 0 && this.pendingUnsub.size === 0) return;
    if (!this.canSendInbound()) {
      this.scheduleFlush(300);
      return;
    }
    if (this.pendingUnsub.size > 0) {
      const batch = Array.from(this.pendingUnsub).slice(0, 100);
      for (const s of batch) {
        this.pendingUnsub.delete(s);
        this.subscribed.delete(s);
      }
      this.ws.send(JSON.stringify({ method: "UNSUBSCRIBE", params: batch, id: this.msgId++ }));
      this.sentTimestamps.push(Date.now());
    } else if (this.pendingSub.size > 0) {
      const batch = Array.from(this.pendingSub).slice(0, 100);
      for (const s of batch) {
        this.pendingSub.delete(s);
        this.subscribed.add(s);
      }
      this.ws.send(JSON.stringify({ method: "SUBSCRIBE", params: batch, id: this.msgId++ }));
      this.sentTimestamps.push(Date.now());
    }
    if (this.pendingSub.size > 0 || this.pendingUnsub.size > 0) {
      this.scheduleFlush(280);
    }
  }
  disconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.rotateTimer) {
      clearTimeout(this.rotateTimer);
      this.rotateTimer = null;
    }
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        ws.close(1e3, "idle");
      } catch {
      }
    }
    this.subscribed.clear();
    this.pendingSub.clear();
    this.pendingUnsub.clear();
    this.setState("disconnected");
  }
  destroy() {
    this.closed = true;
    this.desired.clear();
    this.disconnect();
  }
}
class BinanceMarketService {
  shards = [];
  nextShardId = 1;
  connectAttempts = [];
  latestKlines = /* @__PURE__ */ new Map();
  lastSeenOpenTime = /* @__PURE__ */ new Map();
  klineListeners = /* @__PURE__ */ new Set();
  statusListeners = /* @__PURE__ */ new Set();
  lastEventAt = null;
  cachedSymbols = DEFAULT_SYMBOLS;
  symbolsFetchedAt = 0;
  // Two independent stream demand sources: enabled alerts + online chart viewers
  alertStreams = /* @__PURE__ */ new Set();
  viewerStreams = /* @__PURE__ */ new Set();
  activeStreams = /* @__PURE__ */ new Set();
  onKline(listener) {
    this.klineListeners.add(listener);
    return () => this.klineListeners.delete(listener);
  }
  onStatus(listener) {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }
  getLatestKline(symbol, interval) {
    return this.latestKlines.get(makeStreamKey(symbol, interval)) ?? null;
  }
  getStatus() {
    let state = "disconnected";
    let reconnectAttempts = 0;
    if (this.activeStreams.size > 0) {
      const states = this.shards.map((s) => s.connectionState);
      if (states.some((s) => s === "connected")) {
        state = "connected";
      } else if (states.some((s) => s === "reconnecting")) {
        state = "reconnecting";
      } else if (states.some((s) => s === "connecting")) {
        state = "connecting";
      }
      for (const s of this.shards) reconnectAttempts += s.reconnectAttempts;
    }
    return {
      state,
      shardCount: this.shards.filter((s) => s.size > 0).length,
      subscribedStreams: this.activeStreams.size,
      lastEventAt: this.lastEventAt,
      reconnectAttempts
    };
  }
  setAlertStreams(streams) {
    this.alertStreams = new Set(streams);
    this.rebalance();
  }
  setViewerStreams(streams) {
    this.viewerStreams = new Set(streams);
    this.rebalance();
  }
  rebalance() {
    const union = /* @__PURE__ */ new Set();
    for (const s of this.alertStreams) union.add(s);
    for (const s of this.viewerStreams) union.add(s);
    this.activeStreams = union;
    const maxPerShard = BINANCE_LIMITS.MAX_STREAMS_PER_CONNECTION;
    const neededShards = Math.ceil(union.size / maxPerShard);
    while (this.shards.length < neededShards) {
      const shard = new BinanceShard(this.nextShardId++, {
        onKline: (ev) => this.handleKline(ev),
        onStateChange: () => this.emitStatus(),
        onReconnected: (streams) => {
          void this.backfillMissedCloses(streams);
        },
        canAttemptConnect: () => this.canAttemptConnect(),
        recordConnectAttempt: () => this.recordConnectAttempt()
      });
      this.shards.push(shard);
    }
    const assignments = this.shards.map(() => /* @__PURE__ */ new Set());
    const unassigned = [];
    for (const stream of union) {
      const existingIdx = this.shards.findIndex((s) => s.has(stream));
      if (existingIdx !== -1 && assignments[existingIdx].size < maxPerShard) {
        assignments[existingIdx].add(stream);
      } else {
        unassigned.push(stream);
      }
    }
    for (const stream of unassigned) {
      let targetIdx = 0;
      let minSize = Infinity;
      for (let i = 0; i < assignments.length; i++) {
        if (assignments[i].size < minSize) {
          minSize = assignments[i].size;
          targetIdx = i;
        }
      }
      if (minSize >= maxPerShard) {
        const shard = new BinanceShard(this.nextShardId++, {
          onKline: (ev) => this.handleKline(ev),
          onStateChange: () => this.emitStatus(),
          onReconnected: (streams) => {
            void this.backfillMissedCloses(streams);
          },
          canAttemptConnect: () => this.canAttemptConnect(),
          recordConnectAttempt: () => this.recordConnectAttempt()
        });
        this.shards.push(shard);
        assignments.push(/* @__PURE__ */ new Set([stream]));
      } else {
        assignments[targetIdx].add(stream);
      }
    }
    for (let i = 0; i < this.shards.length; i++) {
      this.shards[i].setStreams(assignments[i]);
    }
    while (this.shards.length > 0 && this.shards[this.shards.length - 1].size === 0) {
      const removed = this.shards.pop();
      removed?.destroy();
    }
    this.emitStatus();
  }
  canAttemptConnect() {
    const now = Date.now();
    this.connectAttempts = this.connectAttempts.filter((t) => now - t < 5 * 6e4);
    return this.connectAttempts.length < BINANCE_LIMITS.MAX_CONNECT_ATTEMPTS_PER_5MIN;
  }
  recordConnectAttempt() {
    this.connectAttempts.push(Date.now());
  }
  handleKline(ev) {
    const key = makeStreamKey(ev.symbol, ev.interval);
    if (!ev.isBackfill) {
      this.latestKlines.set(key, ev.kline);
      this.lastSeenOpenTime.set(key, ev.kline.openTime);
      this.lastEventAt = Date.now();
    }
    for (const listener of this.klineListeners) {
      try {
        listener(ev);
      } catch (err) {
        console.error("[market] kline listener error:", err);
      }
    }
  }
  emitStatus() {
    const status = this.getStatus();
    for (const listener of this.statusListeners) {
      try {
        listener(status);
      } catch {
      }
    }
  }
  /**
   * PRD §4.1: Backfill missed closed klines after WebSocket reconnection so
   * bar-close confirmed alerts are never silently dropped during disconnect.
   */
  async backfillMissedCloses(streams) {
    const now = Date.now();
    for (const key of streams) {
      if (!this.alertStreams.has(key)) continue;
      const lastOpen = this.lastSeenOpenTime.get(key) ?? null;
      const parsed = parseStreamKey(key);
      if (!parsed || lastOpen === null) continue;
      const missed = countMissedBars(lastOpen, parsed.interval, now, 100);
      if (missed <= 1) continue;
      try {
        const bars = await this.getHistoricalKlines({
          symbol: parsed.symbol,
          interval: parsed.interval,
          limit: missed,
          startTime: lastOpen
        });
        for (const bar of bars) {
          if (bar.closeTime <= now) {
            this.handleKline({
              symbol: parsed.symbol,
              interval: parsed.interval,
              kline: { ...bar, isClosed: true },
              isBackfill: true
            });
          }
        }
      } catch {
      }
    }
  }
  async getHistoricalKlines(params) {
    const symbol = params.symbol.toUpperCase();
    const limit = Math.max(1, Math.min(1e3, params.limit ?? 300));
    const qs = new URLSearchParams({
      symbol,
      interval: params.interval,
      limit: String(limit)
    });
    if (params.startTime !== void 0) qs.set("startTime", String(Math.floor(params.startTime)));
    if (params.endTime !== void 0) qs.set("endTime", String(Math.floor(params.endTime)));
    let lastErr = null;
    for (const base of REST_BASES) {
      try {
        const res = await fetch(`${base}/api/v3/klines?${qs.toString()}`, {
          signal: AbortSignal.timeout(8e3)
        });
        if (!res.ok) {
          lastErr = new Error(`Binance HTTP ${res.status}`);
          continue;
        }
        const raw = await res.json();
        const now = Date.now();
        const klines = raw.map((row) => ({
          openTime: Number(row[0]),
          open: Number(row[1]),
          high: Number(row[2]),
          low: Number(row[3]),
          close: Number(row[4]),
          volume: Number(row[5]),
          closeTime: Number(row[6]),
          isClosed: Number(row[6]) < now
        }));
        if (klines.length > 0 && params.endTime === void 0) {
          const last = klines[klines.length - 1];
          const key = makeStreamKey(symbol, params.interval);
          if (!this.latestKlines.has(key) || this.latestKlines.get(key).openTime <= last.openTime) {
            this.latestKlines.set(key, last);
          }
          if (!this.lastSeenOpenTime.has(key)) {
            this.lastSeenOpenTime.set(key, last.openTime);
          }
        }
        return klines;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("\u65E0\u6CD5\u83B7\u53D6\u5E01\u5B89\u5386\u53F2 K \u7EBF");
  }
  async searchSymbols(query) {
    const now = Date.now();
    if (now - this.symbolsFetchedAt > 10 * 6e4) {
      this.symbolsFetchedAt = now;
      void this.refreshSymbolsCache();
    }
    const q = query.trim().toUpperCase();
    if (!q) {
      return DEFAULT_SYMBOLS;
    }
    const matches = this.cachedSymbols.filter(
      (s) => s.symbol.includes(q) || s.baseAsset.includes(q)
    );
    return matches.slice(0, 40);
  }
  async refreshSymbolsCache() {
    for (const base of REST_BASES) {
      try {
        const res = await fetch(`${base}/api/v3/exchangeInfo?permissions=SPOT`, {
          signal: AbortSignal.timeout(8e3)
        });
        if (!res.ok) continue;
        const data = await res.json();
        if (!Array.isArray(data.symbols)) continue;
        const usdt = data.symbols.filter((s) => s.status === "TRADING" && s.quoteAsset === "USDT").map((s) => ({
          symbol: s.symbol,
          baseAsset: s.baseAsset,
          quoteAsset: s.quoteAsset,
          pricePrecision: s.quotePrecision
        }));
        if (usdt.length > 0) {
          const defaultSet = new Set(DEFAULT_SYMBOLS.map((s) => s.symbol));
          this.cachedSymbols = [
            ...DEFAULT_SYMBOLS,
            ...usdt.filter((s) => !defaultSet.has(s.symbol)).sort((a, b) => a.symbol.localeCompare(b.symbol))
          ];
          return;
        }
      } catch {
      }
    }
  }
  destroy() {
    for (const shard of this.shards) {
      shard.destroy();
    }
    this.shards = [];
  }
}
const marketService = new BinanceMarketService();
export {
  BinanceMarketService,
  makeStreamKey,
  marketService,
  parseStreamKey
};
