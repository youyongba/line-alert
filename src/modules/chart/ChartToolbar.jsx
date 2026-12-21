import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { api } from '@services/api.js';
import {
  DEFAULT_SYMBOLS,
  QUICK_INTERVALS,
  SUPPORTED_INTERVALS,
} from '@shared/constants.js';
import { formatPrice, formatVolume } from '@utils/chartMath.js';

const EXTRA_INTERVALS = SUPPORTED_INTERVALS.filter((i) => !QUICK_INTERVALS.includes(i));

export function ChartToolbar({
  symbol,
  interval,
  onSymbolChange,
  onIntervalChange,
  displayKline,
  marketStatus,
  indicators,
  onToggleIndicator,
}) {
  const [symOpen, setSymOpen] = useState(false);
  const [moreItvOpen, setMoreItvOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(DEFAULT_SYMBOLS);
  const [searching, setSearching] = useState(false);
  const symRef = useRef(null);
  const itvRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (!symOpen) return;
    setTimeout(() => searchInputRef.current?.focus(), 20);
    const onDoc = (e) => {
      if (symRef.current && !symRef.current.contains(e.target)) setSymOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [symOpen]);

  useEffect(() => {
    if (!moreItvOpen) return;
    const onDoc = (e) => {
      if (itvRef.current && !itvRef.current.contains(e.target)) setMoreItvOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [moreItvOpen]);

  useEffect(() => {
    if (!symOpen) return;
    const timer = window.setTimeout(() => {
      setSearching(true);
      api
        .searchSymbols(query)
        .then(setResults)
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [query, symOpen]);

  const isUp = displayKline ? displayKline.close >= displayKline.open : true;
  const changePct =
    displayKline && displayKline.open > 0
      ? ((displayKline.close - displayKline.open) / displayKline.open) * 100
      : null;

  const isExtraSelected = EXTRA_INTERVALS.includes(interval);

  const statusText =
    marketStatus.state === 'connected'
      ? '实时推送'
      : marketStatus.state === 'reconnecting'
        ? '重连中'
        : marketStatus.state === 'connecting'
          ? '连接中'
          : '未连接';
  const statusColor =
    marketStatus.state === 'connected'
      ? 'text-[#0ECB81]'
      : marketStatus.state === 'disconnected'
        ? 'text-[#9AA4B2]'
        : 'text-[#F0B90B]';
  const dotColor =
    marketStatus.state === 'connected'
      ? 'bg-[#0ECB81]'
      : marketStatus.state === 'disconnected'
        ? 'bg-[#76808F]'
        : 'bg-[#F0B90B]';

  return (
    <div className="min-h-12 shrink-0 bg-[#12161C] border-b border-white/[0.08] px-3 md:px-4 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
      <div className="flex items-center gap-3 min-w-0 flex-wrap">
        {/* Symbol selector */}
        <div ref={symRef} className="relative">
          <button
            type="button"
            onClick={() => setSymOpen((v) => !v)}
            aria-expanded={symOpen}
            aria-label={`选择交易对，当前 ${symbol}`}
            className="h-9 px-2.5 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.08] flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <span className="font-mono text-sm font-semibold text-[#EAECEF]">{symbol}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#9AA4B2]" />
          </button>

          {symOpen && (
            <div className="absolute left-0 mt-1.5 w-64 rounded-lg bg-[#181D25] border border-white/[0.12] shadow-xl z-40 overflow-hidden">
              <div className="p-2 border-b border-white/[0.08]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#76808F] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜索 USDT 现货交易对..."
                    aria-label="搜索交易对"
                    className="w-full h-8 pl-8 pr-2.5 rounded bg-[#0B0E11] border border-white/[0.1] text-xs text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
                  />
                </div>
              </div>
              <ul className="max-h-64 overflow-y-auto py-1" role="listbox" aria-label="交易对列表">
                {searching && results.length === 0 ? (
                  <li className="px-3 py-4 text-xs text-[#9AA4B2] text-center">搜索中...</li>
                ) : results.length === 0 ? (
                  <li className="px-3 py-4 text-xs text-[#9AA4B2] text-center">未找到匹配的交易对</li>
                ) : (
                  results.map((item) => (
                    <li key={item.symbol}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={item.symbol === symbol}
                        onClick={() => {
                          onSymbolChange(item.symbol);
                          setSymOpen(false);
                          setQuery('');
                        }}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-white/[0.05] transition-colors ${
                          item.symbol === symbol ? 'text-[#F0B90B] bg-white/[0.03]' : 'text-[#EAECEF]'
                        }`}
                      >
                        <span className="font-mono font-medium">
                          {item.baseAsset}
                          <span className="text-[#76808F]">/{item.quoteAsset}</span>
                        </span>
                        <span className="text-[11px] text-[#76808F]">现货</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}
        </div>

        <span aria-hidden="true" className="hidden sm:block h-5 w-px bg-white/[0.08]" />

        {/* Interval segmented buttons */}
        <div className="flex items-center gap-0.5" role="group" aria-label="时间周期">
          {QUICK_INTERVALS.map((itv) => (
            <button
              key={itv}
              type="button"
              onClick={() => onIntervalChange(itv)}
              aria-pressed={interval === itv}
              className={`h-8 px-2 rounded text-xs font-mono whitespace-nowrap shrink-0 transition-colors ${
                interval === itv
                  ? 'bg-[#181D25] text-[#F0B90B] font-semibold'
                  : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.04]'
              }`}
            >
              {itv}
            </button>
          ))}

          <div ref={itvRef} className="relative">
            <button
              type="button"
              onClick={() => setMoreItvOpen((v) => !v)}
              aria-expanded={moreItvOpen}
              aria-label="更多时间周期"
              className={`h-8 px-2 rounded text-xs font-mono whitespace-nowrap shrink-0 flex items-center gap-0.5 transition-colors ${
                isExtraSelected
                  ? 'bg-[#181D25] text-[#F0B90B] font-semibold'
                  : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.04]'
              }`}
            >
              <span>{isExtraSelected ? interval : '更多'}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {moreItvOpen && (
              <div className="absolute left-0 mt-1.5 w-36 p-1.5 rounded-lg bg-[#181D25] border border-white/[0.12] grid grid-cols-2 gap-1 shadow-xl z-40">
                {EXTRA_INTERVALS.map((itv) => (
                  <button
                    key={itv}
                    type="button"
                    onClick={() => {
                      onIntervalChange(itv);
                      setMoreItvOpen(false);
                    }}
                    className={`h-8 rounded text-xs font-mono transition-colors ${
                      interval === itv
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B] font-semibold'
                        : 'text-[#EAECEF] hover:bg-white/[0.06]'
                    }`}
                  >
                    {itv}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Indicator toggles */}
        {indicators && onToggleIndicator && (
          <div
            className="flex items-center gap-0.5 pl-2 border-l border-white/[0.08]"
            role="group"
            aria-label="副图指标"
          >
            <button
              type="button"
              onClick={() => onToggleIndicator('macd')}
              aria-pressed={indicators.macd.enabled}
              className={`h-8 px-2 rounded text-xs font-mono whitespace-nowrap shrink-0 transition-colors ${
                indicators.macd.enabled
                  ? 'bg-[#181D25] text-[#F0B90B] font-semibold'
                  : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.04]'
              }`}
            >
              MACD
            </button>
            <button
              type="button"
              onClick={() => onToggleIndicator('rsi')}
              aria-pressed={indicators.rsi.enabled}
              className={`h-8 px-2 rounded text-xs font-mono whitespace-nowrap shrink-0 transition-colors ${
                indicators.rsi.enabled
                  ? 'bg-[#181D25] text-[#A78BFA] font-semibold'
                  : 'text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.04]'
              }`}
            >
              RSI
            </button>
          </div>
        )}

        {/* OHLCV readout */}
        {displayKline && (
          <div className="hidden lg:flex items-center gap-3 pl-2 border-l border-white/[0.08] font-mono text-xs tabular-nums">
            <span className={`font-semibold text-sm ${isUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              {formatPrice(displayKline.close)}
            </span>
            <span className="text-[#9AA4B2]">
              开 <span className="text-[#EAECEF]">{formatPrice(displayKline.open)}</span>
            </span>
            <span className="text-[#9AA4B2]">
              高 <span className="text-[#EAECEF]">{formatPrice(displayKline.high)}</span>
            </span>
            <span className="text-[#9AA4B2]">
              低 <span className="text-[#EAECEF]">{formatPrice(displayKline.low)}</span>
            </span>
            <span className="text-[#9AA4B2]">
              量 <span className="text-[#EAECEF]">{formatVolume(displayKline.volume)}</span>
            </span>
            {changePct !== null && (
              <span className={isUp ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                {changePct >= 0 ? '+' : ''}
                {changePct.toFixed(2)}%
              </span>
            )}
          </div>
        )}
      </div>

      {/* Live Binance WS stream status */}
      <div
        className="flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0"
        title={`币安 WebSocket 连接：${statusText}（${marketStatus.subscribedStreams} 路订阅 / ${marketStatus.shardCount} 分片）`}
      >
        <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
        <span className={statusColor}>{statusText}</span>
        {displayKline && (
          <span className="lg:hidden font-mono text-xs font-semibold tabular-nums text-[#EAECEF] ml-1.5">
            {formatPrice(displayKline.close)}
          </span>
        )}
      </div>
    </div>
  );
}
