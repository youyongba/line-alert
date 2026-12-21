import { useCallback, useMemo } from 'react';
import {
  ChartInspector,
  ChartToolbar,
  DRAW_TOOLS,
  DrawingToolbar,
  IndicatorSettingsModal,
  KlineCanvas,
  useChartController,
} from '@modules/chart/index.js';
import { useContextualPrimary, useRouter } from '@router/RouterContext.jsx';
import { useAuth, useMarket, useWorkspace } from '@store/index.js';

export default function ChartPage() {
  const { routeParams, clearRouteParams } = useRouter();
  const {
    user,
    authReady,
    authHint,
    authModalOpen,
    sessionsOpen,
    requireAuth,
    handleAuthenticated,
  } = useAuth();
  const {
    symbol,
    setSymbol,
    interval,
    setInterval,
    klines,
    loading,
    error,
    latestKline,
    marketStatus,
    reloadKlines,
    loadMoreHistory,
  } = useMarket();
  const {
    drawings,
    alerts,
    chartTriggers,
    alertCountByDrawing,
    createDrawing,
    updateDrawing,
    requestDeleteDrawing,
    openCreateAlert,
    openEditAlert,
    openRebindAlert,
    toggleAlert,
    hasBlockingDialog,
  } = useWorkspace();

  const controller = useChartController({
    symbol,
    drawings,
    routeParams,
    clearRouteParams,
    setSymbol,
    setInterval,
    hasBlockingDialog: hasBlockingDialog || authModalOpen || sessionsOpen,
    onRequestDeleteDrawing: requestDeleteDrawing,
  });

  const symbolDrawings = useMemo(
    () => drawings.filter((d) => d.symbol === symbol),
    [drawings, symbol],
  );

  useContextualPrimary(
    Boolean(user) && (Boolean(controller.selectedDrawing) || symbolDrawings.length === 0),
  );

  const handlePickTool = useCallback(
    (nextTool) => {
      if (
        (nextTool === DRAW_TOOLS.HORIZONTAL || nextTool === DRAW_TOOLS.TRENDLINE) &&
        !requireAuth('请先登录或创建体验会话，再在主图上绘制并保存画线。')
      ) {
        return;
      }
      controller.setTool(nextTool);
    },
    [requireAuth, controller],
  );

  const handleCreateDrawing = useCallback(
    async (draft) => {
      const created = await createDrawing(draft, symbol, interval);
      if (created) {
        controller.setSelectedDrawingId(created.id);
        controller.setTool(DRAW_TOOLS.SELECT);
      }
    },
    [createDrawing, symbol, interval, controller],
  );

  const handleCreateIndicatorAlert = useCallback(
    (sourceType) => {
      if (sourceType !== 'macd' && sourceType !== 'rsi') return;
      const params =
        sourceType === 'macd'
          ? {
              fast: controller.indicators.macd.fast,
              slow: controller.indicators.macd.slow,
              signal: controller.indicators.macd.signal,
            }
          : {
              period: controller.indicators.rsi.period,
              threshold: controller.indicators.rsi.overbought,
            };
      openCreateAlert(null, {
        sourceType,
        symbol,
        interval,
        indicatorParams: params,
      });
    },
    [openCreateAlert, symbol, interval, controller.indicators],
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <ChartToolbar
        symbol={symbol}
        interval={interval}
        onSymbolChange={controller.handleSymbolChange}
        onIntervalChange={controller.handleIntervalChange}
        displayKline={controller.hoveredKline ?? latestKline}
        marketStatus={marketStatus}
        indicators={controller.indicators}
        onToggleIndicator={controller.toggleIndicator}
      />
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
          <DrawingToolbar
            tool={controller.tool}
            onToolChange={handlePickTool}
            magnet={controller.magnet}
            onToggleMagnet={controller.toggleMagnet}
            onResetView={controller.resetView}
            hasSelection={Boolean(controller.selectedDrawing)}
            onDeleteSelected={() => {
              if (controller.selectedDrawing) {
                requestDeleteDrawing(controller.selectedDrawing);
              }
            }}
          />
          <KlineCanvas
            symbol={symbol}
            interval={interval}
            klines={klines}
            loading={loading}
            error={error}
            onRetry={reloadKlines}
            drawings={symbolDrawings}
            selectedDrawingId={controller.selectedDrawingId}
            onSelectDrawing={controller.setSelectedDrawingId}
            alertCountByDrawing={alertCountByDrawing}
            triggers={chartTriggers}
            tool={controller.tool}
            magnet={controller.magnet}
            isAuthenticated={Boolean(user)}
            resetSignal={controller.resetSignal}
            onRequireAuth={() => requireAuth('请先登录或创建体验会话，再保存画线与警报。')}
            onHoverKline={controller.setHoveredKline}
            onCreateDrawing={(draft) => void handleCreateDrawing(draft)}
            onUpdateDrawingCoords={(id, coords) => void updateDrawing(id, coords)}
            onRequestLoadMore={(oldest) => void loadMoreHistory(oldest)}
            indicators={controller.indicators}
            onOpenIndicatorSettings={controller.setSettingsIndicator}
            onCreateIndicatorAlert={handleCreateIndicatorAlert}
          />
        </div>

        <ChartInspector
          user={user}
          authReady={authReady}
          authHint={authHint}
          onAuthenticated={handleAuthenticated}
          symbol={symbol}
          latestPrice={latestKline?.close ?? null}
          drawings={drawings}
          alerts={alerts}
          selectedDrawingId={controller.selectedDrawingId}
          onSelectDrawing={controller.setSelectedDrawingId}
          onEnsureIndicator={controller.ensureIndicatorEnabled}
          onPickTool={handlePickTool}
          onUpdateDrawing={updateDrawing}
          onDeleteDrawing={requestDeleteDrawing}
          onCreateAlertForDrawing={(d) => openCreateAlert(d)}
          onEditAlert={openEditAlert}
          onToggleAlert={(a) => void toggleAlert(a)}
          onRebindAlert={openRebindAlert}
        />
      </div>

      <IndicatorSettingsModal
        indicatorType={controller.settingsIndicator}
        params={
          controller.settingsIndicator
            ? controller.indicators[controller.settingsIndicator]
            : null
        }
        onSave={controller.updateIndicatorParams}
        onClose={() => controller.setSettingsIndicator(null)}
      />
    </div>
  );
}
