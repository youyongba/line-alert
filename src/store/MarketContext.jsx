import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_MARKET_STATUS } from '@shared/constants.js';
import { api, ApiError } from '@services/api.js';
import { useRealtime } from './RealtimeContext.jsx';

const MarketContext = createContext(null);

export function MarketProvider({ children }) {
  const { subscribe, onMessage } = useRealtime();

  const [symbol, setSymbol] = useState('BTCUSDT');
  const [interval, setInterval] = useState('15m');
  const [klines, setKlines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [marketStatus, setMarketStatus] = useState(DEFAULT_MARKET_STATUS);
  const [reloadNonce, setReloadNonce] = useState(0);

  const activeSeriesRef = useRef({ symbol, interval });
  activeSeriesRef.current = { symbol, interval };

  useEffect(() => {
    return onMessage((msg) => {
      if (msg.type === 'kline') {
        if (
          msg.symbol === activeSeriesRef.current.symbol &&
          msg.interval === activeSeriesRef.current.interval
        ) {
          setKlines((prev) => {
            if (prev.length === 0) return [msg.kline];
            const last = prev[prev.length - 1];
            if (msg.kline.openTime === last.openTime) {
              const copy = prev.slice();
              copy[copy.length - 1] = msg.kline;
              return copy;
            }
            if (msg.kline.openTime > last.openTime) {
              const copy = prev.slice();
              copy[copy.length - 1] = { ...last, isClosed: true };
              copy.push(msg.kline);
              return copy.length > 1500 ? copy.slice(copy.length - 1500) : copy;
            }
            return prev;
          });
        }
      } else if (msg.type === 'market_status') {
        setMarketStatus(msg.status);
      }
    });
  }, [onMessage]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    subscribe(symbol, interval);
    api
      .getKlines({ symbol, interval, limit: 300 })
      .then((bars) => {
        if (!cancelled) setKlines(bars);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : '加载币安历史 K 线失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, interval, reloadNonce, subscribe]);

  const reloadKlines = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  const loadMoreHistory = useCallback(
    async (oldestOpenTime) => {
      try {
        const older = await api.getKlines({
          symbol,
          interval,
          limit: 250,
          endTime: oldestOpenTime - 1,
        });
        if (older.length === 0) return;
        setKlines((prev) => {
          if (prev.length === 0) return older;
          const first = prev[0].openTime;
          const prefix = older.filter((k) => k.openTime < first);
          return prefix.length > 0 ? [...prefix, ...prev] : prev;
        });
      } catch {
        // Ignore transient scroll-backfill failure
      }
    },
    [symbol, interval],
  );

  const latestKline = klines.length > 0 ? klines[klines.length - 1] : null;

  const value = useMemo(
    () => ({
      symbol,
      setSymbol,
      interval,
      setInterval,
      klines,
      loading,
      error,
      latestKline,
      marketStatus,
      reloadKlines,
      loadMoreHistory,
    }),
    [
      symbol,
      interval,
      klines,
      loading,
      error,
      latestKline,
      marketStatus,
      reloadKlines,
      loadMoreHistory,
    ],
  );

  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>;
}

export function useMarket() {
  const ctx = useContext(MarketContext);
  if (!ctx) throw new Error('useMarket must be used inside MarketProvider');
  return ctx;
}
