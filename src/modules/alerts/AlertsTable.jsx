import { History, LineChart, Link2, Pencil, Trash2 } from 'lucide-react';
import {
  ALERT_SOURCE_LABELS,
  ALERT_STATUS_LABELS,
  DRAWING_TYPE_LABELS,
  OPERATOR_LABELS,
} from '@shared/constants.js';
import { formatIndicatorSpec } from '@shared/indicatorMath.js';
import { formatDateTime } from '@utils/chartMath.js';

export function AlertsTable({
  totalCount,
  alerts,
  loading,
  onCreateAlert,
  onToggleAlert,
  onEditAlert,
  onRebindAlert,
  onDeleteAlert,
  onJumpToChart,
  onViewHistory,
}) {
  return (
    <div className="rounded-lg bg-[#12161C] border border-white/[0.08] overflow-x-auto">
      {loading ? (
        <div className="p-6 space-y-3">
          <div className="h-10 rounded bg-white/[0.04] animate-pulse" />
          <div className="h-10 rounded bg-white/[0.04] animate-pulse" />
          <div className="h-10 rounded bg-white/[0.04] animate-pulse" />
        </div>
      ) : alerts.length === 0 ? (
        <div className="py-16 px-6 text-center space-y-3">
          <p className="text-sm font-medium text-[#EAECEF]">
            {totalCount === 0 ? '尚未创建任何警报' : '当前筛选条件下无匹配警报'}
          </p>
          <p className="text-xs text-[#9AA4B2]">
            {totalCount === 0
              ? '可在行情主图绘制水平线或趋势线，或直接基于 MACD / RSI 指标创建条件警报。'
              : '尝试切换状态标签或清空搜索关键词。'}
          </p>
          {totalCount === 0 && (
            <button
              type="button"
              onClick={onCreateAlert}
              className="h-9 px-4 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] text-xs font-semibold"
            >
              新建第一条警报
            </button>
          )}
        </div>
      ) : (
        <table className="w-full text-left border-collapse min-w-[980px]">
          <thead>
            <tr className="border-b border-white/[0.08] text-xs text-[#9AA4B2] whitespace-nowrap">
              <th className="py-3 pl-4 pr-2.5 font-medium">名称</th>
              <th className="py-3 px-2.5 font-medium">交易对 / 周期</th>
              <th className="py-3 px-2.5 font-medium">绑定对象</th>
              <th className="py-3 px-2.5 font-medium">触发条件</th>
              <th className="py-3 px-2.5 font-medium">状态</th>
              <th className="py-3 px-2.5 font-medium">Webhook 目标</th>
              <th className="py-3 px-2.5 font-medium text-right">冷却</th>
              <th className="py-3 px-2.5 font-medium text-right">最近触发</th>
              <th className="py-3 px-2.5 font-medium text-right">创建时间</th>
              <th className="py-3 pl-2.5 pr-4 font-medium text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06] text-xs">
            {alerts.map((a) => {
              const statusColor =
                a.status === 'enabled'
                  ? 'text-[#0ECB81]'
                  : a.status === 'expired'
                    ? 'text-[#9AA4B2]'
                    : 'text-[#F0B90B]';
              return (
                <tr key={a.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="py-3 pl-4 pr-2.5 max-w-[190px]">
                    <p className="font-medium text-[#EAECEF] truncate">{a.name}</p>
                    {a.note && (
                      <p className="text-[11px] text-[#9AA4B2] truncate mt-0.5">{a.note}</p>
                    )}
                    {a.failureCount > 0 && (
                      <p
                        className="text-[11px] text-[#F6465D] truncate mt-0.5 tabular-nums"
                        title={a.lastFailureReason || ''}
                      >
                        推送累计失败 {a.failureCount} 次
                        {a.lastFailureReason ? ` · ${a.lastFailureReason}` : ''}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-2.5 font-mono tabular-nums whitespace-nowrap">
                    <span className="text-[#EAECEF]">{a.symbol}</span>
                    <span className="text-[#76808F] mx-1">/</span>
                    <span className="text-[#9AA4B2]">{a.interval}</span>
                  </td>
                  <td className="py-3 px-2.5 max-w-[165px]">
                    {a.sourceType === 'macd' || a.sourceType === 'rsi' ? (
                      <div>
                        <p
                          className={`font-mono text-xs font-medium truncate ${
                            a.sourceType === 'rsi' ? 'text-[#A78BFA]' : 'text-[#F0B90B]'
                          }`}
                        >
                          {formatIndicatorSpec(a.sourceType, a.indicatorParams)}
                        </p>
                        <p className="text-[11px] text-[#9AA4B2]">
                          {ALERT_SOURCE_LABELS[a.sourceType] ?? a.sourceType.toUpperCase()} 技术指标
                        </p>
                      </div>
                    ) : a.drawingId ? (
                      <div>
                        <p className="text-[#EAECEF] truncate">{a.drawingName}</p>
                        <p className="text-[11px] text-[#9AA4B2]">
                          {DRAWING_TYPE_LABELS[a.drawingType]}
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-[#F6465D]">关联画线已删除</p>
                        <p className="text-[11px] text-[#76808F] truncate">
                          原：{a.drawingName}
                        </p>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-2.5 whitespace-nowrap">
                    <span className="text-[#EAECEF]">{OPERATOR_LABELS[a.operator] ?? a.operator}</span>
                    <span className="text-[#76808F] mx-1">·</span>
                    <span className="text-[#9AA4B2]">
                      {a.barCloseConfirm ? '收线确认' : '实时'}
                    </span>
                  </td>
                  <td className="py-3 px-2.5 whitespace-nowrap">
                    <span className={`font-medium ${statusColor}`}>
                      {ALERT_STATUS_LABELS[a.status]}
                    </span>
                    {a.disabledReason && a.status !== 'enabled' && (
                      <p
                        className="text-[11px] text-[#9AA4B2] mt-0.5 max-w-[120px] truncate"
                        title={a.disabledReason}
                      >
                        {a.disabledReason}
                      </p>
                    )}
                    {a.validUntil && a.status !== 'expired' && (
                      <p className="text-[11px] text-[#76808F] font-mono tabular-nums mt-0.5">
                        至 {formatDateTime(a.validUntil).slice(5)}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-2.5 max-w-[155px]">
                    <p className="text-[#EAECEF] truncate">{a.webhookName}</p>
                    <p className="text-[11px] text-[#9AA4B2] font-mono truncate">
                      {a.webhookUrlMasked}
                    </p>
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                    {a.cooldownSec}s
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                    {a.lastTriggeredAt ? formatDateTime(a.lastTriggeredAt).slice(5) : '—'}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                    {formatDateTime(a.createdAt).slice(5)}
                  </td>
                  <td className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {(a.sourceType === 'drawing' || !a.sourceType) && !a.drawingId ? (
                        <button
                          type="button"
                          onClick={() => onRebindAlert(a)}
                          className="h-8 px-2.5 rounded text-xs font-medium text-[#F0B90B] hover:bg-[#F0B90B]/10 flex items-center gap-1"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>重新绑定</span>
                        </button>
                      ) : a.status !== 'expired' ? (
                        <button
                          type="button"
                          onClick={() => onToggleAlert(a)}
                          aria-label={`${a.status === 'enabled' ? '禁用' : '启用'}警报 ${a.name}`}
                          className="h-8 px-2.5 rounded text-xs font-medium text-[#EAECEF] hover:bg-white/[0.06]"
                        >
                          {a.status === 'enabled' ? '禁用' : '启用'}
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => onJumpToChart(a)}
                        aria-label={`在图表查看 ${a.name}`}
                        title="在主图查看"
                        className="w-8 h-8 rounded text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] inline-flex items-center justify-center"
                      >
                        <LineChart className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditAlert(a)}
                        aria-label={`编辑警报 ${a.name}`}
                        title="编辑"
                        className="w-8 h-8 rounded text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] inline-flex items-center justify-center"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewHistory(a)}
                        aria-label={`查看 ${a.name} 触发历史`}
                        title="触发历史"
                        className="w-8 h-8 rounded text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] inline-flex items-center justify-center"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAlert(a)}
                        aria-label={`删除警报 ${a.name}`}
                        title="永久删除"
                        className="w-8 h-8 rounded text-[#F6465D] hover:bg-[#F6465D]/10 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
