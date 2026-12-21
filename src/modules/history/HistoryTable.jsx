import { Fragment } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { DELIVERY_STATUS_LABELS, OPERATOR_LABELS } from '@shared/constants.js';
import { formatMacdValue, formatRsiValue } from '@shared/indicatorMath.js';
import { formatDateTime, formatPrice } from '@utils/chartMath.js';

export function HistoryTable({ records, loading, expandedId, onToggleExpand }) {
  return (
    <div className="rounded-lg bg-[#12161C] border border-white/[0.08] overflow-x-auto">
      {loading ? (
        <div className="p-6 space-y-3">
          <div className="h-10 rounded bg-white/[0.04] animate-pulse" />
          <div className="h-10 rounded bg-white/[0.04] animate-pulse" />
        </div>
      ) : records.length === 0 ? (
        <div className="py-16 px-6 text-center space-y-2">
          <p className="text-sm font-medium text-[#EAECEF]">暂无触发记录</p>
          <p className="text-xs text-[#9AA4B2]">
            当价格满足警报条件时，触发与投递结果将实时记录在此。
          </p>
        </div>
      ) : (
        <table className="w-full text-left border-collapse min-w-[960px]">
          <thead>
            <tr className="border-b border-white/[0.08] text-xs text-[#9AA4B2] whitespace-nowrap">
              <th className="py-3 px-4 font-medium">触发时间</th>
              <th className="py-3 px-3 font-medium">警报 / 交易对</th>
              <th className="py-3 px-3 font-medium">方式</th>
              <th className="py-3 px-3 font-medium text-right">触发价格</th>
              <th className="py-3 px-3 font-medium text-right">触发水平</th>
              <th className="py-3 px-3 font-medium">投递状态</th>
              <th className="py-3 px-3 font-medium text-right">HTTP / 重试</th>
              <th className="py-3 px-3 font-medium">说明 / 原因</th>
              <th className="py-3 px-4 font-medium text-right">Payload</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06] text-xs">
            {records.map((r) => {
              const isExp = expandedId === r.id;
              const statusColor =
                r.deliveryStatus === 'success'
                  ? 'text-[#0ECB81]'
                  : r.deliveryStatus === 'failed'
                    ? 'text-[#F6465D]'
                    : r.deliveryStatus === 'suppressed'
                      ? 'text-[#9AA4B2]'
                      : 'text-[#F0B90B]';
              return (
                <Fragment key={r.id}>
                  <tr className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4 font-mono tabular-nums text-[#EAECEF] whitespace-nowrap">
                      {formatDateTime(r.triggeredAt, true)}
                    </td>
                    <td className="py-3 px-3 max-w-[220px]">
                      <p className="text-[#EAECEF] truncate">{r.alertName}</p>
                      <p className="text-[11px] font-mono text-[#9AA4B2]">
                        {r.symbol} / {r.interval} · {OPERATOR_LABELS[r.operator] ?? r.operator}
                      </p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-[#9AA4B2]">
                      {r.barCloseConfirmed ? '收线确认' : '实时触达'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#EAECEF] whitespace-nowrap">
                      {formatPrice(r.triggerPrice)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                      {r.payload?.indicator?.type === 'macd'
                        ? `DIF ${formatMacdValue(r.payload.indicator.dif)} / DEA ${formatMacdValue(r.payload.indicator.dea)}`
                        : r.payload?.indicator?.type === 'rsi'
                          ? `RSI ${formatRsiValue(r.payload.indicator.rsi)} / ${r.payload.indicator.threshold}`
                          : formatPrice(r.triggerLevel)}
                    </td>
                    <td className={`py-3 px-3 font-medium whitespace-nowrap ${statusColor}`}>
                      {DELIVERY_STATUS_LABELS[r.deliveryStatus]}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                      {r.suppressed ? '—' : `${r.httpStatus ?? '—'} · ${r.retryCount}次`}
                    </td>
                    <td className="py-3 px-3 max-w-[240px] text-[#9AA4B2]">
                      <span className="truncate block" title={r.suppressReason || r.errorMessage || ''}>
                        {r.suppressed
                          ? r.suppressReason || '冷却窗口内抑制'
                          : r.errorMessage || (r.deliveryStatus === 'success' ? '已送达' : '—')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onToggleExpand(r.id)}
                        aria-expanded={isExp}
                        aria-label={isExp ? '收起 Payload 详情' : '展开 Payload 详情'}
                        className="h-7 px-2 rounded text-xs text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] inline-flex items-center gap-1"
                      >
                        <span>{isExp ? '收起' : '查看'}</span>
                        {isExp ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </td>
                  </tr>
                  {isExp && (
                    <tr className="bg-[#0B0E11]">
                      <td colSpan={9} className="p-4">
                        <pre className="text-[11px] font-mono text-[#EAECEF] overflow-x-auto leading-relaxed">
                          {JSON.stringify(r.payload, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
