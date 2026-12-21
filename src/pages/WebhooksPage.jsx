import { useCallback, useEffect, useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import { AuthGate } from '@components/AuthGate.jsx';
import { WebhookAccessBanner, WebhookPaywall } from '@modules/billing/index.js';
import {
  SandboxInbox,
  useWebhooksController,
  WebhookCreateForm,
  WebhookSpecCard,
  WebhookTable,
} from '@modules/webhooks/index.js';
import { useContextualPrimary, useRouter } from '@router/RouterContext.jsx';
import { useAuth, useBilling, useToast, useWorkspace } from '@store/index.js';
import { formatDateTime } from '@utils/chartMath.js';

function WebhooksPageContent() {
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
  } = useBilling();
  const { notify } = useToast();
  const { webhooks, dataLoading, reloadWebhooks } = useWorkspace();
  const [showRenew, setShowRenew] = useState(false);

  const isUnlocked = Boolean(access?.active);

  // Soften global TopBar primary CTA whenever the user is on WebhooksPage (paywall or add-webhook takes focus).
  useContextualPrimary(Boolean(user));

  useEffect(() => {
    if (activeOrder) {
      setShowRenew(true);
    }
  }, [activeOrder?.id]);

  const handleNotify = useCallback(
    (message, tone) => notify(message, tone === 'error' ? 'error' : 'info'),
    [notify],
  );

  const handleUnlocked = useCallback(
    ({ order, access: nextAccess }) => {
      if (order) upsertOrder(order);
      if (nextAccess) setBillingAccess(nextAccess);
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

  const ctrl = useWebhooksController({
    webhooks,
    onWebhooksChanged: reloadWebhooks,
    onNotify: handleNotify,
  });

  const showPaywall = !isUnlocked || showRenew;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0E11] px-4 md:px-8 py-6">
      <div className="max-w-[1360px] mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#EAECEF]">Webhook 管理</h1>
            <p className="text-xs text-[#9AA4B2] mt-1">
              出站单向 POST 推送。URL 与签名密钥均在服务端加密存储，列表中仅展示脱敏地址。新添加地址需通过 GET 签名验证（返回 code == 0）后方可绑定警报。
            </p>
          </div>
          {isUnlocked && (
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={ctrl.busyId !== null}
                onClick={() => void ctrl.handleCreateSandbox()}
                className="h-9 px-3.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-[#EAECEF] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <FlaskConical className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{ctrl.busyId === 'sandbox' ? '创建中...' : '创建内置测试接收端'}</span>
              </button>
              <button
                type="button"
                onClick={ctrl.toggleAddForm}
                className={`h-9 px-4 rounded-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  ctrl.showAdd || showRenew
                    ? 'bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-[#EAECEF]'
                    : 'bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11]'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>添加 Webhook</span>
              </button>
            </div>
          )}
        </div>

        <WebhookAccessBanner
          access={access}
          loading={billingLoading}
          showRenew={showRenew}
          onToggleRenew={() => setShowRenew((v) => !v)}
          onOpenBilling={() => navigate('billing')}
        />

        {showPaywall && (
          <WebhookPaywall
            isDemo={Boolean(user?.isDemo)}
            config={billingConfig}
            activeOrder={activeOrder}
            orders={orders}
            onOrderUpdated={upsertOrder}
            onReloadBilling={reloadBilling}
            onUnlocked={handleUnlocked}
            onExitDemoToRegister={() => void handleExitDemoToRegister()}
            onNotify={handleNotify}
          />
        )}

        {isUnlocked ? (
          <>
            {ctrl.showAdd && (
              <WebhookCreateForm
                name={ctrl.name}
                onNameChange={ctrl.setName}
                url={ctrl.url}
                onUrlChange={ctrl.setUrl}
                secret={ctrl.secret}
                onSecretChange={ctrl.setSecret}
                onRegenerateSecret={ctrl.regenerateSecret}
                formError={ctrl.formError}
                submitting={ctrl.submitting}
                onSubmit={ctrl.handleAddWebhook}
                onClose={ctrl.closeAddForm}
              />
            )}

            <WebhookTable
              webhooks={webhooks}
              loading={dataLoading}
              busyId={ctrl.busyId}
              onSelectInbox={ctrl.setInboxWebhookId}
              onToggleFailMode={(w) => void ctrl.handleToggleFailMode(w)}
              onVerify={(id) => void ctrl.handleVerify(id)}
              onDelete={(w) => void ctrl.handleDelete(w)}
            />

            <SandboxInbox
              webhook={ctrl.selectedInbox}
              deliveries={ctrl.deliveries}
              loading={ctrl.loadingInbox}
              onRefresh={reloadWebhooks}
            />
          </>
        ) : (
          webhooks.length > 0 && (
            <div className="space-y-4 pt-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-[#EAECEF]">
                  已有 Webhook
                  <span className="text-xs font-normal text-[#76808F] ml-2">
                    只读预览，解锁后可验证与推送
                  </span>
                </h2>
              </div>
              <WebhookTable
                webhooks={webhooks}
                loading={dataLoading}
                busyId={ctrl.busyId}
                locked
                onSelectInbox={ctrl.setInboxWebhookId}
                onToggleFailMode={(w) => void ctrl.handleToggleFailMode(w)}
                onVerify={(id) => void ctrl.handleVerify(id)}
                onDelete={(w) => void ctrl.handleDelete(w)}
              />
              <SandboxInbox
                webhook={ctrl.selectedInbox}
                deliveries={ctrl.deliveries}
                loading={ctrl.loadingInbox}
                onRefresh={reloadWebhooks}
              />
            </div>
          )
        )}

        <WebhookSpecCard />
      </div>
    </section>
  );
}

export default function WebhooksPage() {
  return (
    <AuthGate>
      <WebhooksPageContent />
    </AuthGate>
  );
}
