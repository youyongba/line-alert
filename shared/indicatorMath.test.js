import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEMA,
  computeLatestIndicatorSnapshot,
  computeMACD,
  computeRSI,
  evaluateIndicatorCondition,
  evaluateIndicatorStep,
  normalizeMacdParams,
  normalizeRsiParams,
} from './indicatorMath.js';

function makeBars(closes, stepMs = 60_000, start = 1_700_000_000_000) {
  return closes.map((close, idx) => ({
    openTime: start + idx * stepMs,
    closeTime: start + (idx + 1) * stepMs - 1,
    open: idx === 0 ? close : closes[idx - 1],
    high: close + 1,
    low: Math.max(0.01, close - 1),
    close,
    volume: 100,
    isClosed: true,
  }));
}

test('computeEMA seeds with SMA and tracks exponential updates', () => {
  const ema = computeEMA([1, 2, 3, 4, 5], 3);
  assert.equal(ema[0], null);
  assert.equal(ema[1], null);
  assert.equal(ema[2], 2);
  // k = 2/(3+1) = 0.5 -> (4-2)*0.5 + 2 = 3
  assert.equal(ema[3], 3);
  assert.equal(ema[4], 4);
});

test('computeMACD aligns DIF, DEA, and histogram indices accurately', () => {
  const closes = Array.from({ length: 50 }, (_, i) => 100 + i * 0.8 + Math.sin(i / 2) * 3);
  const bars = makeBars(closes);
  const { dif, dea, hist } = computeMACD(bars, { fast: 12, slow: 26, signal: 9 });

  assert.equal(dif.length, 50);
  assert.equal(dif[24], null);
  assert.ok(Number.isFinite(dif[25]));
  assert.equal(dea[32], null);
  assert.ok(Number.isFinite(dea[33]));
  assert.ok(Number.isFinite(hist[33]));
  assert.ok(Math.abs(hist[49] - (dif[49] - dea[49])) < 1e-12);
});

test('computeRSI matches Wilder bounds on monotonic up and down series', () => {
  const up = makeBars(Array.from({ length: 30 }, (_, i) => 100 + i));
  const rsiUp = computeRSI(up, 14);
  assert.equal(rsiUp[13], null);
  assert.equal(rsiUp[14], 100);
  assert.equal(rsiUp[29], 100);

  const down = makeBars(Array.from({ length: 30 }, (_, i) => 200 - i));
  const rsiDown = computeRSI(down, 14);
  assert.equal(rsiDown[14], 0);
  assert.equal(rsiDown[29], 0);

  const flat = makeBars(Array.from({ length: 20 }, () => 100));
  assert.equal(computeRSI(flat, 14)[14], 50);
});

test('normalizeMacdParams enforces fast < slow and normalizeRsiParams clamps bounds', () => {
  const macd = normalizeMacdParams({ fast: 30, slow: 12, signal: 9 });
  assert.ok(macd.fast < macd.slow);

  const rsi = normalizeRsiParams({ period: 14, threshold: 120, oversold: 80, overbought: 20 });
  assert.equal(rsi.threshold, 99);
  assert.equal(rsi.oversold, 30);
  assert.equal(rsi.overbought, 70);
});

test('evaluateIndicatorCondition detects MACD crosses and zero-line crosses', () => {
  const gc = evaluateIndicatorCondition(
    'macd',
    'macd_golden_cross',
    { fast: 12, slow: 26, signal: 9 },
    { dif: -0.5, dea: -0.2, hist: -0.3 },
    { dif: 0.1, dea: -0.05, hist: 0.15 },
  );
  assert.ok(gc);
  assert.equal(gc.referenceLevel, -0.05);
  assert.equal(gc.indicatorPayload.type, 'macd');

  const dc = evaluateIndicatorCondition(
    'macd',
    'macd_death_cross',
    { fast: 12, slow: 26, signal: 9 },
    { dif: 0.4, dea: 0.3 },
    { dif: 0.1, dea: 0.25 },
  );
  assert.ok(dc);

  const zu = evaluateIndicatorCondition(
    'macd',
    'macd_zero_up',
    { fast: 12, slow: 26, signal: 9 },
    { dif: -0.1, dea: -0.2 },
    { dif: 0.05, dea: -0.1 },
  );
  assert.ok(zu);
  assert.equal(zu.referenceLevel, 0);

  const zd = evaluateIndicatorCondition(
    'macd',
    'macd_zero_down',
    { fast: 12, slow: 26, signal: 9 },
    { dif: 0.2, dea: 0.3 },
    { dif: -0.01, dea: 0.2 },
  );
  assert.ok(zd);
  assert.equal(zd.referenceLevel, 0);
});

test('evaluateIndicatorCondition and evaluateIndicatorStep detect RSI threshold crosses with barCloseConfirm dedupe', () => {
  // Build series that drops then rebounds so RSI crosses down through 70
  const closes = [
    ...Array.from({ length: 20 }, (_, i) => 100 + i * 2),
    130,
    118,
    110,
  ];
  const bars = makeBars(closes);
  const snapBefore = computeLatestIndicatorSnapshot('rsi', bars.slice(0, 20), { period: 14, threshold: 70 });
  assert.ok(snapBefore && snapBefore.rsi > 70);

  const closedStep = evaluateIndicatorStep({
    sourceType: 'rsi',
    operator: 'rsi_cross_down',
    indicatorParams: { period: 14, threshold: 70 },
    barCloseConfirm: true,
    prevSnapshot: snapBefore,
    lastClosedBarOpenTime: bars[19].openTime,
    series: bars.slice(0, 23),
    bar: bars[22],
  });
  assert.equal(closedStep.triggers.length, 1);
  assert.equal(closedStep.triggers[0].barCloseConfirmed, true);
  assert.equal(closedStep.triggers[0].triggerLevel, 70);

  // Calling again on the same closed bar must not double-trigger
  const dupStep = evaluateIndicatorStep({
    sourceType: 'rsi',
    operator: 'rsi_cross_down',
    indicatorParams: { period: 14, threshold: 70 },
    barCloseConfirm: true,
    prevSnapshot: closedStep.nextPrevSnapshot,
    lastClosedBarOpenTime: closedStep.nextLastClosedBarOpenTime,
    series: bars.slice(0, 23),
    bar: bars[22],
  });
  assert.equal(dupStep.triggers.length, 0);
});
