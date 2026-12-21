import { Pencil } from 'lucide-react';
import { ALERT_STATUS_LABELS, OPERATOR_LABELS } from '@shared/constants.js';
import { formatIndicatorSpec } from '@shared/indicatorMath.js';

export function SymbolAlertList({
  symbol,
  alerts,
  onSelectDrawing,
  onEnsureIndicator,
  onEditAlert,
  onToggleAlert,
  onRebindAlert,
}) {
  if (alerts.length === 0) {
    return (
      <div className="py-10 px-4 text-center space-y-2">
        <p className="text-sm text-[#EAECEF] font-medium">{symbol} 暂无警报</p>
        <p className="text-xs text-[#9AA4B2]">选中画线或在 MACD / RSI 副图点击“警报”即可创建条件警报。</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-white/[0.06]">
      {alerts.map((a) => {
        const isIndicator = a.sourceType === 'macd' || a.sourceType === 'rsi';
        const statusColor =
          a.status === 'enabled'
            ? 'text-[#0ECB81]'
            : a.status === 'expired'
              ? 'text-[#9AA4B2]'
              : 'text-[#F0B90B]';
        return (
          <li key={a.id} className="py-2.5 px-1 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (isIndicator) {
                    onEnsureIndicator?.(a.sourceType);
                  } else if (a.drawingId) {
                    onSelectDrawing(a.drawingId);
                  }
                }}
                className="text-left min-w-0"
              >
                <p className="text-xs font-medium text-[#EAECEF] truncate hover:text-[#F0B90B]">
                  {a.name}
                </p>
                <p className="text-[11px] text-[#9AA4B2] mt-0.5 truncate">
                  {a.interval} · {OPERATOR_LABELS[a.operator] ?? a.operator}
                  {a.barCloseConfirm ? ' · 收线确认' : ' · 实时'} ·{' '}
                  <span className={statusColor}>{ALERT_STATUS_LABELS[a.status]}</span>
                </p>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onEditAlert(a)}
                  aria-label={`编辑警报 ${a.name}`}
                  className="w-7 h-7 rounded text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {isIndicator ? (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={`font-mono truncate ${
                    a.sourceType === 'rsi' ? 'text-[#A78BFA]' : 'text-[#F0B90B]'
                  }`}
                >
                  {formatIndicatorSpec(a.sourceType, a.indicatorParams)}
                </span>
                {a.status !== 'expired' && (
                  <button
                    type="button"
                    onClick={() => onToggleAlert(a)}
                    className="text-[#EAECEF] hover:text-[#F0B90B] shrink-0"
                  >
                    {a.status === 'enabled' ? '禁用' : '启用'}
                  </button>
                )}
              </div>
            ) : !a.drawingId ? (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#F6465D] truncate">{a.disabledReason || '关联画线已删除'}</span>
                <button
                  type="button"
                  onClick={() => onRebindAlert(a)}
                  className="text-[#F0B90B] hover:underline shrink-0"
                >
                  重新绑定
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#9AA4B2]">
                <span className="truncate">{a.drawingName}</span>
                {a.status !== 'expired' && (
                  <button
                    type="button"
                    onClick={() => onToggleAlert(a)}
                    className="text-[#EAECEF] hover:text-[#F0B90B] shrink-0"
                  >
                    {a.status === 'enabled' ? '禁用' : '启用'}
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
