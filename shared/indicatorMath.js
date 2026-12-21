/**
 * Pure technical indicator calculation and alert evaluation helpers (MACD & RSI).
 * Shared by both backend alert engine and frontend chart canvas.
 */

export const DEFAULT_MACD_PARAMS = Object.freeze({
  fast: 12,
  slow: 26,
  signal: 9,
});

export const DEFAULT_RSI_PARAMS = Object.freeze({
  period: 14,
  overbought: 70,
  oversold: 30,
  threshold: 70,
});

export const MACD_OPERATORS = ['macd_golden_cross', 'macd_death_cross', 'macd_zero_up', 'macd_zero_down'];
export const RSI_OPERATORS = ['rsi_cross_up', 'rsi_cross_down'];
export const DRAWING_OPERATORS = ['cross_up', 'cross_down', 'touch'];

function toClampedInt(value, fallback, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function toClampedNumber(value, fallback, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

/**
 * Validates and normalizes MACD parameters (`fast < slow`).
 */
export function normalizeMacdParams(raw = {}) {
  const input = raw && typeof raw === 'object' ? raw : {};
  let fast = toClampedInt(input.fast, DEFAULT_MACD_PARAMS.fast, 2, 100);
  let slow = toClampedInt(input.slow, DEFAULT_MACD_PARAMS.slow, 3, 200);
  const signal = toClampedInt(input.signal, DEFAULT_MACD_PARAMS.signal, 2, 100);
  if (fast >= slow) {
    slow = Math.min(200, fast + 1);
    if (fast >= slow) {
      fast = Math.max(2, slow - 1);
    }
  }
  return { fast, slow, signal };
}

/**
 * Validates and normalizes RSI parameters (supports both chart display bands
 * `overbought`/`oversold` and alert trigger `threshold`).
 */
export function normalizeRsiParams(raw = {}) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const period = toClampedInt(input.period, DEFAULT_RSI_PARAMS.period, 2, 100);
  let oversold = toClampedNumber(input.oversold, DEFAULT_RSI_PARAMS.oversold, 1, 95);
  let overbought = toClampedNumber(input.overbought, DEFAULT_RSI_PARAMS.overbought, 5, 99);
  if (oversold >= overbought) {
    oversold = 30;
    overbought = 70;
  }
  const threshold = toClampedNumber(
    input.threshold !== undefined ? input.threshold : overbought,
    DEFAULT_RSI_PARAMS.threshold,
    1,
    99,
  );
  return { period, overbought, oversold, threshold };
}

export function normalizeIndicatorParams(sourceType, raw = {}) {
  if (sourceType === 'macd') return normalizeMacdParams(raw);
  if (sourceType === 'rsi') {
    const p = normalizeRsiParams(raw);
    return { period: p.period, threshold: p.threshold };
  }
  return null;
}

/**
 * Standard EMA series seeded with SMA over the first `period` finite values.
 * Entries before seeding completes are `null`.
 */
export function computeEMA(values, period) {
  const n = values.length;
  const out = new Array(n).fill(null);
  if (!Number.isInteger(period) || period < 1 || n < period) {
    return out;
  }

  let firstValidIdx = -1;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v === null || v === undefined || !Number.isFinite(v)) {
      sum = 0;
      count = 0;
      continue;
    }
    sum += v;
    count += 1;
    if (count === period) {
      firstValidIdx = i;
      break;
    }
  }
  if (firstValidIdx === -1) return out;

  let prevEma = sum / period;
  out[firstValidIdx] = prevEma;
  const k = 2 / (period + 1);

  for (let i = firstValidIdx + 1; i < n; i++) {
    const v = values[i];
    if (v === null || v === undefined || !Number.isFinite(v)) {
      out[i] = null;
      continue;
    }
    prevEma = (v - prevEma) * k + prevEma;
    out[i] = prevEma;
  }
  return out;
}

/**
 * Computes MACD (DIF, DEA/Signal, Histogram) from an array of klines.
 * Returns `{ dif, dea, hist }` arrays aligned with `klines`.
 */
export function computeMACD(klines, params = {}) {
  const { fast, slow, signal } = normalizeMacdParams(params);
  const closes = klines.map((k) => Number(k.close));
  const emaFast = computeEMA(closes, fast);
  const emaSlow = computeEMA(closes, slow);

  const dif = closes.map((_, i) => {
    const f = emaFast[i];
    const s = emaSlow[i];
    return f !== null && s !== null ? f - s : null;
  });

  const dea = computeEMA(dif, signal);
  const hist = closes.map((_, i) => {
    const d = dif[i];
    const s = dea[i];
    return d !== null && s !== null ? d - s : null;
  });

  return { dif, dea, hist, params: { fast, slow, signal } };
}

/**
 * Computes Wilder's RSI (RMA smoothing, matching TradingView / Binance).
 * Returns an array aligned with `klines` (leading warm-up slots are `null`).
 */
export function computeRSI(klines, periodInput = DEFAULT_RSI_PARAMS.period) {
  const period = toClampedInt(periodInput, DEFAULT_RSI_PARAMS.period, 2, 100);
  const n = klines.length;
  const out = new Array(n).fill(null);
  if (n <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = Number(klines[i].close) - Number(klines[i - 1].close);
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = calcRsiFromAvg(avgGain, avgLoss);

  for (let i = period + 1; i < n; i++) {
    const diff = Number(klines[i].close) - Number(klines[i - 1].close);
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = calcRsiFromAvg(avgGain, avgLoss);
  }
  return out;
}

function calcRsiFromAvg(avgGain, avgLoss) {
  if (avgGain === 0 && avgLoss === 0) return 50;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * Extracts the latest valid snapshot of an indicator from a kline series.
 */
export function computeLatestIndicatorSnapshot(sourceType, klines, rawParams = {}) {
  if (!Array.isArray(klines) || klines.length === 0) return null;
  if (sourceType === 'macd') {
    const macd = computeMACD(klines, rawParams);
    const idx = klines.length - 1;
    if (macd.dif[idx] === null || macd.dea[idx] === null) return null;
    return {
      type: 'macd',
      dif: macd.dif[idx],
      dea: macd.dea[idx],
      hist: macd.hist[idx],
      barOpenTime: klines[idx].openTime,
      barCloseTime: klines[idx].closeTime,
      closePrice: Number(klines[idx].close),
    };
  }
  if (sourceType === 'rsi') {
    const params = normalizeRsiParams(rawParams);
    const rsi = computeRSI(klines, params.period);
    const idx = klines.length - 1;
    if (rsi[idx] === null) return null;
    return {
      type: 'rsi',
      rsi: rsi[idx],
      threshold: params.threshold,
      barOpenTime: klines[idx].openTime,
      barCloseTime: klines[idx].closeTime,
      closePrice: Number(klines[idx].close),
    };
  }
  return null;
}

/**
 * Pure crossing check between a previous and current indicator snapshot.
 * Returns `{ triggered, indicatorValue, referenceLevel, indicatorPayload }` or `null`.
 */
export function evaluateIndicatorCondition(sourceType, operator, rawParams, prev, curr) {
  if (!prev || !curr) return null;

  if (sourceType === 'macd') {
    const params = normalizeMacdParams(rawParams);
    const prevDif = Number(prev.dif);
    const prevDea = Number(prev.dea);
    const currDif = Number(curr.dif);
    const currDea = Number(curr.dea);
    const currHist = Number(curr.hist ?? currDif - currDea);
    if (![prevDif, prevDea, currDif, currDea].every(Number.isFinite)) return null;

    let triggered = false;
    let referenceLevel = currDea;
    if (operator === 'macd_golden_cross') {
      triggered = prevDif <= prevDea && currDif > currDea;
      referenceLevel = currDea;
    } else if (operator === 'macd_death_cross') {
      triggered = prevDif >= prevDea && currDif < currDea;
      referenceLevel = currDea;
    } else if (operator === 'macd_zero_up') {
      triggered = prevDif <= 0 && currDif > 0;
      referenceLevel = 0;
    } else if (operator === 'macd_zero_down') {
      triggered = prevDif >= 0 && currDif < 0;
      referenceLevel = 0;
    }

    if (!triggered) return null;
    return {
      indicatorValue: currDif,
      referenceLevel,
      indicatorPayload: {
        type: 'macd',
        params,
        dif: roundIndicator(currDif),
        dea: roundIndicator(currDea),
        hist: roundIndicator(currHist),
        prev_dif: roundIndicator(prevDif),
        prev_dea: roundIndicator(prevDea),
      },
    };
  }

  if (sourceType === 'rsi') {
    const params = normalizeRsiParams(rawParams);
    const threshold = params.threshold;
    const prevRsi = Number(prev.rsi);
    const currRsi = Number(curr.rsi);
    if (!Number.isFinite(prevRsi) || !Number.isFinite(currRsi)) return null;

    let triggered = false;
    if (operator === 'rsi_cross_up') {
      triggered = prevRsi <= threshold && currRsi > threshold;
    } else if (operator === 'rsi_cross_down') {
      triggered = prevRsi >= threshold && currRsi < threshold;
    }

    if (!triggered) return null;
    return {
      indicatorValue: currRsi,
      referenceLevel: threshold,
      indicatorPayload: {
        type: 'rsi',
        params: { period: params.period, threshold },
        rsi: roundIndicator(currRsi, 2),
        prev_rsi: roundIndicator(prevRsi, 2),
        threshold,
      },
    };
  }

  return null;
}

/**
 * Evaluates an indicator alert step using `series` (closed bars + current bar).
 * Handles both bar-close confirmation (deduped by barOpenTime) and real-time ticks.
 */
export function evaluateIndicatorStep({
  sourceType,
  operator,
  indicatorParams,
  barCloseConfirm,
  prevSnapshot,
  lastClosedBarOpenTime,
  series,
  bar,
  isBackfill = false,
}) {
  const triggers = [];
  if (!Array.isArray(series) || series.length < 2) {
    return { triggers, nextPrevSnapshot: prevSnapshot, nextLastClosedBarOpenTime: lastClosedBarOpenTime };
  }

  const currIdx = series.length - 1;
  const currBar = series[currIdx];

  if (barCloseConfirm) {
    if (!bar.isClosed || lastClosedBarOpenTime === bar.openTime) {
      return {
        triggers,
        nextPrevSnapshot: prevSnapshot,
        nextLastClosedBarOpenTime: lastClosedBarOpenTime,
      };
    }

    const currSnap = computeLatestIndicatorSnapshot(sourceType, series, indicatorParams);
    const prevSnap =
      prevSnapshot && prevSnapshot.barOpenTime !== currBar.openTime
        ? prevSnapshot
        : computeLatestIndicatorSnapshot(sourceType, series.slice(0, -1), indicatorParams);

    if (prevSnap && currSnap) {
      const hit = evaluateIndicatorCondition(sourceType, operator, indicatorParams, prevSnap, currSnap);
      if (hit) {
        triggers.push({
          triggerPrice: currSnap.closePrice,
          triggerLevel: hit.referenceLevel,
          indicatorValue: hit.indicatorValue,
          indicatorPayload: hit.indicatorPayload,
          barOpenTime: currBar.openTime,
          barCloseTime: currBar.closeTime,
          barCloseConfirmed: true,
        });
      }
    }

    return {
      triggers,
      nextPrevSnapshot: currSnap ?? prevSnapshot,
      nextLastClosedBarOpenTime: currBar.openTime,
    };
  }

  // Real-time intrabar evaluation (skip historical backfill ticks)
  if (isBackfill) {
    return {
      triggers,
      nextPrevSnapshot: prevSnapshot,
      nextLastClosedBarOpenTime: lastClosedBarOpenTime,
    };
  }

  const currSnap = computeLatestIndicatorSnapshot(sourceType, series, indicatorParams);
  if (prevSnapshot && currSnap) {
    const hit = evaluateIndicatorCondition(sourceType, operator, indicatorParams, prevSnapshot, currSnap);
    if (hit) {
      triggers.push({
        triggerPrice: currSnap.closePrice,
        triggerLevel: hit.referenceLevel,
        indicatorValue: hit.indicatorValue,
        indicatorPayload: hit.indicatorPayload,
        barOpenTime: currBar.openTime,
        barCloseTime: currBar.closeTime,
        barCloseConfirmed: false,
      });
    }
  }

  return {
    triggers,
    nextPrevSnapshot: currSnap ?? prevSnapshot,
    nextLastClosedBarOpenTime: bar.isClosed ? bar.openTime : lastClosedBarOpenTime,
  };
}

export function roundIndicator(value, decimals = 6) {
  if (!Number.isFinite(value)) return 0;
  const f = Math.pow(10, decimals);
  return Math.round(value * f) / f;
}

export function formatMacdValue(value) {
  if (!Number.isFinite(value)) return '--';
  const abs = Math.abs(value);
  if (abs >= 100) return value.toFixed(2);
  if (abs >= 10) return value.toFixed(3);
  if (abs >= 1) return value.toFixed(4);
  if (abs >= 0.01) return value.toFixed(5);
  return value.toFixed(6);
}

export function formatRsiValue(value) {
  if (!Number.isFinite(value)) return '--';
  return value.toFixed(2);
}

export function formatIndicatorSpec(sourceType, params = {}) {
  if (sourceType === 'macd') {
    const p = normalizeMacdParams(params);
    return `MACD(${p.fast},${p.slow},${p.signal})`;
  }
  if (sourceType === 'rsi') {
    const p = normalizeRsiParams(params);
    return `RSI(${p.period}) · 阈值 ${p.threshold}`;
  }
  return '';
}

export function getAllowedOperatorsForSource(sourceType) {
  if (sourceType === 'macd') return MACD_OPERATORS;
  if (sourceType === 'rsi') return RSI_OPERATORS;
  return DRAWING_OPERATORS;
}
