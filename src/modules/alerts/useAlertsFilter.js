import { useMemo, useState } from 'react';
import { formatIndicatorSpec } from '@shared/indicatorMath.js';

export const STATUS_TABS = [
  { id: 'all', label: '全部' },
  { id: 'enabled', label: '运行中' },
  { id: 'disabled', label: '已禁用' },
  { id: 'expired', label: '已过期' },
];

export function useAlertsFilter(alerts) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [symbolFilter, setSymbolFilter] = useState('');
  const [intervalFilter, setIntervalFilter] = useState('all');
  const [query, setQuery] = useState('');

  const uniqueSymbols = useMemo(
    () => Array.from(new Set(alerts.map((a) => a.symbol))).sort(),
    [alerts],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return alerts.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (symbolFilter && a.symbol !== symbolFilter) return false;
      if (intervalFilter !== 'all' && a.interval !== intervalFilter) return false;
      if (q) {
        const indText =
          a.sourceType === 'macd' || a.sourceType === 'rsi'
            ? formatIndicatorSpec(a.sourceType, a.indicatorParams)
            : '';
        const hay = `${a.name} ${a.symbol} ${a.drawingName ?? ''} ${indText} ${a.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [alerts, statusFilter, symbolFilter, intervalFilter, query]);

  const counts = useMemo(() => {
    const map = { all: alerts.length, enabled: 0, disabled: 0, expired: 0 };
    for (const a of alerts) {
      if (Object.prototype.hasOwnProperty.call(map, a.status)) {
        map[a.status] += 1;
      }
    }
    return map;
  }, [alerts]);

  return {
    statusFilter,
    setStatusFilter,
    symbolFilter,
    setSymbolFilter,
    intervalFilter,
    setIntervalFilter,
    query,
    setQuery,
    uniqueSymbols,
    filtered,
    counts,
  };
}
