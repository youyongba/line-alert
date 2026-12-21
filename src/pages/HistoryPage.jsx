import { useCallback } from 'react';
import { Trash2 } from 'lucide-react';
import { AuthGate } from '@components/AuthGate.jsx';
import { ConfirmDialog } from '@components/ConfirmDialog.jsx';
import {
  HistoryFilterBar,
  HistoryPagination,
  HistoryTable,
  useHistoryData,
} from '@modules/history/index.js';
import { useRouter } from '@router/RouterContext.jsx';
import { useToast, useWorkspace } from '@store/index.js';

function HistoryPageContent() {
  const { routeParams } = useRouter();
  const { notify } = useToast();
  const { alerts, historyRefreshSignal, refreshChartTriggers } = useWorkspace();

  const handleCleared = useCallback(
    (message) => {
      notify(message);
      refreshChartTriggers();
    },
    [notify, refreshChartTriggers],
  );

  const history = useHistoryData({
    alerts,
    initialAlertId: routeParams.alertId ?? '',
    refreshSignal: historyRefreshSignal,
    onCleared: handleCleared,
  });

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0E11] px-4 md:px-8 py-6">
      <div className="max-w-[1360px] mx-auto space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#EAECEF]">触发历史</h1>
            <p className="text-xs text-[#9AA4B2] mt-1">
              按触发时间倒序记录所有命中事件，包括冷却窗口内被抑制的重复触发及 Webhook 投递状态与重试计数。
            </p>
          </div>
          {history.selectedAlert && (
            <button
              type="button"
              disabled={history.total === 0}
              onClick={() => history.setConfirmClear(true)}
              className="h-9 px-3.5 rounded-md border border-[#F6465D]/40 text-[#F6465D] hover:bg-[#F6465D]/10 disabled:opacity-40 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清除该警报历史</span>
            </button>
          )}
        </div>

        <HistoryFilterBar
          alerts={alerts}
          alertId={history.alertId}
          onAlertChange={history.handleAlertFilterChange}
          status={history.status}
          onStatusChange={history.handleStatusFilterChange}
          total={history.total}
        />

        {history.error && (
          <p role="alert" className="text-xs text-[#F6465D]">
            {history.error}
          </p>
        )}

        <HistoryTable
          records={history.records}
          loading={history.loading}
          expandedId={history.expandedId}
          onToggleExpand={history.toggleExpanded}
        />

        <HistoryPagination
          page={history.page}
          total={history.total}
          totalPages={history.totalPages}
          onPageChange={history.setPage}
        />
      </div>

      <ConfirmDialog
        open={history.confirmClear}
        title="清除警报触发历史"
        description={`确定要清除“${history.selectedAlert?.name ?? ''}”的全部触发历史记录吗？此操作不可撤销，但不会影响该警报本身的启用状态。`}
        confirmLabel="确认清除"
        destructive
        busy={history.clearing}
        onConfirm={() => void history.handleClearHistory()}
        onCancel={() => history.setConfirmClear(false)}
      />
    </section>
  );
}

export default function HistoryPage() {
  return (
    <AuthGate>
      <HistoryPageContent />
    </AuthGate>
  );
}
