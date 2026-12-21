import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { AuthGate } from '@components/AuthGate.jsx';
import { ConfirmDialog } from '@components/ConfirmDialog.jsx';
import {
  OrderManagementTable,
  WebhookAccessBanner,
  WebhookPaywall,
} from '@modules/billing/index.js';
import { useContextualPrimary, useRouter } from '@router/RouterContext.jsx';
import { api, ApiError } from '@services/api.js';
import { useAuth, useBilling, useToast } from '@store/index.js';
import { formatDateTime } from '@utils/chartMath.js';

function BillingPageContent() {
  const { navigate } = useRouter();
  const { user, logout, openAuthModal } = useAuth();
  const {
    config: billingConfig,
    access,
    activeOrder,
    orders,
    loading: billingLoading,
    reloadBilling,
    setBillingAccess,
    upsertOrder,
    removeOrder,
    removeInactiveOrders,
  } = useBilling();
  const { notify } = useToast();

  const [showRenew, setShowRenew] = useState(false);
  const [selectedPendingOrderId, setSelectedPendingOrderId] = useState(null);
  const [busyOrderId, setBusyOrderId] = useState(null);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [pendingDeleteOrder, setPendingDeleteOrder] = useState(null);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [clearInactiveDialogOpen, setClearInactiveDialogOpen] = useState(false);
  const [clearingInactive, setClearingInactive] = useState(false);

  const isUnlocked = Boolean(access?.active);

  useContextualPrimary(Boolean(user));

  const focusedOrder = useMemo(() => {
    const nowMs = Date.now();
    if (selectedPendingOrderId) {
      const match = orders.find(
        (o) => o.id === selectedPendingOrderId && o.status === 'pending' && o.expiresAt > nowMs,
      );
      if (match) return match;
    }
    return activeOrder;
  }, [orders, selectedPendingOrderId, activeOrder]);

  useEffect(() => {
    if (focusedOrder) {
      setShowRenew(true);
    }
  }, [focusedOrder?.id]);

  const handleNotify = useCallback(
    (message, tone) => notify(message, tone === 'error' ? 'error' : 'info'),
    [notify],
  );

  const handleUnlocked = useCallback(
    ({ order, access: nextAccess }) => {
      if (order) upsertOrder(order);
      if (nextAccess) setBillingAccess(nextAccess);
      setSelectedPendingOrderId(null);
      setShowRenew(false);
      notify(
        nextAccess?.expiresAt
          ? `支付验证成功！Webhook 权限已解锁至 ${formatDateTime(nextAccess.expiresAt)}`
          : '支付验证成功！Webhook 权限已解锁',
      );
    },
    [upsertOrder, setBillingAccess, notify],
  );

  const handleExitDemoToRegister = useCallback(async () => {
    await logout();
    openAuthModal('请注册并登录正式邮箱账号，再发起 Base 主网 USDC 支付解锁。');
  }, [logout, openAuthModal]);

  const handleSelectPendingOrder = useCallback((order) => {
    setSelectedPendingOrderId(order.id);
    setShowRenew(true);
  }, []);

  const handleCancelOrder = useCallback(
    async (order) => {
      setBusyOrderId(order.id);
      try {
        const res = await api.cancelBillingOrder(order.id);
        upsertOrder(res.order);
        if (selectedPendingOrderId === order.id) {
          setSelectedPendingOrderId(null);
        }
        notify('已取消该待支付订单');
      } catch (err) {
        notify(err instanceof ApiError ? err.message : '取消订单失败', 'error');
      } finally {
        setBusyOrderId(null);
      }
    },
    [upsertOrder, selectedPendingOrderId, notify],
  );

  const handleConfirmRevokeAccess = useCallback(async () => {
    setRevoking(true);
    try {
      const res = await api.revokeWebhookAccess();
      setBillingAccess(res.access);
      setRevokeDialogOpen(false);
      setShowRenew(true);
      notify(
        res.cancelledDeliveries > 0
          ? `已取消 Webhook 权限，并立即停止 ${res.cancelledDeliveries} 个重试中的推送任务`
          : '已取消当前账号的 Webhook 权限',
      );
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '取消权限失败', 'error');
    } finally {
      setRevoking(false);
    }
  }, [setBillingAccess, notify]);

  const handleConfirmDeleteOrder = useCallback(async () => {
    if (!pendingDeleteOrder) return;
    setDeletingOrder(true);
    try {
      await api.deleteBillingOrder(pendingDeleteOrder.id);
      removeOrder(pendingDeleteOrder.id);
      setPendingDeleteOrder(null);
      notify('已删除该支付订单记录');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '删除订单失败', 'error');
    } finally {
      setDeletingOrder(false);
    }
  }, [pendingDeleteOrder, removeOrder, notify]);

  const handleConfirmClearInactive = useCallback(async () => {
    setClearingInactive(true);
    try {
      const res = await api.clearInactiveBillingOrders();
      removeInactiveOrders();
      setClearInactiveDialogOpen(false);
      notify(`已清理 ${res.deletedCount ?? 0} 条已取消或已过期订单`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '清理订单失败', 'error');
    } finally {
      setClearingInactive(false);
    }
  }, [removeInactiveOrders, notify]);

  const showPaywall = !isUnlocked || showRenew || Boolean(focusedOrder);
  const inactiveOrderCount = useMemo(
    () => orders.filter((o) => o.status === 'cancelled' || o.status === 'expired').length,
    [orders],
  );

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0E11] px-4 md:px-8 py-6">
      <div className="max-w-[1360px] mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#EAECEF]">USDC 支付管理</h1>
            <p className="text-xs text-[#9AA4B2] mt-1">
              管理 Base 主网原生 USDC.transfer 支付订单、续费解锁 Webhook 权限、随时取消授权或清理历史订单记录。
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('webhooks')}
            className="h-9 px-3.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs font-medium text-[#EAECEF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <span>前往 Webhook 管理</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#F0B90B]" />
          </button>
        </div>

        <WebhookAccessBanner
          access={access}
          loading={billingLoading}
          showRenew={showRenew}
          onToggleRenew={() => setShowRenew((v) => !v)}
          onRevokeAccess={isUnlocked ? () => setRevokeDialogOpen(true) : undefined}
          revoking={revoking}
        />

        {showPaywall && (
          <WebhookPaywall
            isDemo={Boolean(user?.isDemo)}
            config={billingConfig}
            activeOrder={focusedOrder}
            orders={orders}
            showHistory={false}
            onOrderUpdated={upsertOrder}
            onReloadBilling={reloadBilling}
            onUnlocked={handleUnlocked}
            onExitDemoToRegister={() => void handleExitDemoToRegister()}
            onNotify={handleNotify}
          />
        )}

        <OrderManagementTable
          orders={orders}
          loading={billingLoading}
          selectedPendingOrderId={focusedOrder?.id ?? null}
          busyOrderId={busyOrderId}
          clearingInactive={clearingInactive}
          onSelectPendingOrder={handleSelectPendingOrder}
          onCancelOrder={(order) => void handleCancelOrder(order)}
          onRequestDeleteOrder={(order) => setPendingDeleteOrder(order)}
          onRequestClearInactive={() => setClearInactiveDialogOpen(true)}
          onNotify={handleNotify}
        />
      </div>

      <ConfirmDialog
        open={revokeDialogOpen}
        title="取消 Webhook 使用权限"
        description="确定要立即取消当前账号的 Webhook 权限吗？取消后将立刻停止所有出站 Webhook 推送与重试任务（已创建的画线、警报配置与 Webhook 地址会保留，可随时通过支付重新解锁）。"
        confirmLabel="确认取消权限"
        destructive
        busy={revoking}
        onConfirm={() => void handleConfirmRevokeAccess()}
        onCancel={() => !revoking && setRevokeDialogOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteOrder)}
        title="删除支付订单"
        description={
          pendingDeleteOrder?.status === 'confirmed'
            ? `确定要删除这条已确认订单（${pendingDeleteOrder.expectedAmountDisplay} USDC）的展示记录吗？删除记录不会撤销当前剩余授权时长，且原交易哈希仍不可重复核销。`
            : `确定要删除订单“${pendingDeleteOrder?.id ?? ''}”吗？此操作不可撤销。`
        }
        confirmLabel="确认删除"
        destructive
        busy={deletingOrder}
        onConfirm={() => void handleConfirmDeleteOrder()}
        onCancel={() => !deletingOrder && setPendingDeleteOrder(null)}
      />

      <ConfirmDialog
        open={clearInactiveDialogOpen}
        title="清理失效订单记录"
        description={`确定要一次性删除全部 ${inactiveOrderCount} 条已取消或已过期的支付订单吗？待支付与已确认订单将保留不受影响。`}
        confirmLabel="确认清理"
        destructive
        busy={clearingInactive}
        onConfirm={() => void handleConfirmClearInactive()}
        onCancel={() => !clearingInactive && setClearInactiveDialogOpen(false)}
      />
    </section>
  );
}

export default function BillingPage() {
  return (
    <AuthGate>
      <BillingPageContent />
    </AuthGate>
  );
}
