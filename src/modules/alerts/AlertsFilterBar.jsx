import { Search } from 'lucide-react';
import { SUPPORTED_INTERVALS } from '@shared/constants.js';
import { STATUS_TABS } from './useAlertsFilter.js';

export function AlertsFilterBar({
  statusFilter,
  onStatusChange,
  symbolFilter,
  onSymbolChange,
  intervalFilter,
  onIntervalChange,
  query,
  onQueryChange,
  uniqueSymbols,
  counts,
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-white/[0.08]">
      <div className="flex items-center gap-1 p-1 rounded-md bg-[#12161C] border border-white/[0.08]">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onStatusChange(tab.id)}
            className={`h-8 px-3 rounded text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
              statusFilter === tab.id
                ? 'bg-[#181D25] text-[#EAECEF]'
                : 'text-[#9AA4B2] hover:text-[#EAECEF]'
            }`}
          >
            {tab.label} {counts[tab.id]}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#76808F] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="搜索警报名称或备注..."
            aria-label="搜索警报"
            className="h-9 w-52 pl-8 pr-3 rounded-md bg-[#12161C] border border-white/[0.1] text-xs text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>

        <select
          value={symbolFilter}
          onChange={(e) => onSymbolChange(e.target.value)}
          aria-label="按交易对筛选"
          className="h-9 px-2.5 rounded-md bg-[#12161C] border border-white/[0.1] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
        >
          <option value="">全部交易对</option>
          {uniqueSymbols.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={intervalFilter}
          onChange={(e) => onIntervalChange(e.target.value)}
          aria-label="按周期筛选"
          className="h-9 px-2.5 rounded-md bg-[#12161C] border border-white/[0.1] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
        >
          <option value="all">全部周期</option>
          {SUPPORTED_INTERVALS.map((itv) => (
            <option key={itv} value={itv}>
              {itv}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
