import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DISABLED_REASON_DRAWING_DELETED, OPERATOR_LABELS } from '@shared/constants.js';
import { api, ApiError } from '@services/api.js';
import { formatPrice } from '@utils/chartMath.js';
import { useAuth } from './AuthContext.jsx';
import { useMarket } from './MarketContext.jsx';
import { useRealtime } from './RealtimeContext.jsx';
import { useToast } from './ToastContext.jsx';

const WorkspaceContext = createContext(null);

export function WorkspaceProvider({ children }) {
  const { user, clearSession, requireAuth } = useAuth();
  const { symbol } = useMarket();
  const { onMessage } = useRealtime();
  const { notify } = useToast();

  const [drawings, setDrawings] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [webhooks, setWebhooks] = useState([]);
  const [chartTriggers, setChartTriggers] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [historyRefreshSignal, setHistoryRefreshSignal] = useState(0);

  const [alertModal, setAlertModal] = useState({
    open: false,
    mode: 'create',
    drawing: null,
    alert: null,
    sourceType: 'drawing',
    symbol: null,
    interval: null,
    indicatorParams: null,
  });
  const [pendingDeleteDrawing, setPendingDeleteDrawing] = useState(null);
  const [pendingDeleteAlert, setPendingDeleteAlert] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const reloadWorkspace = useCallback(async () => {
    setDataLoading(true);
    try {
      const [drws, alts, whs, hist] = await Promise.all([
        api.listDrawings(),
        api.listAlerts(),
        api.listWebhooks(),
        api.listHistory({ page: 1, pageSize: 100 }),
      ]);
      setDrawings(drws);
      setAlerts(alts);
      setWebhooks(whs);
      setChartTriggers(hist.records);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearSession();
      } else {
        notify(err instanceof ApiError ? err.message : '加载账户数据失败', 'error');
      }
    } finally {
      setDataLoading(false);
    }
  }, [clearSession, notify]);

  const reloadWebhooks = useCallback(() => {
    void api.listWebhooks().then(setWebhooks).catch(() => {});
  }, []);

  const refreshChartTriggers = useCallback(() => {
    void api
      .listHistory({ page: 1, pageSize: 100 })
      .then((res) => setChartTriggers(res.records))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user) {
      void reloadWorkspace();
    } else {
      setDrawings([]);
      setAlerts([]);
      setWebhooks([]);
      setChartTriggers([]);
      setAlertModal({
        open: false,
        mode: 'create',
        drawing: null,
        alert: null,
        sourceType: 'drawing',
        symbol: null,
        interval: null,
        indicatorParams: null,
      });
      setPendingDeleteDrawing(null);
      setPendingDeleteAlert(null);
    }
  }, [user?.id, reloadWorkspace]);

  useEffect(() => {
    return onMessage((msg) => {
      if (msg.type === 'alert_triggered') {
        const rec = msg.record;
        setChartTriggers((prev) => [rec, ...prev.slice(0, 149)]);
        setHistoryRefreshSignal((n) => n + 1);
        setAlerts((prev) =>
          prev.map((a) =>
            a.id === rec.alertId
              ? {
                  ...a,
                  lastTriggeredAt: rec.triggeredAt,
                  lastSentAt: rec.suppressed ? a.lastSentAt : rec.triggeredAt,
                }
              : a,
          ),
        );
        const opLabel = OPERATOR_LABELS[rec.operator] ?? rec.operator;
        const ind = rec.payload?.indicator;
        const detail =
          ind?.type === 'macd'
            ? `DIF ${Number(ind.dif).toFixed(2)} / DEA ${Number(ind.dea).toFixed(2)}`
            : ind?.type === 'rsi'
              ? `RSI ${Number(ind.rsi).toFixed(2)} (阈值 ${ind.threshold})`
              : formatPrice(rec.triggerLevel);
        notify(
          rec.suppressed
            ? `警报抑制：${rec.alertName}（${rec.suppressReason || '冷却期内'}）`
            : `警报触发：${rec.alertName} · ${opLabel} ${detail}（${rec.barCloseConfirmed ? '收线确认' : '实时'}）`,
          rec.suppressed ? 'info' : 'trigger',
        );
      } else if (msg.type === 'history_updated') {
        setChartTriggers((prev) => prev.map((r) => (r.id === msg.record.id ? msg.record : r)));
        setHistoryRefreshSignal((n) => n + 1);
        if (msg.record.deliveryStatus === 'failed') {
          void api.listAlerts().then(setAlerts).catch(() => {});
        }
      } else if (msg.type === 'alert_expired') {
        setAlerts((prev) =>
          prev.map((a) =>
            a.id === msg.alertId ? { ...a, status: 'expired', disabledReason: '已超过有效期' } : a,
          ),
        );
      }
    });
  }, [onMessage, notify]);

  const createDrawing = useCallback(
    async (draft, targetSymbol, targetInterval) => {
      if (!user) return null;
      const sameTypeCount =
        drawings.filter((d) => d.symbol === targetSymbol && d.type === draft.type).length + 1;
      const defaultName =
        draft.type === 'horizontal'
          ? `水平位 ${sameTypeCount} (${formatPrice(draft.p1)})`
          : `趋势线 ${sameTypeCount}`;
      try {
        const created = await api.createDrawing({
          symbol: targetSymbol,
          interval: targetInterval,
          type: draft.type,
          name: defaultName,
          t1: draft.t1,
          p1: draft.p1,
          t2: draft.t2,
          p2: draft.p2,
        });
        setDrawings((prev) => [created, ...prev]);
        notify(`已保存${draft.type === 'horizontal' ? '水平线' : '趋势线'}“${created.name}”`);
        return created;
      } catch (err) {
        notify(err instanceof ApiError ? err.message : '保存画线失败', 'error');
        return null;
      }
    },
    [user, drawings, notify],
  );

  const updateDrawing = useCallback(
    async (id, patch) => {
      setDrawings((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                ...patch,
                p2: d.type === 'horizontal' && patch.p1 !== undefined ? patch.p1 : (patch.p2 ?? d.p2),
              }
            : d,
        ),
      );
      try {
        const updated = await api.updateDrawing(id, patch);
        setDrawings((prev) => prev.map((d) => (d.id === id ? updated : d)));
        if (patch.name) {
          setAlerts((prev) =>
            prev.map((a) => (a.drawingId === id ? { ...a, drawingName: updated.name } : a)),
          );
        }
      } catch (err) {
        notify(err instanceof ApiError ? err.message : '更新画线失败', 'error');
        void reloadWorkspace();
      }
    },
    [notify, reloadWorkspace],
  );

  const confirmDeleteDrawing = useCallback(async () => {
    if (!pendingDeleteDrawing) return;
    setDeleteBusy(true);
    try {
      const res = await api.deleteDrawing(pendingDeleteDrawing.id);
      setDrawings((prev) => prev.filter((d) => d.id !== pendingDeleteDrawing.id));
      if (res.disabledAlertIds.length > 0) {
        const disabledSet = new Set(res.disabledAlertIds);
        setAlerts((prev) =>
          prev.map((a) =>
            disabledSet.has(a.id)
              ? {
                  ...a,
                  drawingId: null,
                  status: a.status === 'enabled' ? 'disabled' : a.status,
                  disabledReason: DISABLED_REASON_DRAWING_DELETED,
                }
              : a,
          ),
        );
        notify(
          `已删除画线“${pendingDeleteDrawing.name}”，${res.disabledAlertIds.length} 条关联警报已自动禁用并保留历史`,
        );
      } else {
        notify(`已删除画线“${pendingDeleteDrawing.name}”`);
      }
      setPendingDeleteDrawing(null);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '删除画线失败', 'error');
    } finally {
      setDeleteBusy(false);
    }
  }, [pendingDeleteDrawing, notify]);

  const confirmDeleteAlert = useCallback(async () => {
    if (!pendingDeleteAlert) return;
    setDeleteBusy(true);
    try {
      await api.deleteAlert(pendingDeleteAlert.id);
      setAlerts((prev) => prev.filter((a) => a.id !== pendingDeleteAlert.id));
      setChartTriggers((prev) => prev.filter((r) => r.alertId !== pendingDeleteAlert.id));
      setHistoryRefreshSignal((n) => n + 1);
      notify(`已永久删除警报“${pendingDeleteAlert.name}”及其触发历史`);
      setPendingDeleteAlert(null);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '删除警报失败', 'error');
    } finally {
      setDeleteBusy(false);
    }
  }, [pendingDeleteAlert, notify]);

  const toggleAlert = useCallback(
    async (alert) => {
      try {
        const updated = await api.toggleAlert(alert.id, alert.status !== 'enabled');
        setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        notify(
          updated.status === 'enabled'
            ? `已启用警报“${updated.name}”（已按当前价格重置基线）`
            : `已禁用警报“${updated.name}”`,
        );
      } catch (err) {
        if (err instanceof ApiError && err.code === 'WEBHOOK_ACCESS_REQUIRED') {
          notify('Webhook 权限未解锁或已过期，请先前往 Webhook 页面使用 Base 主网 USDC 支付解锁', 'error');
        } else {
          notify(err instanceof ApiError ? err.message : '切换状态失败', 'error');
        }
      }
    },
    [notify],
  );

  const openCreateAlert = useCallback(
    (drawing = null, options = null) => {
      if (!requireAuth('请先登录以创建警报。')) return;
      if (options?.sourceType === 'macd' || options?.sourceType === 'rsi') {
        setAlertModal({
          open: true,
          mode: 'create',
          drawing: null,
          alert: null,
          sourceType: options.sourceType,
          symbol: options.symbol ?? symbol,
          interval: options.interval ?? null,
          indicatorParams: options.indicatorParams ?? null,
        });
        return;
      }
      const chosen =
        drawing ?? drawings.find((d) => d.symbol === symbol) ?? drawings[0] ?? null;
      if (!chosen) {
        setAlertModal({
          open: true,
          mode: 'create',
          drawing: null,
          alert: null,
          sourceType: 'macd',
          symbol,
          interval: null,
          indicatorParams: null,
        });
        return;
      }
      setAlertModal({
        open: true,
        mode: 'create',
        drawing: chosen,
        alert: null,
        sourceType: 'drawing',
        symbol: chosen.symbol,
        interval: null,
        indicatorParams: null,
      });
    },
    [requireAuth, drawings, symbol],
  );

  const openEditAlert = useCallback((alert) => {
    setAlertModal({
      open: true,
      mode: 'edit',
      drawing: null,
      alert,
      sourceType: alert.sourceType ?? 'drawing',
      symbol: alert.symbol,
      interval: alert.interval,
      indicatorParams: alert.indicatorParams ?? null,
    });
  }, []);

  const openRebindAlert = useCallback((alert) => {
    setAlertModal({
      open: true,
      mode: 'rebind',
      drawing: null,
      alert,
      sourceType: 'drawing',
      symbol: alert.symbol,
      interval: alert.interval,
      indicatorParams: null,
    });
  }, []);

  const closeAlertModal = useCallback(() => {
    setAlertModal((prev) => ({ ...prev, open: false }));
  }, []);

  const handleAlertSaved = useCallback(
    (saved) => {
      setAlerts((prev) => {
        const exists = prev.some((a) => a.id === saved.id);
        return exists ? prev.map((a) => (a.id === saved.id ? saved : a)) : [saved, ...prev];
      });
      notify(
        alertModal.mode === 'create'
          ? `已创建并启用警报“${saved.name}”`
          : alertModal.mode === 'rebind'
            ? `已重新绑定画线并更新警报“${saved.name}”`
            : `已更新警报“${saved.name}”`,
      );
    },
    [alertModal.mode, notify],
  );

  const alertCountByDrawing = useMemo(() => {
    const map = {};
    for (const a of alerts) {
      if (a.drawingId && a.status === 'enabled') {
        map[a.drawingId] = (map[a.drawingId] ?? 0) + 1;
      }
    }
    return map;
  }, [alerts]);

  const enabledAlertCount = useMemo(
    () => alerts.filter((a) => a.status === 'enabled').length,
    [alerts],
  );

  const boundAlertsForPendingDrawing = pendingDeleteDrawing
    ? alerts.filter((a) => a.drawingId === pendingDeleteDrawing.id).length
    : 0;

  const hasBlockingDialog =
    alertModal.open || Boolean(pendingDeleteDrawing) || Boolean(pendingDeleteAlert);

  const value = useMemo(
    () => ({
      drawings,
      alerts,
      webhooks,
      chartTriggers,
      dataLoading,
      enabledAlertCount,
      alertCountByDrawing,
      historyRefreshSignal,
      reloadWorkspace,
      reloadWebhooks,
      refreshChartTriggers,
      createDrawing,
      updateDrawing,
      requestDeleteDrawing: setPendingDeleteDrawing,
      pendingDeleteDrawing,
      cancelDeleteDrawing: () => setPendingDeleteDrawing(null),
      confirmDeleteDrawing,
      boundAlertsForPendingDrawing,
      toggleAlert,
      requestDeleteAlert: setPendingDeleteAlert,
      pendingDeleteAlert,
      cancelDeleteAlert: () => setPendingDeleteAlert(null),
      confirmDeleteAlert,
      deleteBusy,
      alertModal,
      openCreateAlert,
      openEditAlert,
      openRebindAlert,
      closeAlertModal,
      handleAlertSaved,
      hasBlockingDialog,
    }),
    [
      drawings,
      alerts,
      webhooks,
      chartTriggers,
      dataLoading,
      enabledAlertCount,
      alertCountByDrawing,
      historyRefreshSignal,
      reloadWorkspace,
      reloadWebhooks,
      refreshChartTriggers,
      createDrawing,
      updateDrawing,
      pendingDeleteDrawing,
      confirmDeleteDrawing,
      boundAlertsForPendingDrawing,
      toggleAlert,
      pendingDeleteAlert,
      confirmDeleteAlert,
      deleteBusy,
      alertModal,
      openCreateAlert,
      openEditAlert,
      openRebindAlert,
      closeAlertModal,
      handleAlertSaved,
      hasBlockingDialog,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
