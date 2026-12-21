import { useEffect, useState } from 'react';
import { AuthPanel } from '@components/AuthPanel.jsx';
import { DrawingEditor } from './DrawingEditor.jsx';
import { DrawingList } from './DrawingList.jsx';
import { SymbolAlertList } from './SymbolAlertList.jsx';

export function ChartInspector({
  user,
  authReady,
  authHint,
  onAuthenticated,
  symbol,
  latestPrice,
  drawings,
  alerts,
  selectedDrawingId,
  onSelectDrawing,
  onEnsureIndicator,
  onPickTool,
  onUpdateDrawing,
  onDeleteDrawing,
  onCreateAlertForDrawing,
  onEditAlert,
  onToggleAlert,
  onRebindAlert,
}) {
  const [pane, setPane] = useState('drawings');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!user) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [user]);

  if (!authReady) {
    return (
      <aside
        aria-label="画线与警报侧栏"
        className="hidden lg:block lg:w-[320px] shrink-0 bg-[#12161C] border-l border-white/[0.08]"
      />
    );
  }

  if (!user) {
    return (
      <aside className="w-full lg:w-[320px] shrink-0 bg-[#12161C] border-t lg:border-t-0 lg:border-l border-white/[0.08] overflow-y-auto">
        <AuthPanel onAuthenticated={onAuthenticated} hint={authHint} compact />
      </aside>
    );
  }

  const symbolDrawings = drawings.filter((d) => d.symbol === symbol);
  const symbolAlerts = alerts.filter((a) => a.symbol === symbol);
  const selected = symbolDrawings.find((d) => d.id === selectedDrawingId) ?? null;

  return (
    <aside
      aria-label="画线与警报侧栏"
      className="w-full lg:w-[320px] shrink-0 bg-[#12161C] border-t lg:border-t-0 lg:border-l border-white/[0.08] flex flex-col min-h-[260px] lg:min-h-0 max-h-[42vh] lg:max-h-none overflow-hidden"
    >
      {/* Segmented switch */}
      <div className="p-2.5 border-b border-white/[0.08] shrink-0">
        <div className="grid grid-cols-2 p-1 rounded-md bg-[#0B0E11] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setPane('drawings')}
            className={`h-8 rounded text-xs font-medium transition-colors tabular-nums ${
              pane === 'drawings'
                ? 'bg-[#181D25] text-[#EAECEF]'
                : 'text-[#9AA4B2] hover:text-[#EAECEF]'
            }`}
          >
            画线 ({symbolDrawings.length})
          </button>
          <button
            type="button"
            onClick={() => setPane('alerts')}
            className={`h-8 rounded text-xs font-medium transition-colors tabular-nums ${
              pane === 'alerts'
                ? 'bg-[#181D25] text-[#EAECEF]'
                : 'text-[#9AA4B2] hover:text-[#EAECEF]'
            }`}
          >
            当前警报 ({symbolAlerts.length})
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-white/[0.08]">
        {pane === 'drawings' ? (
          <>
            {selected && (
              <DrawingEditor
                drawing={selected}
                now={now}
                onUpdateDrawing={onUpdateDrawing}
                onDeleteDrawing={onDeleteDrawing}
                onCreateAlertForDrawing={onCreateAlertForDrawing}
              />
            )}
            <div className="p-3">
              <DrawingList
                symbol={symbol}
                drawings={symbolDrawings}
                alerts={alerts}
                latestPrice={latestPrice}
                now={now}
                selectedDrawingId={selectedDrawingId}
                onSelectDrawing={onSelectDrawing}
                onPickTool={onPickTool}
              />
            </div>
          </>
        ) : (
          <div className="p-3">
            <SymbolAlertList
              symbol={symbol}
              alerts={symbolAlerts}
              onSelectDrawing={onSelectDrawing}
              onEnsureIndicator={onEnsureIndicator}
              onEditAlert={onEditAlert}
              onToggleAlert={onToggleAlert}
              onRebindAlert={onRebindAlert}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
