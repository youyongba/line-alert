import { useRouter } from '@router/RouterContext.jsx';
import { useAuth, useBilling, useMarket, useToast, useWorkspace } from '@store/index.js';
import { AlertModal } from './AlertModal.jsx';
import { AuthModal } from './AuthModal.jsx';
import { ConfirmDialog } from './ConfirmDialog.jsx';
import { SessionsModal } from './SessionsModal.jsx';
import { ToastStack } from './ToastStack.jsx';
import { MobileNavBar, TopBar } from './TopBar.jsx';

/**
 * Page-agnostic application frame. Hosts persistent chrome, global dialogs,
 * and toast notifications while rendering the active page via children.
 */
export function AppShell({ children }) {
  const { activeTab, navigate, hasContextualPrimary } = useRouter();
  const { toasts, dismiss } = useToast();
  const {
    user,
    authReady,
    sysConfig,
    authModalOpen,
    authHint,
    openAuthModal,
    closeAuthModal,
    handleAuthenticated,
    logout,
    clearSession,
    sessionsOpen,
    openSessions,
    closeSessions,
  } = useAuth();
  const { access } = useBilling();
  const { symbol, interval } = useMarket();
  const {
    drawings,
    webhooks,
    enabledAlertCount,
    alertModal,
    openCreateAlert,
    closeAlertModal,
    handleAlertSaved,
    pendingDeleteDrawing,
    cancelDeleteDrawing,
    confirmDeleteDrawing,
    boundAlertsForPendingDrawing,
    pendingDeleteAlert,
    cancelDeleteAlert,
    confirmDeleteAlert,
    deleteBusy,
  } = useWorkspace();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0E11] text-[#EAECEF]">
      <TopBar
        activeTab={activeTab}
        onTabChange={(tab) => navigate(tab)}
        user={user}
        authReady={authReady}
        hasContextualPrimary={hasContextualPrimary}
        enabledAlertCount={enabledAlertCount}
        webhookAccess={access}
        onCreateAlert={() => openCreateAlert()}
        onOpenAuth={() => openAuthModal(null)}
        onOpenSessions={openSessions}
        onLogout={() => void logout()}
      />

      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</main>

      <MobileNavBar activeTab={activeTab} onTabChange={(tab) => navigate(tab)} />

      <AuthModal
        open={authModalOpen && !user}
        hint={authHint}
        onClose={closeAuthModal}
        onAuthenticated={handleAuthenticated}
      />

      <AlertModal
        open={alertModal.open}
        mode={alertModal.mode}
        initialDrawing={alertModal.drawing}
        initialSourceType={alertModal.sourceType}
        initialSymbol={alertModal.symbol ?? symbol}
        initialInterval={alertModal.interval ?? interval}
        initialIndicatorParams={alertModal.indicatorParams}
        editingAlert={alertModal.alert}
        drawings={drawings}
        webhooks={webhooks}
        minCooldownSec={sysConfig.minCooldownSec}
        webhookAccessActive={access.active}
        onClose={closeAlertModal}
        onSaved={handleAlertSaved}
        onGoToWebhooks={() => navigate('billing')}
      />

      <SessionsModal
        open={sessionsOpen}
        onClose={closeSessions}
        onLoggedOut={clearSession}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteDrawing)}
        title="删除画线"
        description={
          boundAlertsForPendingDrawing > 0
            ? `确定要删除画线“${pendingDeleteDrawing?.name ?? ''}”吗？当前有 ${boundAlertsForPendingDrawing} 条警报绑定于此画线，删除画线后这些警报不会被删除，而是会被自动禁用（原因：关联画线已删除），并保留备注、有效期与触发历史。`
            : `确定要删除画线“${pendingDeleteDrawing?.name ?? ''}”吗？此操作不可撤销。`
        }
        confirmLabel="确认删除画线"
        destructive
        busy={deleteBusy}
        onConfirm={() => void confirmDeleteDrawing()}
        onCancel={cancelDeleteDrawing}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteAlert)}
        title="永久删除警报"
        description={`确定要永久删除警报“${pendingDeleteAlert?.name ?? ''}”吗？该操作会同时永久删除其全部触发历史记录，并取消正在队列中等待重试的 Webhook 推送。`}
        confirmLabel="永久删除"
        destructive
        busy={deleteBusy}
        onConfirm={() => void confirmDeleteAlert()}
        onCancel={cancelDeleteAlert}
      />

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
