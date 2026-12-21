import { useEffect, useState } from 'react';
import { AlertTriangle, Lock, X } from 'lucide-react';
import { computeDrawingLevel, isFutureExtrapolated } from '@shared/alertMath.js';
import {
  DEFAULT_SYMBOLS,
  DRAWING_TYPE_LABELS,
  FUTURE_EXTRAPOLATION_NOTICE,
  OPERATOR_LABELS,
  SUPPORTED_INTERVALS,
} from '@shared/constants.js';
import {
  DEFAULT_MACD_PARAMS,
  DEFAULT_RSI_PARAMS,
  DRAWING_OPERATORS,
  MACD_OPERATORS,
  RSI_OPERATORS,
  formatIndicatorSpec,
  normalizeMacdParams,
  normalizeRsiParams,
} from '@shared/indicatorMath.js';
import { api, ApiError } from '@services/api.js';
import { formatPrice, fromLocalDateTimeInput, toLocalDateTimeInput } from '@utils/chartMath.js';

const SOURCE_OPTIONS = [
  { id: 'drawing', label: '画线警报' },
  { id: 'macd', label: 'MACD 警报' },
  { id: 'rsi', label: 'RSI 警报' },
];

const RSI_THRESHOLD_PRESETS = [
  { value: 30, label: '30 超卖' },
  { value: 50, label: '50 中轴' },
  { value: 70, label: '70 超买' },
];

function buildDefaultName({ sourceType, drawing, symbol, interval, operator, macdParams, rsiParams }) {
  const opLabel = OPERATOR_LABELS[operator] ?? operator;
  if (sourceType === 'macd') {
    const spec = formatIndicatorSpec('macd', macdParams);
    return `${symbol} ${interval} ${spec} ${opLabel}`;
  }
  if (sourceType === 'rsi') {
    const p = normalizeRsiParams(rsiParams);
    return `${symbol} ${interval} RSI(${p.period}) ${opLabel} ${p.threshold}`;
  }
  return drawing ? `${drawing.symbol} ${interval} ${drawing.name} ${opLabel}` : '';
}

function defaultOperatorForSource(src) {
  if (src === 'macd') return 'macd_golden_cross';
  if (src === 'rsi') return 'rsi_cross_up';
  return 'cross_up';
}

function operatorsForSource(src) {
  if (src === 'macd') return MACD_OPERATORS;
  if (src === 'rsi') return RSI_OPERATORS;
  return DRAWING_OPERATORS;
}

export function AlertModal({
  open,
  mode,
  initialDrawing,
  initialSourceType = 'drawing',
  initialSymbol = 'BTCUSDT',
  initialInterval = '15m',
  initialIndicatorParams = null,
  editingAlert,
  drawings,
  webhooks,
  minCooldownSec,
  webhookAccessActive = true,
  onClose,
  onSaved,
  onGoToWebhooks,
}) {
  const [sourceType, setSourceType] = useState('drawing');
  const [drawingId, setDrawingId] = useState('');
  const [symbol, setSymbol] = useState(initialSymbol || 'BTCUSDT');
  const [webhookId, setWebhookId] = useState('');
  const [name, setName] = useState('');
  const [nameDirty, setNameDirty] = useState(false);
  const [interval, setInterval] = useState(initialInterval);
  const [operator, setOperator] = useState('cross_up');
  const [barCloseConfirm, setBarCloseConfirm] = useState(false);
  const [cooldownSec, setCooldownSec] = useState('60');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [note, setNote] = useState('');
  const [customJson, setCustomJson] = useState('{}');
  const [autoEnableRebind, setAutoEnableRebind] = useState(true);
  const [macdFast, setMacdFast] = useState(String(DEFAULT_MACD_PARAMS.fast));
  const [macdSlow, setMacdSlow] = useState(String(DEFAULT_MACD_PARAMS.slow));
  const [macdSignal, setMacdSignal] = useState(String(DEFAULT_MACD_PARAMS.signal));
  const [rsiPeriod, setRsiPeriod] = useState(String(DEFAULT_RSI_PARAMS.period));
  const [rsiThreshold, setRsiThreshold] = useState(String(DEFAULT_RSI_PARAMS.threshold));
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const verifiedWebhooks = webhooks.filter((w) => w.verified);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNameDirty(false);
    if (mode === 'edit' && editingAlert) {
      const src = editingAlert.sourceType ?? 'drawing';
      setSourceType(src);
      setDrawingId(editingAlert.drawingId ?? '');
      setSymbol(editingAlert.symbol);
      setWebhookId(editingAlert.webhookId);
      setName(editingAlert.name);
      setNameDirty(true);
      setInterval(editingAlert.interval);
      setOperator(editingAlert.operator);
      setBarCloseConfirm(editingAlert.barCloseConfirm);
      setCooldownSec(String(editingAlert.cooldownSec));
      setValidFrom(toLocalDateTimeInput(editingAlert.validFrom));
      setValidUntil(toLocalDateTimeInput(editingAlert.validUntil));
      setNote(editingAlert.note);
      setCustomJson(JSON.stringify(editingAlert.custom ?? {}, null, 2));
      if (src === 'macd') {
        const p = normalizeMacdParams(editingAlert.indicatorParams ?? DEFAULT_MACD_PARAMS);
        setMacdFast(String(p.fast));
        setMacdSlow(String(p.slow));
        setMacdSignal(String(p.signal));
      } else if (src === 'rsi') {
        const p = normalizeRsiParams(editingAlert.indicatorParams ?? DEFAULT_RSI_PARAMS);
        setRsiPeriod(String(p.period));
        setRsiThreshold(String(p.threshold));
      }
    } else if (mode === 'rebind' && editingAlert) {
      setSourceType('drawing');
      const sameSym = drawings.filter((d) => d.symbol === editingAlert.symbol);
      setDrawingId(sameSym[0]?.id ?? '');
      setSymbol(editingAlert.symbol);
      setAutoEnableRebind(true);
    } else {
      const nextSrc =
        initialSourceType === 'macd' || initialSourceType === 'rsi'
          ? initialSourceType
          : drawings.length > 0
            ? 'drawing'
            : 'macd';
      const chosen = nextSrc === 'drawing' ? (initialDrawing ?? drawings[0] ?? null) : null;
      const nextSym = chosen?.symbol ?? initialSymbol ?? 'BTCUSDT';
      const nextOp = defaultOperatorForSource(nextSrc);
      const nextMacd =
        nextSrc === 'macd'
          ? normalizeMacdParams(initialIndicatorParams ?? DEFAULT_MACD_PARAMS)
          : DEFAULT_MACD_PARAMS;
      const nextRsi =
        nextSrc === 'rsi'
          ? normalizeRsiParams(initialIndicatorParams ?? DEFAULT_RSI_PARAMS)
          : DEFAULT_RSI_PARAMS;

      setSourceType(nextSrc);
      setDrawingId(chosen?.id ?? '');
      setSymbol(nextSym);
      setWebhookId(verifiedWebhooks[0]?.id ?? '');
      setInterval(initialInterval);
      setOperator(nextOp);
      setBarCloseConfirm(nextSrc !== 'drawing');
      setCooldownSec(String(Math.max(60, minCooldownSec)));
      setValidFrom('');
      setValidUntil('');
      setNote('');
      setCustomJson('{}');
      setMacdFast(String(nextMacd.fast));
      setMacdSlow(String(nextMacd.slow));
      setMacdSignal(String(nextMacd.signal));
      setRsiPeriod(String(nextRsi.period));
      setRsiThreshold(String(nextRsi.threshold));
      setName(
        buildDefaultName({
          sourceType: nextSrc,
          drawing: chosen,
          symbol: nextSym,
          interval: initialInterval,
          operator: nextOp,
          macdParams: nextMacd,
          rsiParams: nextRsi,
        }),
      );
    }
  }, [
    open,
    mode,
    editingAlert?.id,
    initialDrawing?.id,
    initialSourceType,
    initialSymbol,
    initialInterval,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const selectableDrawings =
    mode === 'rebind' && editingAlert
      ? drawings.filter((d) => d.symbol === editingAlert.symbol)
      : drawings;
  const chosenDrawing = drawings.find((d) => d.id === drawingId) ?? null;
  const now = Date.now();
  const isIndicator = sourceType === 'macd' || sourceType === 'rsi';
  const requiresUnlock =
    !webhookAccessActive && (mode === 'create' || (mode === 'rebind' && autoEnableRebind));

  const symbolOptions = Array.from(
    new Set([symbol, ...DEFAULT_SYMBOLS.map((s) => s.symbol), ...drawings.map((d) => d.symbol)]),
  ).filter(Boolean);

  function syncDefaultName(overrides = {}) {
    if (mode !== 'create' || nameDirty) return;
    const nextSrc = overrides.sourceType ?? sourceType;
    const nextDrwId = overrides.drawingId ?? drawingId;
    const nextDrw = drawings.find((d) => d.id === nextDrwId) ?? null;
    const nextSym = overrides.symbol ?? symbol;
    const nextItv = overrides.interval ?? interval;
    const nextOp = overrides.operator ?? operator;
    const nextMacd = overrides.macdParams ?? {
      fast: Number(macdFast),
      slow: Number(macdSlow),
      signal: Number(macdSignal),
    };
    const nextRsi = overrides.rsiParams ?? {
      period: Number(rsiPeriod),
      threshold: Number(rsiThreshold),
    };
    setName(
      buildDefaultName({
        sourceType: nextSrc,
        drawing: nextDrw,
        symbol: nextSym,
        interval: nextItv,
        operator: nextOp,
        macdParams: nextMacd,
        rsiParams: nextRsi,
      }),
    );
  }

  function handleSourceChange(nextSrc) {
    setSourceType(nextSrc);
    const nextOp = defaultOperatorForSource(nextSrc);
    setOperator(nextOp);
    setError(null);
    if (nextSrc !== 'drawing') {
      setBarCloseConfirm(true);
    }
    if (nextSrc === 'drawing' && !drawingId && drawings[0]) {
      setDrawingId(drawings[0].id);
      syncDefaultName({ sourceType: nextSrc, operator: nextOp, drawingId: drawings[0].id });
      return;
    }
    syncDefaultName({ sourceType: nextSrc, operator: nextOp });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (requiresUnlock) {
      setError('请先通过 Base 主网 USDC 支付解锁 Webhook 权限后再创建或启用警报');
      return;
    }

    if (mode === 'rebind' && editingAlert) {
      if (!drawingId) {
        setError(`请先在 ${editingAlert.symbol} 主图绘制一条画线后再重新绑定`);
        return;
      }
      setSubmitting(true);
      try {
        const updated = await api.rebindAlert(editingAlert.id, drawingId, autoEnableRebind);
        onSaved(updated);
        onClose();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : '重新绑定失败');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'create' && sourceType === 'drawing' && !drawingId) {
      setError('画线警报必须绑定到一条画线，请切换为 MACD/RSI 或先在主图绘制画线');
      return;
    }

    let indicatorParams = undefined;
    if (sourceType === 'macd') {
      const f = Number(macdFast);
      const s = Number(macdSlow);
      const sig = Number(macdSignal);
      if (!Number.isFinite(f) || !Number.isFinite(s) || !Number.isFinite(sig)) {
        setError('请输入有效的 MACD 数字参数');
        return;
      }
      if (f >= s) {
        setError('MACD 快线周期（Fast）必须小于慢线周期（Slow）');
        return;
      }
      indicatorParams = normalizeMacdParams({ fast: f, slow: s, signal: sig });
    } else if (sourceType === 'rsi') {
      const p = Number(rsiPeriod);
      const th = Number(rsiThreshold);
      if (!Number.isFinite(p) || p < 2 || p > 100) {
        setError('RSI 周期需在 2 到 100 之间');
        return;
      }
      if (!Number.isFinite(th) || th < 1 || th > 99) {
        setError('RSI 触发阈值需在 1 到 99 之间');
        return;
      }
      indicatorParams = { period: Math.round(p), threshold: th };
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请输入警报名称');
      return;
    }
    if (!webhookId) {
      setError('请选择一个已验证的 Webhook 目标');
      return;
    }
    const cd = Number.parseInt(cooldownSec, 10);
    if (!Number.isFinite(cd) || cd < minCooldownSec) {
      setError(`冷却时间不能低于 ${minCooldownSec} 秒`);
      return;
    }
    const vf = fromLocalDateTimeInput(validFrom);
    const vu = fromLocalDateTimeInput(validUntil);
    if (vf !== null && vu !== null && vf >= vu) {
      setError('生效结束时间必须晚于开始时间');
      return;
    }

    let customObj = {};
    try {
      const parsed = JSON.parse(customJson.trim() || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('自定义 Payload 必须是 JSON 对象（例如 {"strategy": "macd"}）');
        return;
      }
      customObj = parsed;
    } catch {
      setError('自定义 Payload JSON 格式无效');
      return;
    }

    setSubmitting(true);
    try {
      const saved =
        mode === 'edit' && editingAlert
          ? await api.updateAlert(editingAlert.id, {
              webhookId,
              name: trimmedName,
              interval,
              operator,
              indicatorParams,
              barCloseConfirm,
              cooldownSec: cd,
              validFrom: vf,
              validUntil: vu,
              note,
              custom: customObj,
            })
          : await api.createAlert({
              sourceType,
              drawingId: sourceType === 'drawing' ? drawingId : undefined,
              symbol: sourceType === 'drawing' ? undefined : symbol,
              indicatorParams,
              webhookId,
              name: trimmedName,
              interval,
              operator,
              barCloseConfirm,
              cooldownSec: cd,
              validFrom: vf,
              validUntil: vu,
              note,
              custom: customObj,
            });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存警报失败');
    } finally {
      setSubmitting(false);
    }
  }

  const availableOperators = operatorsForSource(sourceType);
  const titleText =
    mode === 'rebind'
      ? '重新绑定画线'
      : mode === 'edit'
        ? '编辑警报'
        : sourceType === 'macd'
          ? '新建 MACD 警报'
          : sourceType === 'rsi'
            ? '新建 RSI 警报'
            : '新建画线警报';

  const createMissingTarget =
    mode === 'create' && sourceType === 'drawing' && drawings.length === 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alert-modal-title"
    >
      <div className="w-full max-w-xl rounded-lg bg-[#12161C] border border-white/[0.12] overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <h2 id="alert-modal-title" className="font-display text-base font-semibold text-[#EAECEF]">
            {titleText}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭警报弹窗"
            className="w-8 h-8 rounded-md text-[#9AA4B2] hover:text-[#EAECEF] hover:bg-white/[0.06] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form id="alert-modal-form" onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-3.5 flex-1 min-h-0" noValidate>
          {requiresUnlock && (
            <div className="rounded-md bg-[#0B0E11] border border-[#F0B90B]/35 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <Lock className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
                <p className="text-xs text-[#EAECEF] leading-relaxed">
                  当前尚未解锁 Webhook 权限，需先通过 Base 主网 USDC.transfer 支付解锁后才能
                  {mode === 'rebind' ? '启用警报（或取消勾选下方“立即恢复启用”）。' : '创建并启用警报。'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGoToWebhooks();
                }}
                className="h-8 px-3 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                前往解锁
              </button>
            </div>
          )}

          {mode === 'rebind' && editingAlert ? (
            <>
              <p className="text-xs text-[#9AA4B2] leading-relaxed">
                警报 <span className="text-[#EAECEF] font-medium">{editingAlert.name}</span> 原绑定的画线（{editingAlert.drawingName}）已删除。请将其重新绑定到 <span className="font-mono text-[#EAECEF]">{editingAlert.symbol}</span> 的任意现有画线，原有备注、有效期与触发历史均会保留。
              </p>
              <div>
                <label htmlFor="rebind-drawing" className="block text-xs text-[#9AA4B2] mb-1">
                  选择目标画线（{editingAlert.symbol}）
                </label>
                {selectableDrawings.length === 0 ? (
                  <p className="text-xs text-[#F0B90B]">
                    当前 {editingAlert.symbol} 暂无画线，请先返回行情主图绘制一条横线或趋势线。
                  </p>
                ) : (
                  <select
                    id="rebind-drawing"
                    value={drawingId}
                    onChange={(e) => setDrawingId(e.target.value)}
                    className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                  >
                    {selectableDrawings.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}（{DRAWING_TYPE_LABELS[d.type]} · 当前 {formatPrice(computeDrawingLevel(d, now))}）
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs text-[#EAECEF]">
                <input
                  type="checkbox"
                  checked={autoEnableRebind}
                  onChange={(e) => setAutoEnableRebind(e.target.checked)}
                  className="rounded border-white/20 bg-[#0B0E11] accent-[#F0B90B]"
                />
                <span>绑定后立即恢复启用（以当前价格作为新基线，不追补禁用期间穿越）</span>
              </label>
            </>
          ) : (
            <>
              {/* Source selector (create mode only) */}
              {mode === 'create' && (
                <div>
                  <span className="block text-xs text-[#9AA4B2] mb-1">警报类型</span>
                  <div className="grid grid-cols-3 p-1 rounded-md bg-[#0B0E11] border border-white/[0.12]">
                    {SOURCE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSourceChange(opt.id)}
                        aria-pressed={sourceType === opt.id}
                        className={`h-8 rounded text-xs font-medium transition-colors ${
                          sourceType === opt.id
                            ? opt.id === 'rsi'
                              ? 'bg-[#181D25] text-[#A78BFA]'
                              : 'bg-[#181D25] text-[#F0B90B]'
                            : 'text-[#9AA4B2] hover:text-[#EAECEF]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Binding target */}
              {sourceType === 'drawing' ? (
                <div>
                  <label htmlFor="alert-drawing" className="block text-xs text-[#9AA4B2] mb-1">
                    绑定画线（必选）
                  </label>
                  {mode === 'edit' && editingAlert ? (
                    <div className="h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.08] flex items-center justify-between text-xs">
                      <span className="text-[#EAECEF] truncate">
                        {editingAlert.symbol} · {editingAlert.drawingName}（{DRAWING_TYPE_LABELS[editingAlert.drawingType]}）
                      </span>
                      <span className="text-[#9AA4B2] shrink-0">
                        {editingAlert.drawingId ? '已绑定' : '画线已删除'}
                      </span>
                    </div>
                  ) : drawings.length === 0 ? (
                    <p className="text-xs text-[#F0B90B] leading-relaxed py-2">
                      您尚未绘制任何画线。请先在主图绘制水平线或趋势线，或切换上方类型创建 MACD / RSI 指标警报。
                    </p>
                  ) : (
                    <select
                      id="alert-drawing"
                      value={drawingId}
                      onChange={(e) => {
                        setDrawingId(e.target.value);
                        syncDefaultName({ drawingId: e.target.value });
                      }}
                      className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                    >
                      {drawings.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.symbol} · {d.name}（{DRAWING_TYPE_LABELS[d.type]} · {formatPrice(computeDrawingLevel(d, now))}）
                        </option>
                      ))}
                    </select>
                  )}
                  {chosenDrawing && isFutureExtrapolated(chosenDrawing, now) && (
                    <p className="mt-1.5 text-[11px] text-[#F0B90B] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{FUTURE_EXTRAPOLATION_NOTICE}</span>
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="alert-symbol" className="block text-xs text-[#9AA4B2] mb-1">
                      监控交易对
                    </label>
                    {mode === 'edit' && editingAlert ? (
                      <div className="h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.08] flex items-center justify-between text-xs">
                        <span className="font-mono text-[#EAECEF]">{editingAlert.symbol}</span>
                        <span className="text-[#9AA4B2]">{sourceType.toUpperCase()} 指标</span>
                      </div>
                    ) : (
                      <select
                        id="alert-symbol"
                        value={symbol}
                        onChange={(e) => {
                          setSymbol(e.target.value);
                          syncDefaultName({ symbol: e.target.value });
                        }}
                        className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                      >
                        {symbolOptions.map((sym) => (
                          <option key={sym} value={sym}>
                            {sym}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {sourceType === 'macd' ? (
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="alert-macd-fast" className="block text-[11px] text-[#9AA4B2] mb-1">
                          快线 (Fast)
                        </label>
                        <input
                          id="alert-macd-fast"
                          type="number"
                          min={2}
                          max={100}
                          value={macdFast}
                          onChange={(e) => {
                            setMacdFast(e.target.value);
                            syncDefaultName({
                              macdParams: { fast: Number(e.target.value), slow: Number(macdSlow), signal: Number(macdSignal) },
                            });
                          }}
                          className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="alert-macd-slow" className="block text-[11px] text-[#9AA4B2] mb-1">
                          慢线 (Slow)
                        </label>
                        <input
                          id="alert-macd-slow"
                          type="number"
                          min={3}
                          max={200}
                          value={macdSlow}
                          onChange={(e) => {
                            setMacdSlow(e.target.value);
                            syncDefaultName({
                              macdParams: { fast: Number(macdFast), slow: Number(e.target.value), signal: Number(macdSignal) },
                            });
                          }}
                          className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="alert-macd-signal" className="block text-[11px] text-[#9AA4B2] mb-1">
                          信号线 (Signal)
                        </label>
                        <input
                          id="alert-macd-signal"
                          type="number"
                          min={2}
                          max={100}
                          value={macdSignal}
                          onChange={(e) => {
                            setMacdSignal(e.target.value);
                            syncDefaultName({
                              macdParams: { fast: Number(macdFast), slow: Number(macdSlow), signal: Number(e.target.value) },
                            });
                          }}
                          className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="alert-rsi-period" className="block text-[11px] text-[#9AA4B2] mb-1">
                          RSI 周期 (Period)
                        </label>
                        <input
                          id="alert-rsi-period"
                          type="number"
                          min={2}
                          max={100}
                          value={rsiPeriod}
                          onChange={(e) => {
                            setRsiPeriod(e.target.value);
                            syncDefaultName({
                              rsiParams: { period: Number(e.target.value), threshold: Number(rsiThreshold) },
                            });
                          }}
                          className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label htmlFor="alert-rsi-threshold" className="text-[11px] text-[#9AA4B2]">
                            触发阈值 (1–99)
                          </label>
                          <div className="flex items-center gap-1">
                            {RSI_THRESHOLD_PRESETS.map((preset) => (
                              <button
                                key={preset.value}
                                type="button"
                                onClick={() => {
                                  setRsiThreshold(String(preset.value));
                                  syncDefaultName({
                                    rsiParams: { period: Number(rsiPeriod), threshold: preset.value },
                                  });
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                                  Number(rsiThreshold) === preset.value
                                    ? 'bg-[#A78BFA]/20 text-[#A78BFA]'
                                    : 'text-[#9AA4B2] hover:text-[#EAECEF] bg-white/[0.04]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          id="alert-rsi-threshold"
                          type="number"
                          min={1}
                          max={99}
                          step="any"
                          value={rsiThreshold}
                          onChange={(e) => {
                            setRsiThreshold(e.target.value);
                            syncDefaultName({
                              rsiParams: { period: Number(rsiPeriod), threshold: Number(e.target.value) },
                            });
                          }}
                          className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="alert-name" className="block text-xs text-[#9AA4B2] mb-1">
                  警报名称
                </label>
                <input
                  id="alert-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameDirty(true);
                  }}
                  placeholder={
                    sourceType === 'macd'
                      ? '例如：BTCUSDT 15m MACD 金叉'
                      : sourceType === 'rsi'
                        ? '例如：BTCUSDT 15m RSI 突破 70'
                        : '例如：BTCUSDT 4h 趋势线上穿'
                  }
                  className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="alert-interval" className="block text-xs text-[#9AA4B2] mb-1">
                    评估周期
                  </label>
                  <select
                    id="alert-interval"
                    value={interval}
                    onChange={(e) => {
                      setInterval(e.target.value);
                      syncDefaultName({ interval: e.target.value });
                    }}
                    className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                  >
                    {SUPPORTED_INTERVALS.map((itv) => (
                      <option key={itv} value={itv}>
                        {itv}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="block text-xs text-[#9AA4B2] mb-1">触发算子</span>
                  <div
                    className={`grid p-1 rounded-md bg-[#0B0E11] border border-white/[0.12] ${
                      availableOperators.length === 4 ? 'grid-cols-2 gap-1' : availableOperators.length === 2 ? 'grid-cols-2 h-10' : 'grid-cols-3 h-10'
                    }`}
                  >
                    {availableOperators.map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => {
                          setOperator(op);
                          syncDefaultName({ operator: op });
                        }}
                        className={`rounded text-xs font-medium transition-colors px-1.5 ${
                          availableOperators.length === 4 ? 'h-7' : ''
                        } ${
                          operator === op
                            ? sourceType === 'rsi'
                              ? 'bg-[#181D25] text-[#A78BFA]'
                              : 'bg-[#181D25] text-[#F0B90B]'
                            : 'text-[#9AA4B2] hover:text-[#EAECEF]'
                        }`}
                      >
                        {OPERATOR_LABELS[op]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-md bg-[#0B0E11] border border-white/[0.08]">
                <input
                  type="checkbox"
                  checked={barCloseConfirm}
                  onChange={(e) => setBarCloseConfirm(e.target.checked)}
                  className="mt-0.5 accent-[#F0B90B]"
                />
                <span className="text-xs leading-relaxed">
                  <span className="text-[#EAECEF] font-medium block">开启收线确认（Bar Close）</span>
                  <span className="text-[#9AA4B2]">
                    {isIndicator
                      ? '推荐开启。仅在 K 线收线时使用最终指标值（DIF/DEA 或 RSI）判定交叉，避免盘中反复抖动误报，每根 K 线最多触发一次。'
                      : '仅在 K 线收线（x=true 或下一根首 tick 隐式确认）时以收盘价和理论收盘时刻 level(t_close) 判定，每根 K 线最多触发一次。'}
                  </span>
                </span>
              </label>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="alert-webhook" className="text-xs text-[#9AA4B2]">
                    Webhook 推送目标（仅限已验证）
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToWebhooks();
                    }}
                    className="text-[11px] text-[#F0B90B] hover:underline"
                  >
                    管理 Webhook
                  </button>
                </div>
                {verifiedWebhooks.length === 0 ? (
                  <p className="text-xs text-[#F0B90B] py-1.5">
                    暂无已验证的 Webhook。请先前往 Webhook 页面添加并通过 GET 验证（返回 code == 0）。
                  </p>
                ) : (
                  <select
                    id="alert-webhook"
                    value={webhookId}
                    onChange={(e) => setWebhookId(e.target.value)}
                    className="w-full h-10 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-sm text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                  >
                    {verifiedWebhooks.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}（{w.urlMasked}）
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="alert-cooldown" className="block text-xs text-[#9AA4B2] mb-1">
                    冷却窗口（秒）
                  </label>
                  <input
                    id="alert-cooldown"
                    type="number"
                    min={minCooldownSec}
                    max={86400}
                    value={cooldownSec}
                    onChange={(e) => setCooldownSec(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="alert-from" className="block text-xs text-[#9AA4B2] mb-1">
                    生效开始（可选）
                  </label>
                  <input
                    id="alert-from"
                    type="datetime-local"
                    value={validFrom}
                    onChange={(e) => setValidFrom(e.target.value)}
                    className="w-full h-9 px-2 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="alert-until" className="block text-xs text-[#9AA4B2] mb-1">
                    生效结束（可选）
                  </label>
                  <input
                    id="alert-until"
                    type="datetime-local"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="w-full h-9 px-2 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="alert-note" className="block text-xs text-[#9AA4B2] mb-1">
                  备注（可选）
                </label>
                <input
                  id="alert-note"
                  type="text"
                  maxLength={400}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="记录交易计划或止损参考"
                  className="w-full h-9 px-3 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs text-[#EAECEF] placeholder:text-[#76808F] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="alert-custom" className="block text-xs text-[#9AA4B2] mb-1">
                  自定义 JSON 字段（原样透传至 payload.custom）
                </label>
                <textarea
                  id="alert-custom"
                  rows={2}
                  value={customJson}
                  onChange={(e) => setCustomJson(e.target.value)}
                  className="w-full p-2.5 rounded-md bg-[#0B0E11] border border-white/[0.12] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>

              {mode === 'edit' && (
                <p className="text-[11px] text-[#9AA4B2]">
                  若修改了周期、指标参数、算子或收线确认开关，引擎将以编辑后的首次评估作为新基线，避免跨版本误触发。
                </p>
              )}
            </>
          )}

          {error && (
            <p role="alert" className="text-xs text-[#F6465D] leading-relaxed">
              {error}
            </p>
          )}
        </form>

        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#12161C] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="h-9 px-4 rounded-md bg-[#181D25] hover:bg-[#1E242E] text-xs font-medium text-[#EAECEF]"
          >
            取消
          </button>
          <button
            type="submit"
            form="alert-modal-form"
            disabled={
              submitting ||
              requiresUnlock ||
              createMissingTarget ||
              (mode === 'create' && verifiedWebhooks.length === 0) ||
              (mode === 'rebind' && selectableDrawings.length === 0)
            }
            className="h-9 px-4 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] disabled:opacity-50 text-[#0B0E11] text-xs font-semibold transition-colors"
          >
            {submitting ? '保存中...' : mode === 'create' ? '创建并启用' : mode === 'edit' ? '保存修改' : '确认绑定'}
          </button>
        </div>
      </div>
    </div>
  );
}
