import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { BASE_NETWORK, PAYMENT_STATUS_LABELS } from '@shared/constants.js';
import { formatCountdownMmSs, normalizeTxHash, shortHex } from '@shared/billingMath.js';
import { formatDateTime } from '@utils/chartMath.js';
import { copyText } from './walletClient.js';

const FILTER_TABS = [
  { id: 'all', label: '全部' },
  { id: 'pending', label: '待支付' },
  { id: 'confirmed', label: '已确认' },
  { id: 'expired', label: '已过期' },
  { id: 'cancelled', label: '已取消' },
];

function statusClass(status) {
  if (status === 'confirmed') return 'text-[#0ECB81] font-medium';
  if (status === 'pending') return 'text-[#F0B90B] font-medium';
  return 'text-[#76808F]';
}

export function OrderManagementTable({
  orders = [],
  loading = false,
  selectedPendingOrderId = null,
  busyOrderId = null,
  clearingInactive = false,
  onSelectPendingOrder,
  onCancelOrder,
  onRequestDeleteOrder,
  onRequestClearInactive,
  onNotify,
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState(null);

  const counts = useMemo(() => {
    const map = { all: orders.length, pending: 0, confirmed: 0, expired: 0, cancelled: 0 };
    for (const order of orders) {
      if (order.status in map) {
        map[order.status] += 1;
      }
    }
    return map;
  }, [orders]);

  const inactiveCount = counts.cancelled + counts.expired;

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.planName.toLowerCase().includes(q) ||
        order.expectedAmountDisplay.toLowerCase().includes(q) ||
        (order.txHash && order.txHash.toLowerCase().includes(q)) ||
        (order.confirmedFrom && order.confirmedFrom.toLowerCase().includes(q)) ||
        (order.payerAddress && order.payerAddress.toLowerCase().includes(q))
      );
    });
  }, [orders, statusFilter, searchQuery]);

  async function handleCopy(key, text, label) {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
      onNotify?.(`已复制${label}`);
    } else {
      onNotify?.('复制失败，请手动选中复制', 'error');
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold text-[#EAECEF]">支付订单列表</h2>
          <span className="text-xs font-mono tabular-nums text-[#76808F]">
            共 {orders.length} 笔
          </span>
        </div>

        {inactiveCount > 0 && onRequestClearInactive && (
          <button
            type="button"
            disabled={clearingInactive}
            onClick={onRequestClearInactive}
            className="h-8 px-3 rounded-md bg-[#181D25] hover:bg-[#F6465D]/10 border border-white/[0.12] hover:border-[#F6465D]/40 text-xs font-medium text-[#9AA4B2] hover:text-[#F6465D] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>
              {clearingInactive
                ? '清理中...'
                : `清理已取消 / 已过期（${inactiveCount}）`}
            </span>
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="订单状态筛选">
          {FILTER_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            const count = counts[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.id)}
                className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#1E242E] text-[#EAECEF] border border-[#F0B90B]/60'
                    : 'bg-[#12161C] text-[#9AA4B2] hover:text-[#EAECEF] border border-white/[0.08]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums text-[11px] text-[#76808F]">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            aria-hidden="true"
            className="w-3.5 h-3.5 text-[#76808F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="搜索支付订单"
            placeholder="搜索订单号 / Tx Hash / 地址..."
            className="w-full h-8 pl-8 pr-3 rounded-md bg-[#12161C] border border-white/[0.10] text-xs text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>
      </div>

      <div className="rounded-lg bg-[#12161C] border border-white/[0.08] overflow-x-auto">
        {loading && orders.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#9AA4B2]">正在加载支付订单...</div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#9AA4B2]">
            {orders.length === 0
              ? '暂无 USDC 支付订单，请在上方选择套餐并创建订单。'
              : '当前筛选条件下没有匹配的支付订单。'}
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[880px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs text-[#9AA4B2] whitespace-nowrap">
                <th className="py-2.5 px-4 font-medium">创建时间 / 订单号</th>
                <th className="py-2.5 px-3 font-medium">套餐</th>
                <th className="py-2.5 px-3 font-medium text-right">精确金额 (USDC)</th>
                <th className="py-2.5 px-3 font-medium">付款地址</th>
                <th className="py-2.5 px-3 font-medium">状态</th>
                <th className="py-2.5 px-3 font-medium">授权有效期至</th>
                <th className="py-2.5 px-3 font-medium">链上交易</th>
                <th className="py-2.5 px-4 font-medium text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {filteredOrders.map((order) => {
                const nowMs = Date.now();
                const isPendingActive = order.status === 'pending' && order.expiresAt > nowMs;
                const isFocused = isPendingActive && selectedPendingOrderId === order.id;
                const isBusy = busyOrderId === order.id;
                const safeHash = order.txHash ? normalizeTxHash(order.txHash) : null;
                const txUrl = safeHash ? `${BASE_NETWORK.explorerUrl}/tx/${safeHash}` : null;
                const addressDisplay = order.confirmedFrom || order.payerAddress;

                return (
                  <tr
                    key={order.id}
                    className={
                      isFocused ? 'bg-[#F0B90B]/[0.04]' : 'hover:bg-white/[0.02]'
                    }
                  >
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-[#EAECEF]">
                        {formatDateTime(order.createdAt)}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono text-[#76808F]">
                        <span>{shortHex(order.id, 10, 6)}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(`id:${order.id}`, order.id, '订单号')}
                          aria-label={`复制订单号 ${order.id}`}
                          className="text-[#76808F] hover:text-[#EAECEF]"
                        >
                          {copiedKey === `id:${order.id}` ? (
                            <Check className="w-3 h-3 text-[#0ECB81]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-[#EAECEF] whitespace-nowrap">
                      {order.planName}
                    </td>

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        <span className="font-mono tabular-nums text-[#EAECEF]">
                          {order.expectedAmountDisplay}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              `amt:${order.id}`,
                              order.expectedAmountDisplay,
                              '精确金额',
                            )
                          }
                          aria-label={`复制订单 ${order.id} 金额`}
                          className="text-[#76808F] hover:text-[#EAECEF]"
                        >
                          {copiedKey === `amt:${order.id}` ? (
                            <Check className="w-3 h-3 text-[#0ECB81]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 font-mono text-[#9AA4B2] whitespace-nowrap">
                      {addressDisplay ? shortHex(addressDisplay, 6, 4) : '任意地址'}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={statusClass(order.status)}>
                        {PAYMENT_STATUS_LABELS[order.status] || order.status}
                      </span>
                      {isPendingActive && (
                        <span className="block text-[11px] font-mono tabular-nums text-[#9AA4B2] mt-0.5">
                          剩余 {formatCountdownMmSs(order.expiresAt, nowMs)}
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#9AA4B2] whitespace-nowrap">
                      {order.grantedUntil ? formatDateTime(order.grantedUntil) : '—'}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap">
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

                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        {isPendingActive && onSelectPendingOrder && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onSelectPendingOrder(order)}
                            aria-label={`选择订单 ${order.id} 进行支付或核验`}
                            className={`h-7 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1 transition-colors disabled:opacity-50 ${
                              isFocused
                                ? 'bg-[#F0B90B]/15 text-[#F0B90B] border border-[#F0B90B]/40'
                                : 'bg-[#181D25] hover:bg-[#1E242E] text-[#EAECEF] border border-white/[0.12]'
                            }`}
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>{isFocused ? '当前核验中' : '去支付'}</span>
                          </button>
                        )}
                        {order.status === 'pending' && onCancelOrder && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onCancelOrder(order)}
                            aria-label={`取消订单 ${order.id}`}
                            className="h-7 px-2.5 rounded bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs text-[#9AA4B2] hover:text-[#EAECEF] inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>{isBusy ? '处理中...' : '取消订单'}</span>
                          </button>
                        )}
                        {order.status !== 'pending' && onRequestDeleteOrder && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onRequestDeleteOrder(order)}
                            aria-label={`删除订单 ${order.id}`}
                            className="h-7 px-2.5 rounded bg-[#181D25] hover:bg-[#F6465D]/10 border border-white/[0.12] hover:border-[#F6465D]/40 text-xs text-[#9AA4B2] hover:text-[#F6465D] inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{isBusy ? '删除中...' : '删除'}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
