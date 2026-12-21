import { intervalToMs } from "../../shared/alertMath.js";
function timeToX(time, vp) {
  if (vp.msPerPx <= 0) return vp.plotWidth;
  return vp.plotWidth - (vp.rightTime - time) / vp.msPerPx;
}
function xToTime(x, vp) {
  return vp.rightTime - (vp.plotWidth - x) * vp.msPerPx;
}
function priceToY(price, vp) {
  const span = vp.maxPrice - vp.minPrice;
  if (span <= 0) return vp.plotHeight / 2;
  return vp.plotHeight - (price - vp.minPrice) / span * vp.plotHeight;
}
function yToPrice(y, vp) {
  const span = vp.maxPrice - vp.minPrice;
  if (vp.plotHeight <= 0) return vp.minPrice;
  return vp.minPrice + (vp.plotHeight - y) / vp.plotHeight * span;
}
function computeAutoPriceRange(klines, vp, extraPrices = [], paddingRatio = 0.14) {
  const leftTime = vp.rightTime - vp.plotWidth * vp.msPerPx;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < klines.length; i++) {
    const k = klines[i];
    if (k.closeTime < leftTime || k.openTime > vp.rightTime) continue;
    if (k.low < min) min = k.low;
    if (k.high > max) max = k.high;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    const tail = klines.slice(-40);
    for (const k of tail) {
      if (k.low < min) min = k.low;
      if (k.high > max) max = k.high;
    }
  }
  for (const p of extraPrices) {
    if (!Number.isFinite(p) || p <= 0) continue;
    if (Number.isFinite(min) && Number.isFinite(max)) {
      const mid = (min + max) / 2;
      if (Math.abs(p - mid) <= mid * 0.25) {
        if (p < min) min = p;
        if (p > max) max = p;
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { minPrice: 0, maxPrice: 100 };
  }
  const span = Math.max(max - min, max * 2e-3, 1e-8);
  return {
    minPrice: Math.max(0, min - span * paddingRatio),
    maxPrice: max + span * paddingRatio
  };
}
function createInitialViewport(klines, interval, plotWidth, plotHeight, visibleBars = 90, futureOffsetBars = 20) {
  const step = intervalToMs(interval);
  const safeWidth = Math.max(200, plotWidth);
  const safeHeight = Math.max(120, plotHeight);
  const lastTime = klines.length > 0 ? klines[klines.length - 1].openTime : Date.now();
  const msPerPx = visibleBars * step / safeWidth;
  const rightTime = lastTime + futureOffsetBars * step;
  const { minPrice, maxPrice } = computeAutoPriceRange(klines, {
    rightTime,
    msPerPx,
    plotWidth: safeWidth
  });
  return { rightTime, msPerPx, minPrice, maxPrice, plotWidth: safeWidth, plotHeight: safeHeight };
}
function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function distanceToInfiniteLine(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(px - x1, py - y1);
  return Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len;
}
function hitTestDrawings(px, py, drawings, vp, anchorRadius = 11, lineTolerance = 8) {
  let best = null;
  for (const d of drawings) {
    const x1 = timeToX(d.t1, vp);
    const y1 = priceToY(d.p1, vp);
    const x2 = timeToX(d.t2, vp);
    const y2 = priceToY(d.type === "horizontal" ? d.p1 : d.p2, vp);
    const d1 = Math.hypot(px - x1, py - y1);
    if (d1 <= anchorRadius && (!best || d1 < best.distance)) {
      best = { drawingId: d.id, part: "anchor1", distance: d1 - 2 };
      continue;
    }
    const d2 = Math.hypot(px - x2, py - y2);
    if (d2 <= anchorRadius && (!best || d2 < best.distance)) {
      best = { drawingId: d.id, part: "anchor2", distance: d2 - 2 };
      continue;
    }
    const dl = d.type === "horizontal" ? distanceToSegment(px, py, x1, y1, x2, y2) : Math.min(
      distanceToSegment(px, py, x1, y1, x2, y2),
      distanceToInfiniteLine(px, py, x1, y1, x2, y2) + 2
    );
    if (dl <= lineTolerance && (!best || dl < best.distance)) {
      best = { drawingId: d.id, part: "line", distance: dl };
    }
  }
  return best;
}
function generateNicePriceTicks(min, max, targetCount = 7) {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [];
  const rawStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let niceNorm = 1;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  else niceNorm = 10;
  const step = niceNorm * mag;
  const first = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = first; v <= max + step * 1e-6; v += step) {
    ticks.push(v);
    if (ticks.length > 30) break;
  }
  return ticks;
}
const NICE_TIME_STEPS_MS = [
  6e4,
  5 * 6e4,
  15 * 6e4,
  30 * 6e4,
  60 * 6e4,
  2 * 60 * 6e4,
  4 * 60 * 6e4,
  6 * 60 * 6e4,
  12 * 60 * 6e4,
  24 * 60 * 6e4,
  2 * 24 * 60 * 6e4,
  7 * 24 * 60 * 6e4,
  14 * 24 * 60 * 6e4,
  30 * 24 * 60 * 6e4
];
function generateNiceTimeTicks(leftTime, rightTime, plotWidth) {
  const span = rightTime - leftTime;
  if (span <= 0 || plotWidth <= 0) return [];
  const minPxSpacing = 110;
  const maxTicks = Math.max(2, Math.floor(plotWidth / minPxSpacing));
  const rawStep = span / maxTicks;
  const step = NICE_TIME_STEPS_MS.find((s) => s >= rawStep) ?? NICE_TIME_STEPS_MS[NICE_TIME_STEPS_MS.length - 1];
  const first = Math.ceil(leftTime / step) * step;
  const ticks = [];
  for (let t = first; t <= rightTime; t += step) {
    ticks.push(t);
    if (ticks.length > 30) break;
  }
  return ticks;
}
function inferPricePrecision(price) {
  const abs = Math.abs(price);
  if (abs === 0) return 2;
  if (abs >= 1e3) return 2;
  if (abs >= 100) return 2;
  if (abs >= 10) return 3;
  if (abs >= 1) return 4;
  if (abs >= 0.01) return 5;
  return 6;
}
function formatPrice(price, precision) {
  if (!Number.isFinite(price)) return "--";
  const p = precision ?? inferPricePrecision(price);
  return price.toFixed(p);
}
function formatVolume(vol) {
  if (!Number.isFinite(vol)) return "--";
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(2)}K`;
  return vol.toFixed(2);
}
function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}
function formatAxisTime(ts, interval) {
  const d = new Date(ts);
  const mo = pad2(d.getMonth() + 1);
  const da = pad2(d.getDate());
  const hh = pad2(d.getHours());
  const mm = pad2(d.getMinutes());
  if (interval === "1d" || interval === "3d" || interval === "1w") {
    return `${mo}-${da}`;
  }
  if (hh === "00" && mm === "00") {
    return `${mo}-${da}`;
  }
  return `${hh}:${mm}`;
}
function formatDateTime(ts, withSeconds = false) {
  if (ts === null || ts === void 0 || !Number.isFinite(ts)) return "\u2014";
  const d = new Date(ts);
  const yr = d.getFullYear();
  const mo = pad2(d.getMonth() + 1);
  const da = pad2(d.getDate());
  const hh = pad2(d.getHours());
  const mm = pad2(d.getMinutes());
  if (!withSeconds) return `${yr}-${mo}-${da} ${hh}:${mm}`;
  const ss = pad2(d.getSeconds());
  return `${yr}-${mo}-${da} ${hh}:${mm}:${ss}`;
}
function toLocalDateTimeInput(ts) {
  if (ts === null || !Number.isFinite(ts)) return "";
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function fromLocalDateTimeInput(value) {
  if (!value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}
export {
  computeAutoPriceRange,
  createInitialViewport,
  distanceToInfiniteLine,
  distanceToSegment,
  formatAxisTime,
  formatDateTime,
  formatPrice,
  formatVolume,
  fromLocalDateTimeInput,
  generateNicePriceTicks,
  generateNiceTimeTicks,
  hitTestDrawings,
  inferPricePrecision,
  priceToY,
  timeToX,
  toLocalDateTimeInput,
  xToTime,
  yToPrice
};
