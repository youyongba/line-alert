import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  DEFAULT_MACD_PARAMS,
  DEFAULT_RSI_PARAMS,
  normalizeMacdParams,
  normalizeRsiParams,
} from '@shared/indicatorMath.js';

export function IndicatorSettingsModal({
  indicatorType,
  params,
  onSave,
  onClose,
}) {
  const [fast, setFast] = useState(String(params?.fast ?? DEFAULT_MACD_PARAMS.fast));
  const [slow, setSlow] = useState(String(params?.slow ?? DEFAULT_MACD_PARAMS.slow));
  const [signal, setSignal] = useState(String(params?.signal ?? DEFAULT_MACD_PARAMS.signal));
  const [period, setPeriod] = useState(String(params?.period ?? DEFAULT_RSI_PARAMS.period));
  const [overbought, setOverbought] = useState(String(params?.overbought ?? DEFAULT_RSI_PARAMS.overbought));
  const [oversold, setOversold] = useState(String(params?.oversold ?? DEFAULT_RSI_PARAMS.oversold));
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!indicatorType) return;
    setError(null);
    if (indicatorType === 'macd') {
      setFast(String(params?.fast ?? DEFAULT_MACD_PARAMS.fast));
      setSlow(String(params?.slow ?? DEFAULT_MACD_PARAMS.slow));
      setSignal(String(params?.signal ?? DEFAULT_MACD_PARAMS.signal));
    } else if (indicatorType === 'rsi') {
      setPeriod(String(params?.period ?? DEFAULT_RSI_PARAMS.period));
      setOverbought(String(params?.overbought ?? DEFAULT_RSI_PARAMS.overbought));
      setOversold(String(params?.oversold ?? DEFAULT_RSI_PARAMS.oversold));
    }
  }, [indicatorType, params]);

  useEffect(() => {
    if (!indicatorType) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [indicatorType, onClose]);

  if (!indicatorType) return null;

  function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (indicatorType === 'macd') {
      const f = Number(fast);
      const s = Number(slow);
      const sig = Number(signal);
      if (!Number.isFinite(f) || !Number.isFinite(s) || !Number.isFinite(sig)) {
        setError('请输入有效的数字参数');
        return;
      }
      if (f >= s) {
        setError('快线周期（Fast）必须小于慢线周期（Slow）');
        return;
      }
      onSave('macd', normalizeMacdParams({ fast: f, slow: s, signal: sig }));
    } else {
      const p = Number(period);
      const ob = Number(overbought);
      const os = Number(oversold);
      if (!Number.isFinite(p) || !Number.isFinite(ob) || !Number.isFinite(os)) {
        setError('请输入有效的数字参数');
        return;
      }
      if (os >= ob) {
        setError('超卖参考线必须小于超买参考线');
        return;
      }
      onSave('rsi', normalizeRsiParams({ period: p, overbought: ob, oversold: os, threshold: ob }));
    }
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ind-settings-title"
    >
      <div className="w-full max-w-sm rounded-lg bg-[#12161C] border border-white/[0.12] overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <h2 id="ind-settings-title" className="text-sm font-semibold text-[#EAECEF]">
            {indicatorType === 'macd' ? 'MACD 参数设置' : 'RSI 参数设置'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭指标设置"
            className="w-7 h-7 rounded text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3" noValidate>
          {indicatorType === 'macd' ? (
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="ind-macd-fast" className="block text-[11px] text-[#9AA4B2] mb-1">
                  快线 (Fast)
                </label>
                <input
                  id="ind-macd-fast"
                  type="number"
                  min={2}
                  max={100}
                  value={fast}
                  onChange={(e) => setFast(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ind-macd-slow" className="block text-[11px] text-[#9AA4B2] mb-1">
                  慢线 (Slow)
                </label>
                <input
                  id="ind-macd-slow"
                  type="number"
                  min={3}
                  max={200}
                  value={slow}
                  onChange={(e) => setSlow(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ind-macd-signal" className="block text-[11px] text-[#9AA4B2] mb-1">
                  信号线 (Signal)
                </label>
                <input
                  id="ind-macd-signal"
                  type="number"
                  min={2}
                  max={100}
                  value={signal}
                  onChange={(e) => setSignal(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="ind-rsi-period" className="block text-[11px] text-[#9AA4B2] mb-1">
                  周期 (Period)
                </label>
                <input
                  id="ind-rsi-period"
                  type="number"
                  min={2}
                  max={100}
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ind-rsi-ob" className="block text-[11px] text-[#9AA4B2] mb-1">
                  超买参考线
                </label>
                <input
                  id="ind-rsi-ob"
                  type="number"
                  min={5}
                  max={99}
                  value={overbought}
                  onChange={(e) => setOverbought(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ind-rsi-os" className="block text-[11px] text-[#9AA4B2] mb-1">
                  超卖参考线
                </label>
                <input
                  id="ind-rsi-os"
                  type="number"
                  min={1}
                  max={95}
                  value={oversold}
                  onChange={(e) => setOversold(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-[#F6465D]">
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (indicatorType === 'macd') {
                  onSave('macd', { ...DEFAULT_MACD_PARAMS });
                } else {
                  onSave('rsi', { ...DEFAULT_RSI_PARAMS });
                }
                onClose();
              }}
              className="h-8 px-3 rounded-md text-xs text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06]"
            >
              恢复默认
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-md bg-[#181D25] hover:bg-[#1E242E] text-xs text-[#EAECEF]"
              >
                取消
              </button>
              <button
                type="submit"
                className="h-8 px-3.5 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] text-xs font-semibold"
              >
                应用
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
