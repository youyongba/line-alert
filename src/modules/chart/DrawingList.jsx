import { computeDrawingLevel, isFutureExtrapolated } from '@shared/alertMath.js';
import { DRAWING_TYPE_LABELS } from '@shared/constants.js';
import { formatPrice } from '@utils/chartMath.js';
import { DRAW_TOOLS } from './DrawingToolbar.jsx';

export function DrawingList({
  symbol,
  drawings,
  alerts,
  latestPrice,
  now,
  selectedDrawingId,
  onSelectDrawing,
  onPickTool,
}) {
  if (drawings.length === 0) {
    return (
      <div className="py-10 px-4 text-center space-y-3">
        <p className="text-sm text-[#EAECEF] font-medium">{symbol} 暂无画线</p>
        <p className="text-xs text-[#9AA4B2] leading-relaxed">
          警报必须绑定到一条画线。请先在主图绘制水平线或趋势线。
        </p>
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onPickTool(DRAW_TOOLS.HORIZONTAL)}
            className="h-9 px-3 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs text-[#EAECEF]"
          >
            画水平线
          </button>
          <button
            type="button"
            onClick={() => onPickTool(DRAW_TOOLS.TRENDLINE)}
            className="h-9 px-3 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-xs font-semibold text-[#0B0E11]"
          >
            画趋势线
          </button>
        </div>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-white/[0.06]">
      {drawings.map((d) => {
        const isSel = d.id === selectedDrawingId;
        const level = computeDrawingLevel(d, now);
        const future = isFutureExtrapolated(d, now);
        const boundCount = alerts.filter((a) => a.drawingId === d.id).length;
        const diffPct =
          latestPrice && latestPrice > 0 ? ((level - latestPrice) / latestPrice) * 100 : null;
        return (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => onSelectDrawing(d.id)}
              className={`w-full px-2.5 py-2.5 text-left rounded-md transition-colors ${
                isSel ? 'bg-white/[0.07]' : 'hover:bg-white/[0.04]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-medium truncate ${isSel ? 'text-[#F0B90B]' : 'text-[#EAECEF]'}`}>
                  {d.name}
                </span>
                <span className="font-mono text-xs tabular-nums text-[#EAECEF] shrink-0">
                  {formatPrice(level)}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#9AA4B2]">
                <span className="truncate">
                  {DRAWING_TYPE_LABELS[d.type]} · {boundCount} 条警报
                  {future ? ' · 未来外推' : ''}
                </span>
                {diffPct !== null && (
                  <span
                    className={`font-mono tabular-nums shrink-0 ${
                      diffPct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                    }`}
                  >
                    {diffPct >= 0 ? '+' : ''}
                    {diffPct.toFixed(2)}%
                  </span>
                )}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
