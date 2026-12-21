import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  BASE_NETWORK,
  DEFAULT_WEBHOOK_ACCESS,
  PAYMENT_ORDER_TTL_MS,
  WEBHOOK_PLANS,
} from '@shared/constants.js';
import { api, ApiError } from '@services/api.js';
import { useAuth } from './AuthContext.jsx';

const ENV_WC_PROJECT_ID =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_WALLETCONNECT_PROJECT_ID
    ? String(import.meta.env.VITE_WALLETCONNECT_PROJECT_ID).trim() || null
    : null;

const DEFAULT_BILLING_CONFIG = {
  configured: false,
  chainId: BASE_NETWORK.chainId,
  chainIdHex: BASE_NETWORK.chainIdHex,
  networkName: BASE_NETWORK.displayName,
  tokenSymbol: BASE_NETWORK.tokenSymbol,
  tokenDecimals: BASE_NETWORK.tokenDecimals,
  usdcContract: BASE_NETWORK.defaultUsdcContract,
  recipientAddress: null,
  explorerUrl: BASE_NETWORK.explorerUrl,
  requiredConfirmations: 1,
  orderTtlMs: PAYMENT_ORDER_TTL_MS,
  walletConnectProjectId: ENV_WC_PROJECT_ID,
  plans: WEBHOOK_PLANS,
};

const MAX_TIMER_MS = 60 * 60 * 1000;

const BillingContext = createContext(null);

export function BillingProvider({ children }) {
  const { user, clearSession } = useAuth();
  const [config, setConfig] = useState(DEFAULT_BILLING_CONFIG);
  const [access, setAccess] = useState(DEFAULT_WEBHOOK_ACCESS);
  const [activeOrder, setActiveOrder] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);

  const reloadBilling = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getBillingStatus();
      const nextConfig = res.config
        ? {
            ...DEFAULT_BILLING_CONFIG,
            ...res.config,
            walletConnectProjectId: res.config.walletConnectProjectId || ENV_WC_PROJECT_ID,
          }
        : DEFAULT_BILLING_CONFIG;
      setConfig(nextConfig);
      setAccess(res.access || DEFAULT_WEBHOOK_ACCESS);
      setActiveOrder(res.activeOrder || null);
      setOrders(Array.isArray(res.orders) ? res.orders : []);
      return res;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearSession();
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    if (user?.id) {
      void reloadBilling();
    } else {
      setConfig(DEFAULT_BILLING_CONFIG);
      setAccess(DEFAULT_WEBHOOK_ACCESS);
      setActiveOrder(null);
      setOrders([]);
      setLoading(false);
    }
  }, [user?.id, reloadBilling]);

  // Automatically re-check once active access expires so UI updates without a manual refresh.
  useEffect(() => {
    if (!user?.id || !access.active || !access.expiresAt) return;
    const remaining = access.expiresAt - Date.now();
    const delay = remaining <= 0 ? 1000 : Math.min(MAX_TIMER_MS, remaining + 500);
    const timer = window.setTimeout(() => {
      if (Date.now() >= access.expiresAt) {
        setAccess((prev) =>
          prev.expiresAt && Date.now() >= prev.expiresAt
            ? { ...prev, active: false, remainingMs: 0 }
            : prev,
        );
      }
      void reloadBilling();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [user?.id, access.active, access.expiresAt, reloadBilling]);

  const setBillingAccess = useCallback((nextAccess) => {
    setAccess(nextAccess || DEFAULT_WEBHOOK_ACCESS);
  }, []);

  const upsertOrder = useCallback((order) => {
    if (!order) return;
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === order.id);
      const next = exists ? prev.map((o) => (o.id === order.id ? order : o)) : [order, ...prev];
      const nowMs = Date.now();
      const nextActive =
        order.status === 'pending' && order.expiresAt > nowMs
          ? order
          : next.find((o) => o.status === 'pending' && o.expiresAt > nowMs) ?? null;
      setActiveOrder(nextActive);
      return next;
    });
  }, []);

  const removeOrder = useCallback((orderId) => {
    if (!orderId) return;
    setOrders((prev) => {
      const next = prev.filter((o) => o.id !== orderId);
      const nowMs = Date.now();
      setActiveOrder(next.find((o) => o.status === 'pending' && o.expiresAt > nowMs) ?? null);
      return next;
    });
  }, []);

  const removeInactiveOrders = useCallback(() => {
    setOrders((prev) => {
      const next = prev.filter((o) => o.status !== 'cancelled' && o.status !== 'expired');
      const nowMs = Date.now();
      setActiveOrder(next.find((o) => o.status === 'pending' && o.expiresAt > nowMs) ?? null);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      config,
      access,
      activeOrder,
      orders,
      loading,
      reloadBilling,
      setBillingAccess,
      upsertOrder,
      removeOrder,
      removeInactiveOrders,
    }),
    [
      config,
      access,
      activeOrder,
      orders,
      loading,
      reloadBilling,
      setBillingAccess,
      upsertOrder,
      removeOrder,
      removeInactiveOrders,
    ],
  );

  return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>;
}

export function useBilling() {
  const ctx = useContext(BillingContext);
  if (!ctx) throw new Error('useBilling must be used inside BillingProvider');
  return ctx;
}
