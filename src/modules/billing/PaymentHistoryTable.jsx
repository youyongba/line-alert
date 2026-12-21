import { ExternalLink } from 'lucide-react';
import { BASE_NETWORK, PAYMENT_STATUS_LABELS } from '@shared/constants.js';
import { normalizeTxHash, shortHex } from '@shared/billingMath.js';
import { formatDateTime } from '@utils/chartMath.js';

function statusClass(status) {
  if (status === 'confirmed') return 'text-[#0ECB81] font-medium';
  if (status === 'pending') return 'text-[#F0B90B] font-medium';
  return 'text-[#76808F]';
}

export function PaymentHistoryTable({ orders }) {
  if (!Array.isArray(orders) || orders.length === 0) return null;

  return (
    <div className="space-y-2.5">
      <h3 className="text-xs font-medium text-[#9AA4B2]">支付订单记录</h3>
      <div className="rounded-lg bg-[#12161C] border border-white/[0.08] overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[720px]">
          <thead>
            <tr className="border-b border-white/[0.08] text-xs text-[#9AA4B2] whitespace-nowrap">
              <th className="py-2.5 px-4 font-medium">创建时间</th>
              <th className="py-2.5 px-3 font-medium">套餐</th>
              <th className="py-2.5 px-3 font-medium text-right">精确金额 (USDC)</th>
              <th className="py-2.5 px-3 font-medium">状态</th>
              <th className="py-2.5 px-3 font-medium">授权有效期至</th>
              <th className="py-2.5 px-4 font-medium text-right">链上交易</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06] text-xs">
            {orders.map((order) => {
              const safeHash = order.txHash ? normalizeTxHash(order.txHash) : null;
              const txUrl = safeHash ? `${BASE_NETWORK.explorerUrl}/tx/${safeHash}` : null;
              return (
                <tr key={order.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                    {formatDateTime(order.createdAt)}
                  </td>
                  <td className="py-2.5 px-3 text-[#EAECEF] whitespace-nowrap">
                    {order.planName}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-[#EAECEF] text-right whitespace-nowrap">
                    {order.expectedAmountDisplay}
                  </td>
                  <td className={`py-2.5 px-3 whitespace-nowrap ${statusClass(order.status)}`}>
                    {PAYMENT_STATUS_LABELS[order.status] || order.status}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                    {order.grantedUntil ? formatDateTime(order.grantedUntil) : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    {txUrl ? (
                      <a
                        href={txUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                      >
                        <span>{shortHex(safeHash, 8, 6)}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span className="text-[#76808F]">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
