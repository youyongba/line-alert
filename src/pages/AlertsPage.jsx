import { AuthGate } from '@components/AuthGate.jsx';
import { AlertsFilterBar, AlertsTable, useAlertsFilter } from '@modules/alerts/index.js';
import { useContextualPrimary, useRouter } from '@router/RouterContext.jsx';
import { useAuth, useWorkspace } from '@store/index.js';

function AlertsPageContent() {
  const { navigate } = useRouter();
  const { user } = useAuth();
  const {
    alerts,
    dataLoading,
    openCreateAlert,
    toggleAlert,
    openEditAlert,
    openRebindAlert,
    requestDeleteAlert,
  } = useWorkspace();

  const filter = useAlertsFilter(alerts);

  useContextualPrimary(Boolean(user) && alerts.length === 0);

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0E11] px-4 md:px-8 py-6">
      <div className="max-w-[1360px] mx-auto space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#EAECEF]">警报列表</h1>
            <p className="text-xs text-[#9AA4B2] mt-1">
              所有已启用警报由服务端独立监听币安 WebSocket 并持续评估，登出后不中断。不同警报之间独立触发，不去重。
            </p>
          </div>
          <p className="text-xs text-[#9AA4B2] font-mono tabular-nums whitespace-nowrap">
            共 {alerts.length} 条 · 运行中 {filter.counts.enabled} 条
          </p>
        </div>

        <AlertsFilterBar
          statusFilter={filter.statusFilter}
          onStatusChange={filter.setStatusFilter}
          symbolFilter={filter.symbolFilter}
          onSymbolChange={filter.setSymbolFilter}
          intervalFilter={filter.intervalFilter}
          onIntervalChange={filter.setIntervalFilter}
          query={filter.query}
          onQueryChange={filter.setQuery}
          uniqueSymbols={filter.uniqueSymbols}
          counts={filter.counts}
        />

        <AlertsTable
          totalCount={alerts.length}
          alerts={filter.filtered}
          loading={dataLoading}
          onCreateAlert={() => openCreateAlert()}
          onToggleAlert={(a) => void toggleAlert(a)}
          onEditAlert={openEditAlert}
          onRebindAlert={openRebindAlert}
          onDeleteAlert={requestDeleteAlert}
          onJumpToChart={(a) =>
            navigate('chart', {
              symbol: a.symbol,
              interval: a.interval,
              drawingId: a.drawingId,
              indicator: a.sourceType === 'macd' || a.sourceType === 'rsi' ? a.sourceType : undefined,
            })
          }
          onViewHistory={(a) => navigate('history', { alertId: a.id })}
        />
      </div>
    </section>
  );
}

export default function AlertsPage() {
  return (
    <AuthGate>
      <AlertsPageContent />
    </AuthGate>
  );
}
