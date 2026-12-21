import { getAccessToken, onAccessTokenChange } from "./api.js";
class RealtimeClient {
  ws = null;
  listeners = /* @__PURE__ */ new Set();
  sub = null;
  reconnectTimer = null;
  pingTimer = null;
  attempt = 0;
  disposed = false;
  unsubToken = null;
  constructor() {
    this.unsubToken = onAccessTokenChange((token) => {
      this.send({ type: "auth", token });
    });
  }
  connect() {
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    this.ws = ws;
    ws.addEventListener("open", () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      const token = getAccessToken();
      if (token) {
        this.send({ type: "auth", token });
      }
      if (this.sub) {
        this.send({ type: "subscribe", symbol: this.sub.symbol, interval: this.sub.interval });
      }
      this.startPing();
    });
    ws.addEventListener("message", (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      for (const listener of this.listeners) {
        try {
          listener(msg);
        } catch {
        }
      }
    });
    ws.addEventListener("close", () => {
      if (this.ws === ws) this.ws = null;
      this.stopPing();
      if (!this.disposed) this.scheduleReconnect();
    });
    ws.addEventListener("error", () => {
    });
  }
  startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: "ping" });
    }, 25e3);
  }
  stopPing() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
  scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    const delays = [1e3, 2e3, 5e3, 1e4];
    const delay = delays[Math.min(this.attempt, delays.length - 1)];
    this.attempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
  subscribe(symbol, interval) {
    this.sub = { symbol, interval };
    this.send({ type: "subscribe", symbol, interval });
  }
  onMessage(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  dispose() {
    this.disposed = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.unsubToken) {
      this.unsubToken();
      this.unsubToken = null;
    }
    if (this.ws) {
      this.ws.close(1e3, "dispose");
      this.ws = null;
    }
  }
}
export {
  RealtimeClient
};
