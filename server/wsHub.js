import { WebSocket, WebSocketServer } from "ws";
import { authenticateBearerToken } from "./auth.js";
import { alertEngine } from "./engine.js";
import { makeStreamKey, marketService } from "./market.js";
import {
  SUPPORTED_INTERVALS
} from "../shared/constants.js";
class ClientWsHub {
  wss;
  clients = /* @__PURE__ */ new Map();
  unsubs = [];
  constructor(server) {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
    server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url || "/", "http://localhost");
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit("connection", ws, req);
      });
    });
    this.wss.on("connection", (ws) => this.handleConnection(ws));
    this.unsubs.push(
      marketService.onKline((ev) => {
        if (ev.isBackfill) return;
        const key = makeStreamKey(ev.symbol, ev.interval);
        const msg = {
          type: "kline",
          symbol: ev.symbol,
          interval: ev.interval,
          kline: ev.kline
        };
        const raw = JSON.stringify(msg);
        for (const client of this.clients.values()) {
          if (client.stream === key && client.ws.readyState === WebSocket.OPEN) {
            client.ws.send(raw);
          }
        }
      })
    );
    this.unsubs.push(
      marketService.onStatus((status) => {
        this.broadcastAll({ type: "market_status", status });
      })
    );
    this.unsubs.push(
      alertEngine.onTrigger((userId, record) => {
        this.sendToUser(userId, { type: "alert_triggered", record });
      })
    );
    this.unsubs.push(
      alertEngine.onHistoryUpdate((userId, record) => {
        this.sendToUser(userId, { type: "history_updated", record });
      })
    );
    this.unsubs.push(
      alertEngine.onAlertExpired((userId, alertId) => {
        this.sendToUser(userId, { type: "alert_expired", alertId });
      })
    );
  }
  handleConnection(ws) {
    const meta = { ws, userId: null, stream: null };
    this.clients.set(ws, meta);
    this.send(ws, { type: "market_status", status: marketService.getStatus() });
    ws.on("message", (data) => {
      let parsed;
      try {
        parsed = JSON.parse(data.toString("utf8"));
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== "object") return;
      switch (parsed.type) {
        case "ping":
          this.send(ws, { type: "pong", ts: Date.now() });
          break;
        case "auth": {
          if (!parsed.token) {
            meta.userId = null;
            return;
          }
          const auth = authenticateBearerToken(parsed.token);
          if (!auth) {
            meta.userId = null;
            this.send(ws, { type: "auth_error", message: "\u767B\u5F55\u6001\u65E0\u6548\u6216\u5DF2\u8FC7\u671F" });
            return;
          }
          meta.userId = auth.userId;
          this.send(ws, { type: "auth_ok", userId: auth.userId });
          break;
        }
        case "subscribe": {
          const symbol = String(parsed.symbol || "").toUpperCase();
          const interval = parsed.interval;
          if (!/^[A-Z0-9]{2,20}$/.test(symbol)) return;
          if (!SUPPORTED_INTERVALS.includes(interval)) return;
          const nextStream = makeStreamKey(symbol, interval);
          if (meta.stream !== nextStream) {
            meta.stream = nextStream;
            this.syncViewerStreams();
          }
          const latest = marketService.getLatestKline(symbol, interval);
          if (latest) {
            this.send(ws, { type: "kline", symbol, interval, kline: latest });
          }
          break;
        }
        case "unsubscribe": {
          if (meta.stream !== null) {
            meta.stream = null;
            this.syncViewerStreams();
          }
          break;
        }
      }
    });
    ws.on("close", () => {
      this.clients.delete(ws);
      this.syncViewerStreams();
    });
    ws.on("error", () => {
      this.clients.delete(ws);
      this.syncViewerStreams();
    });
  }
  syncViewerStreams() {
    const streams = /* @__PURE__ */ new Set();
    for (const c of this.clients.values()) {
      if (c.stream) streams.add(c.stream);
    }
    marketService.setViewerStreams(streams);
  }
  send(ws, msg) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }
  broadcastAll(msg) {
    const raw = JSON.stringify(msg);
    for (const client of this.clients.values()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
      }
    }
  }
  sendToUser(userId, msg) {
    const raw = JSON.stringify(msg);
    for (const client of this.clients.values()) {
      if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
      }
    }
  }
  close() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    for (const c of this.clients.values()) {
      try {
        c.ws.close(1001, "server shutdown");
      } catch {
      }
    }
    this.clients.clear();
    this.wss.close();
  }
}
export {
  ClientWsHub
};
