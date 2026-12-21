import { isTransientGatewayResponse, parseApiResponsePayload } from "./httpHelpers.js";

const GATEWAY_RETRY_DELAYS_MS = [700, 1400];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let memoryAccessToken = null;
let refreshPromise = null;
const tokenListeners = /* @__PURE__ */ new Set();
function getAccessToken() {
  return memoryAccessToken;
}
function setAccessToken(token) {
  if (memoryAccessToken === token) return;
  memoryAccessToken = token;
  for (const cb of tokenListeners) {
    try {
      cb(token);
    } catch {
    }
  }
}
function onAccessTokenChange(cb) {
  tokenListeners.add(cb);
  return () => tokenListeners.delete(cb);
}
class ApiError extends Error {
  status;
  code;
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
async function rawFetch(path, init = {}) {
  let lastNetworkErr = null;

  for (let attempt = 0; attempt <= GATEWAY_RETRY_DELAYS_MS.length; attempt += 1) {
    const headers = new Headers(init.headers);
    headers.set("X-Requested-With", "XMLHttpRequest");
    if (init.body !== void 0 && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (memoryAccessToken && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${memoryAccessToken}`);
    }

    let res;
    try {
      res = await fetch(path, {
        ...init,
        headers,
        credentials: "include"
      });
    } catch (err) {
      if (init.signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
        throw err;
      }
      lastNetworkErr = err;
      if (attempt < GATEWAY_RETRY_DELAYS_MS.length) {
        await sleep(GATEWAY_RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw new ApiError("网络连接暂时中断，请检查网络或稍后重试", 503, "NETWORK_ERROR");
    }

    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();
    if (
      !res.ok &&
      attempt < GATEWAY_RETRY_DELAYS_MS.length &&
      isTransientGatewayResponse(res.status, contentType, text)
    ) {
      await sleep(GATEWAY_RETRY_DELAYS_MS[attempt]);
      continue;
    }

    const { data, errorMessage, code } = parseApiResponsePayload(res.status, contentType, text);
    if (!res.ok) {
      throw new ApiError(errorMessage || `\u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`, res.status, code);
    }
    return data;
  }

  throw lastNetworkErr ?? new ApiError("网关暂时不可用，请稍后再试", 502, "BAD_GATEWAY");
}
async function request(path, init = {}, allowRefresh = true) {
  try {
    return await rawFetch(path, init);
  } catch (err) {
    if (allowRefresh && err instanceof ApiError && err.status === 401 && memoryAccessToken) {
      const refreshed = await refreshSession();
      if (refreshed) {
        return rawFetch(path, init);
      }
      setAccessToken(null);
    }
    throw err;
  }
}
async function refreshSession() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await rawFetch("/api/auth/refresh", {
        method: "POST",
        headers: { Authorization: "" }
      });
      if ("authenticated" in res && res.authenticated === false) {
        setAccessToken(null);
        return null;
      }
      setAccessToken(res.accessToken);
      return res;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}
const api = {
  // Auth
  async getConfig() {
    const res = await rawFetch("/api/auth/config");
    return res.config;
  },
  async register(email, password) {
    const res = await rawFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    setAccessToken(res.accessToken);
    return res;
  },
  async login(email, password) {
    const res = await rawFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    setAccessToken(res.accessToken);
    return res;
  },
  async startDemo() {
    const res = await rawFetch("/api/auth/demo", { method: "POST" });
    setAccessToken(res.accessToken);
    return res;
  },
  async logout() {
    try {
      await rawFetch("/api/auth/logout", { method: "POST" });
    } finally {
      setAccessToken(null);
    }
  },
  async logoutAll() {
    try {
      await request("/api/auth/logout-all", { method: "POST" });
    } finally {
      setAccessToken(null);
    }
  },
  async listSessions() {
    return request("/api/auth/sessions");
  },
  async revokeSession(id) {
    const res = await request(
      `/api/auth/sessions/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.revokedCurrent) setAccessToken(null);
    return res;
  },
  // Market
  async searchSymbols(q = "") {
    const res = await rawFetch(
      `/api/market/symbols?q=${encodeURIComponent(q)}`
    );
    return res.symbols;
  },
  async getKlines(params) {
    const qs = new URLSearchParams({
      symbol: params.symbol,
      interval: params.interval,
      limit: String(params.limit ?? 300)
    });
    if (params.endTime !== void 0) qs.set("endTime", String(Math.floor(params.endTime)));
    const res = await rawFetch(`/api/market/klines?${qs.toString()}`);
    return res.klines;
  },
  async getMarketStatus() {
    const res = await rawFetch("/api/market/status");
    return res.status;
  },
  // Drawings
  async listDrawings(symbol) {
    const qs = symbol ? `?symbol=${encodeURIComponent(symbol)}` : "";
    const res = await request(`/api/drawings${qs}`);
    return res.drawings;
  },
  async createDrawing(body) {
    const res = await request("/api/drawings", {
      method: "POST",
      body: JSON.stringify(body)
    });
    return res.drawing;
  },
  async updateDrawing(id, body) {
    const res = await request(`/api/drawings/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    });
    return res.drawing;
  },
  async deleteDrawing(id) {
    return request(`/api/drawings/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  // Webhooks
  async listWebhooks() {
    const res = await request("/api/webhooks");
    return res.webhooks;
  },
  async createWebhook(body) {
    return request("/api/webhooks", { method: "POST", body: JSON.stringify(body) });
  },
  async createSandboxWebhook(name) {
    return request("/api/webhooks/sandbox", {
      method: "POST",
      body: JSON.stringify({ name })
    });
  },
  async verifyWebhook(id) {
    return request(`/api/webhooks/${encodeURIComponent(id)}/verify`, { method: "POST" });
  },
  async setSandboxFailMode(id, failMode) {
    const res = await request(
      `/api/webhooks/${encodeURIComponent(id)}/sandbox-mode`,
      { method: "PATCH", body: JSON.stringify({ failMode }) }
    );
    return res.webhook;
  },
  async listSandboxDeliveries(id) {
    const res = await request(
      `/api/webhooks/${encodeURIComponent(id)}/deliveries`
    );
    return res.deliveries;
  },
  async deleteWebhook(id) {
    await request(`/api/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  // Billing (Base USDC.transfer)
  async getBillingStatus() {
    return request("/api/billing/status");
  },
  async createBillingOrder({ planId, payerAddress }) {
    return request("/api/billing/orders", {
      method: "POST",
      body: JSON.stringify({
        planId,
        ...(payerAddress ? { payerAddress } : {})
      })
    });
  },
  async verifyBillingOrder(orderId, txHash) {
    return request(`/api/billing/orders/${encodeURIComponent(orderId)}/verify`, {
      method: "POST",
      body: JSON.stringify({ txHash })
    });
  },
  async cancelBillingOrder(orderId) {
    return request(`/api/billing/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST"
    });
  },
  async deleteBillingOrder(orderId) {
    return request(`/api/billing/orders/${encodeURIComponent(orderId)}`, {
      method: "DELETE"
    });
  },
  async clearInactiveBillingOrders() {
    return request("/api/billing/orders", {
      method: "DELETE"
    });
  },
  async revokeWebhookAccess() {
    return request("/api/billing/access/revoke", {
      method: "POST"
    });
  },
  // Alerts
  async listAlerts(filters) {
    const qs = new URLSearchParams();
    if (filters?.status) qs.set("status", filters.status);
    if (filters?.symbol) qs.set("symbol", filters.symbol);
    if (filters?.interval) qs.set("interval", filters.interval);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const res = await request(`/api/alerts${suffix}`);
    return res.alerts;
  },
  async createAlert(body) {
    const res = await request("/api/alerts", {
      method: "POST",
      body: JSON.stringify(body)
    });
    return res.alert;
  },
  async updateAlert(id, body) {
    const res = await request(`/api/alerts/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    });
    return res.alert;
  },
  async toggleAlert(id, enabled) {
    const res = await request(`/api/alerts/${encodeURIComponent(id)}/toggle`, {
      method: "POST",
      body: JSON.stringify(enabled === void 0 ? {} : { enabled })
    });
    return res.alert;
  },
  async rebindAlert(id, drawingId, enable = true) {
    const res = await request(`/api/alerts/${encodeURIComponent(id)}/rebind`, {
      method: "POST",
      body: JSON.stringify({ drawingId, enable })
    });
    return res.alert;
  },
  async deleteAlert(id) {
    await request(`/api/alerts/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  // History
  async listHistory(params) {
    const qs = new URLSearchParams();
    if (params?.alertId) qs.set("alertId", params.alertId);
    if (params?.symbol) qs.set("symbol", params.symbol);
    if (params?.status) qs.set("status", params.status);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request(`/api/history${suffix}`);
  },
  async clearAlertHistory(alertId) {
    return request(`/api/alerts/${encodeURIComponent(alertId)}/history`, { method: "DELETE" });
  }
};
export {
  ApiError,
  api,
  getAccessToken,
  onAccessTokenChange,
  refreshSession,
  setAccessToken
};
