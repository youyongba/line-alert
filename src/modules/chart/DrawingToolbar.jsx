import { Magnet, Minus, MousePointer2, RotateCcw, Trash2, TrendingUp } from 'lucide-react';

export const DRAW_TOOLS = Object.freeze({
  SELECT: 'select',
  HORIZONTAL: 'horizontal',
  TRENDLINE: 'trendline',
});

export function DrawingToolbar({
  tool,
  onToolChange,
  magnet,
  onToggleMagnet,
  onResetView,
  hasSelection,
  onDeleteSelected,
}) {
  const btnBase =
    'w-10 h-10 rounded-md flex items-center justify-center transition-colors shrink-0';

  return (
    <aside
      aria-label="画线工具栏"
      className="w-12 shrink-0 bg-[#12161C] border-r border-white/[0.08] py-2 flex flex-col items-center gap-1"
    >
      <button
        type="button"
        onClick={() => onToolChange(DRAW_TOOLS.SELECT)}
        aria-pressed={tool === DRAW_TOOLS.SELECT}
        aria-label="选择与平移画布"
        title="选择与平移 (Esc)"
        className={`${btnBase} ${
          tool === DRAW_TOOLS.SELECT
            ? 'bg-[#181D25] text-[#F0B90B]'
            : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.05]'
        }`}
      >
        <MousePointer2 className="w-4 h-4" />
      </button>

      <button
        type="button"
        onClick={() => onToolChange(DRAW_TOOLS.HORIZONTAL)}
        aria-pressed={tool === DRAW_TOOLS.HORIZONTAL}
        aria-label="绘制水平线"
        title="水平线（横线，两点确定起止范围）"
        className={`${btnBase} ${
          tool === DRAW_TOOLS.HORIZONTAL
            ? 'bg-[#181D25] text-[#F0B90B]'
            : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.05]'
        }`}
      >
        <Minus className="w-4 h-4" />
      </button>

      <button
        type="button"
        onClick={() => onToolChange(DRAW_TOOLS.TRENDLINE)}
        aria-pressed={tool === DRAW_TOOLS.TRENDLINE}
        aria-label="绘制趋势线"
        title="趋势线（斜线，动态线性插值）"
        className={`${btnBase} ${
          tool === DRAW_TOOLS.TRENDLINE
            ? 'bg-[#181D25] text-[#F0B90B]'
            : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.05]'
        }`}
      >
        <TrendingUp className="w-4 h-4" />
      </button>

      <span aria-hidden="true" className="w-6 h-px bg-white/[0.08] my-1" />

      <button
        type="button"
        onClick={onToggleMagnet}
        aria-pressed={magnet}
        aria-label={magnet ? '关闭 K 线磁吸' : '开启 K 线磁吸'}
        title="磁吸到最近 K 线高低价"
        className={`${btnBase} ${
          magnet
            ? 'bg-[#181D25] text-[#38BDF8]'
            : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.05]'
        }`}
      >
        <Magnet className="w-4 h-4" />
      </button>

      <button
        type="button"
        onClick={onResetView}
        aria-label="重置图表视图"
        title="重置缩放与位置"
        className={`${btnBase} text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.05]`}
      >
        <RotateCcw className="w-4 h-4" />
      </button>

      <div className="mt-auto">
        <button
          type="button"
          onClick={onDeleteSelected}
          disabled={!hasSelection}
          aria-label="删除选中画线"
          title="删除选中画线（关联警报将自动禁用而非删除）"
          className={`${btnBase} ${
            hasSelection
              ? 'text-[#F6465D] hover:bg-[#F6465D]/10'
              : 'text-[#76808F]/40'
          }`}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}
