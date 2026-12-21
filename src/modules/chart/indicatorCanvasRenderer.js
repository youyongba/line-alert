import {
  formatMacdValue,
  formatRsiValue,
} from '@shared/indicatorMath.js';
import { intervalToMs } from '@shared/alertMath.js';
import { timeToX } from '@utils/chartMath.js';

/**
 * Computes vertical pane layout inside the chart canvas so main K-line plot
 * and optional MACD/RSI sub-panes share the exact same horizontal time axis.
 */
export function computePaneLayout(totalHeight, timeAxisHeight, indicators) {
  const usable = Math.max(160, totalHeight - timeAxisHeight);
  const showMacd = Boolean(indicators?.macd?.enabled);
  const showRsi = Boolean(indicators?.rsi?.enabled);

  if (showMacd && showRsi) {
    const mainH = Math.max(120, Math.floor(usable * 0.56));
    const macdH = Math.max(70, Math.floor(usable * 0.22));
    const rsiH = Math.max(70, usable - mainH - macdH);
    return {
      main: { top: 0, height: mainH },
      macd: { top: mainH, height: macdH },
      rsi: { top: mainH + macdH, height: rsiH },
      timeAxisTop: mainH + macdH + rsiH,
    };
  }

  if (showMacd) {
    const mainH = Math.max(120, Math.floor(usable * 0.72));
    const macdH = Math.max(76, usable - mainH);
    return {
      main: { top: 0, height: mainH },
      macd: { top: mainH, height: macdH },
      rsi: null,
      timeAxisTop: mainH + macdH,
    };
  }

  if (showRsi) {
    const mainH = Math.max(120, Math.floor(usable * 0.72));
    const rsiH = Math.max(76, usable - mainH);
    return {
      main: { top: 0, height: mainH },
      macd: null,
      rsi: { top: mainH, height: rsiH },
      timeAxisTop: mainH + rsiH,
    };
  }

  return {
    main: { top: 0, height: usable },
    macd: null,
    rsi: null,
    timeAxisTop: usable,
  };
}

/**
 * Draws the MACD sub-pane (histogram, DIF, DEA, zero line, right-axis scale,
 * and indicator trigger markers).
 */
export function drawMacdPane({
  ctx,
  pane,
  plotW,
  priceAxisWidth,
  bars,
  interval,
  vp,
  leftTime,
  timeTicks,
  macdData,
  triggers,
  symbol,
  bodyWidth,
  pointer,
}) {
  const { top, height } = pane;
  const headerOffset = 24;
  const innerTop = top + headerOffset;
  const innerH = Math.max(24, height - headerOffset - 6);
  const step = intervalToMs(interval);

  // Subtle pane background tint and top divider
  ctx.fillStyle = '#0D1117';
  ctx.fillRect(0, top, plotW, height);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, top + 0.5);
  ctx.lineTo(plotW + priceAxisWidth, top + 0.5);
  ctx.stroke();

  // Vertical time grid lines aligned with main plot
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.beginPath();
  for (const t of timeTicks) {
    const x = Math.round(timeToX(t, vp)) + 0.5;
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + height);
  }
  ctx.stroke();

  // Find symmetric visible min/max
  let maxAbs = 0;
  let lastIdx = -1;
  for (let i = 0; i < bars.length; i++) {
    const k = bars[i];
    const d = macdData.dif[i];
    const s = macdData.dea[i];
    const h = macdData.hist[i];
    if (d !== null || s !== null || h !== null) {
      lastIdx = i;
    }
    if (k.closeTime < leftTime - step || k.openTime > vp.rightTime + step) continue;
    if (d !== null && Math.abs(d) > maxAbs) maxAbs = Math.abs(d);
    if (s !== null && Math.abs(s) > maxAbs) maxAbs = Math.abs(s);
    if (h !== null && Math.abs(h) > maxAbs) maxAbs = Math.abs(h);
  }
  if (maxAbs <= 0) maxAbs = 1;
  const bound = maxAbs * 1.18;
  const valToY = (v) => innerTop + innerH / 2 - (v / bound) * (innerH / 2);
  const yToVal = (y) => ((innerTop + innerH / 2 - y) / (innerH / 2)) * bound;
  const zeroY = Math.round(valToY(0)) + 0.5;

  // Clip plot area
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top + 1, plotW, height - 1);
  ctx.clip();

  // Zero baseline
  ctx.save();
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.moveTo(0, zeroY);
  ctx.lineTo(plotW, zeroY);
  ctx.stroke();
  ctx.restore();

  // Histogram bars
  let prevHist = null;
  for (let i = 0; i < bars.length; i++) {
    const h = macdData.hist[i];
    if (h === null) {
      prevHist = null;
      continue;
    }
    const k = bars[i];
    if (k.closeTime < leftTime - step || k.openTime > vp.rightTime + step) {
      prevHist = h;
      continue;
    }
    const cx = timeToX(k.openTime + step / 2, vp);
    const y = valToY(h);
    const isPos = h >= 0;
    const expanding = prevHist === null || Math.abs(h) >= Math.abs(prevHist);
    ctx.fillStyle = isPos
      ? expanding ? 'rgba(14, 203, 129, 0.65)' : 'rgba(14, 203, 129, 0.30)'
      : expanding ? 'rgba(246, 70, 93, 0.65)' : 'rgba(246, 70, 93, 0.30)';
    const barTop = Math.min(zeroY, y);
    const barH = Math.max(1, Math.abs(y - zeroY));
    ctx.fillRect(cx - bodyWidth / 2, barTop, bodyWidth, barH);
    prevHist = h;
  }

  // Helper to stroke continuous series
  const strokeSeries = (series, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < bars.length; i++) {
      const v = series[i];
      if (v === null) {
        started = false;
        continue;
      }
      const k = bars[i];
      if (k.closeTime < leftTime - step * 2 || k.openTime > vp.rightTime + step * 2) {
        started = false;
        continue;
      }
      const x = timeToX(k.openTime + step / 2, vp);
      const y = valToY(v);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  };

  strokeSeries(macdData.dea, '#38BDF8');
  strokeSeries(macdData.dif, '#F0B90B');

  // MACD trigger markers
  const markerBoxes = [];
  for (const rec of triggers) {
    if (rec.symbol !== symbol || rec.sourceType !== 'macd') continue;
    const markerTime = rec.barCloseConfirmed ? rec.barOpenTime : rec.triggeredAt;
    if (markerTime < leftTime - step || markerTime > vp.rightTime + step) continue;
    const val = rec.payload?.indicator?.dif;
    if (!Number.isFinite(val)) continue;
    const mx = timeToX(rec.barOpenTime + step / 2, vp);
    const my = valToY(val);
    const isBull = rec.operator === 'macd_golden_cross' || rec.operator === 'macd_zero_up';
    const color = rec.suppressed ? '#9AA4B2' : isBull ? '#0ECB81' : '#F6465D';
    ctx.save();
    ctx.translate(mx, my);
    ctx.fillStyle = rec.barCloseConfirmed ? color : '#0B0E11';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    markerBoxes.push({ x: mx, y: my, record: rec });
  }

  // Vertical & horizontal crosshair inside MACD pane
  if (pointer.inside && pointer.x <= plotW && pointer.y >= 0 && pointer.y <= pane.top + pane.height) {
    const px = Math.round(pointer.x) + 0.5;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(234, 236, 239, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, top + height);
    if (pointer.y >= top && pointer.y <= top + height) {
      const py = Math.round(pointer.y) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(plotW, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  // Compute badge positions first to prevent overlapping right-axis scale labels
  const badgeYs = [];
  const hasLatestDif = lastIdx >= 0 && macdData.dif[lastIdx] !== null;
  const latestDifVal = hasLatestDif ? macdData.dif[lastIdx] : 0;
  const latestDifY = hasLatestDif
    ? Math.max(top + 10, Math.min(top + height - 10, valToY(latestDifVal)))
    : null;
  if (latestDifY !== null) badgeYs.push(latestDifY);

  const isHoveringPane =
    pointer.inside && pointer.x <= plotW && pointer.y >= top && pointer.y <= top + height;
  if (isHoveringPane) badgeYs.push(pointer.y);

  const overlapsBadge = (ty) => badgeYs.some((by) => Math.abs(ty - by) < 13);

  // Right-axis labels
  ctx.font = '400 10.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#848E9C';
  const topTickY = valToY(bound * 0.75);
  const botTickY = valToY(-bound * 0.75);
  if (!overlapsBadge(topTickY)) ctx.fillText(formatMacdValue(bound * 0.75), plotW + 8, topTickY);
  if (!overlapsBadge(zeroY)) ctx.fillText('0', plotW + 8, zeroY);
  if (!overlapsBadge(botTickY)) ctx.fillText(formatMacdValue(-bound * 0.75), plotW + 8, botTickY);

  // Latest DIF badge on axis
  if (latestDifY !== null) {
    ctx.fillStyle = '#F0B90B';
    ctx.fillRect(plotW + 1, latestDifY - 8, priceAxisWidth - 2, 16);
    ctx.fillStyle = '#0B0E11';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillText(formatMacdValue(latestDifVal), plotW + 6, latestDifY);
  }

  // Hover readout badge on axis
  if (isHoveringPane) {
    const hv = yToVal(pointer.y);
    ctx.fillStyle = '#2B3139';
    ctx.fillRect(plotW + 1, pointer.y - 8, priceAxisWidth - 2, 16);
    ctx.fillStyle = '#EAECEF';
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillText(formatMacdValue(hv), plotW + 6, pointer.y);
  }

  return markerBoxes;
}

/**
 * Draws the RSI sub-pane (0..100 scale, overbought/oversold bands, RSI line,
 * right-axis ticks, latest badge, and indicator trigger markers).
 */
export function drawRsiPane({
  ctx,
  pane,
  plotW,
  priceAxisWidth,
  bars,
  interval,
  vp,
  leftTime,
  timeTicks,
  rsiSeries,
  rsiParams,
  triggers,
  symbol,
  pointer,
}) {
  const { top, height } = pane;
  const headerOffset = 24;
  const innerTop = top + headerOffset;
  const innerH = Math.max(24, height - headerOffset - 6);
  const step = intervalToMs(interval);
  const ob = rsiParams?.overbought ?? 70;
  const os = rsiParams?.oversold ?? 30;

  // Pane background & top border
  ctx.fillStyle = '#0D1117';
  ctx.fillRect(0, top, plotW, height);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, top + 0.5);
  ctx.lineTo(plotW + priceAxisWidth, top + 0.5);
  ctx.stroke();

  // Vertical time grid lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.beginPath();
  for (const t of timeTicks) {
    const x = Math.round(timeToX(t, vp)) + 0.5;
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + height);
  }
  ctx.stroke();

  const valToY = (v) => innerTop + innerH - (v / 100) * innerH;
  const yToVal = (y) => Math.max(0, Math.min(100, ((innerTop + innerH - y) / innerH) * 100));

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top + 1, plotW, height - 1);
  ctx.clip();

  // Subtle shaded band between oversold & overbought
  const yOb = valToY(ob);
  const yOs = valToY(os);
  ctx.fillStyle = 'rgba(167, 139, 250, 0.05)';
  ctx.fillRect(0, yOb, plotW, Math.max(0, yOs - yOb));

  // Reference dashed lines
  ctx.save();
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = 'rgba(246, 70, 93, 0.38)';
  ctx.beginPath();
  ctx.moveTo(0, Math.round(yOb) + 0.5);
  ctx.lineTo(plotW, Math.round(yOb) + 0.5);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(14, 203, 129, 0.38)';
  ctx.beginPath();
  ctx.moveTo(0, Math.round(yOs) + 0.5);
  ctx.lineTo(plotW, Math.round(yOs) + 0.5);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.beginPath();
  const yMid = Math.round(valToY(50)) + 0.5;
  ctx.moveTo(0, yMid);
  ctx.lineTo(plotW, yMid);
  ctx.stroke();
  ctx.restore();

  // RSI line
  ctx.strokeStyle = '#A78BFA';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let started = false;
  let lastIdx = -1;
  for (let i = 0; i < bars.length; i++) {
    const v = rsiSeries[i];
    if (v === null) {
      started = false;
      continue;
    }
    lastIdx = i;
    const k = bars[i];
    if (k.closeTime < leftTime - step * 2 || k.openTime > vp.rightTime + step * 2) {
      started = false;
      continue;
    }
    const x = timeToX(k.openTime + step / 2, vp);
    const y = valToY(v);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();

  // RSI trigger markers
  const markerBoxes = [];
  for (const rec of triggers) {
    if (rec.symbol !== symbol || rec.sourceType !== 'rsi') continue;
    const markerTime = rec.barCloseConfirmed ? rec.barOpenTime : rec.triggeredAt;
    if (markerTime < leftTime - step || markerTime > vp.rightTime + step) continue;
    const val = rec.payload?.indicator?.rsi;
    if (!Number.isFinite(val)) continue;
    const mx = timeToX(rec.barOpenTime + step / 2, vp);
    const my = valToY(val);
    const isBull = rec.operator === 'rsi_cross_up';
    const color = rec.suppressed ? '#9AA4B2' : isBull ? '#0ECB81' : '#F6465D';
    ctx.save();
    ctx.translate(mx, my);
    ctx.fillStyle = rec.barCloseConfirmed ? color : '#0B0E11';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    markerBoxes.push({ x: mx, y: my, record: rec });
  }

  // Vertical & horizontal crosshair
  if (pointer.inside && pointer.x <= plotW && pointer.y >= 0 && pointer.y <= pane.top + pane.height) {
    const px = Math.round(pointer.x) + 0.5;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(234, 236, 239, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, top + height);
    if (pointer.y >= top && pointer.y <= top + height) {
      const py = Math.round(pointer.y) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(plotW, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();

  // Compute badge positions first to prevent overlapping right-axis scale labels
  const badgeYs = [];
  const hasLatestRsi = lastIdx >= 0 && rsiSeries[lastIdx] !== null;
  const latestRsiVal = hasLatestRsi ? rsiSeries[lastIdx] : 0;
  const latestRsiY = hasLatestRsi
    ? Math.max(top + 10, Math.min(top + height - 10, valToY(latestRsiVal)))
    : null;
  if (latestRsiY !== null) badgeYs.push(latestRsiY);

  const isHoveringPane =
    pointer.inside && pointer.x <= plotW && pointer.y >= top && pointer.y <= top + height;
  if (isHoveringPane) badgeYs.push(pointer.y);

  const overlapsBadge = (ty) => badgeYs.some((by) => Math.abs(ty - by) < 13);

  // Right-axis labels
  ctx.font = '400 10.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#848E9C';
  if (!overlapsBadge(yOb)) ctx.fillText(String(ob), plotW + 8, yOb);
  if (!overlapsBadge(yMid)) ctx.fillText('50', plotW + 8, yMid);
  if (!overlapsBadge(yOs)) ctx.fillText(String(os), plotW + 8, yOs);

  // Latest RSI badge
  if (latestRsiY !== null) {
    ctx.fillStyle = '#A78BFA';
    ctx.fillRect(plotW + 1, latestRsiY - 8, priceAxisWidth - 2, 16);
    ctx.fillStyle = '#0B0E11';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillText(formatRsiValue(latestRsiVal), plotW + 6, latestRsiY);
  }

  // Hover readout badge
  if (isHoveringPane) {
    const hv = yToVal(pointer.y);
    ctx.fillStyle = '#2B3139';
    ctx.fillRect(plotW + 1, pointer.y - 8, priceAxisWidth - 2, 16);
    ctx.fillStyle = '#EAECEF';
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillText(formatRsiValue(hv), plotW + 6, pointer.y);
  }

  return markerBoxes;
}
