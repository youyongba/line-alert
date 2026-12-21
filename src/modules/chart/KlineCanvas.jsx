import { useEffect, useMemo, useRef, useState } from "react";
import { BellPlus, Settings2 } from "lucide-react";
import {
  computeDrawingLevel,
  intervalToMs,
  isFutureExtrapolated,
  roundPrice
} from '@shared/alertMath.js';
import {
  computeMACD,
  computeRSI,
  formatMacdValue,
  formatRsiValue
} from '@shared/indicatorMath.js';
import {
  OPERATOR_LABELS
} from '@shared/constants.js';
import {
  computeAutoPriceRange,
  createInitialViewport,
  formatAxisTime,
  formatDateTime,
  formatPrice,
  generateNicePriceTicks,
  generateNiceTimeTicks,
  hitTestDrawings,
  inferPricePrecision,
  priceToY,
  timeToX,
  xToTime,
  yToPrice
} from '@utils/chartMath.js';
import {
  computePaneLayout,
  drawMacdPane,
  drawRsiPane
} from './indicatorCanvasRenderer.js';
const PRICE_AXIS_WIDTH = 78;
const TIME_AXIS_HEIGHT = 26;
const VOLUME_RATIO = 0.16;
function KlineCanvas(props) {
  const {
    symbol,
    interval,
    klines,
    loading,
    error,
    onRetry,
    drawings,
    selectedDrawingId,
    onSelectDrawing,
    triggers,
    tool,
    isAuthenticated,
    resetSignal,
    onRequireAuth,
    onHoverKline,
    onCreateDrawing,
    onUpdateDrawingCoords,
    onRequestLoadMore,
    indicators,
    onOpenIndicatorSettings,
    onCreateIndicatorAlert
  } = props;
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const indicatorDataRef = useRef({ macd: null, rsi: null });
  const layoutRef = useRef(computePaneLayout(500, TIME_AXIS_HEIGHT, indicators));
  const [hoverIdx, setHoverIdx] = useState(null);
  const [paneLayout, setPaneLayout] = useState(() => computePaneLayout(500, TIME_AXIS_HEIGHT, indicators));

  const macdData = useMemo(() => {
    if (!indicators?.macd?.enabled || klines.length === 0) return null;
    return computeMACD(klines, indicators.macd);
  }, [klines, indicators?.macd?.enabled, indicators?.macd?.fast, indicators?.macd?.slow, indicators?.macd?.signal]);

  const rsiSeries = useMemo(() => {
    if (!indicators?.rsi?.enabled || klines.length === 0) return null;
    return computeRSI(klines, indicators.rsi.period);
  }, [klines, indicators?.rsi?.enabled, indicators?.rsi?.period]);

  indicatorDataRef.current = { macd: macdData, rsi: rsiSeries };
  const viewportRef = useRef(null);
  const autoScaleRef = useRef(true);
  const lastSeriesKeyRef = useRef("");
  const sizeRef = useRef({ width: 800, height: 500 });
  const pointerRef = useRef({ x: 0, y: 0, inside: false });
  const draftAnchorRef = useRef(null);
  const liveDragDrawingRef = useRef(null);
  const dragRef = useRef(null);
  const hoverDrawingIdRef = useRef(null);
  const markerBoxesRef = useRef([]);
  const rafRef = useRef(null);
  const loadMoreCooldownRef = useRef(0);
  const [cursorStyle, setCursorStyle] = useState("crosshair");
  const [selectedMarker, setSelectedMarker] = useState(null);
  const [draftHint, setDraftHint] = useState(null);
  const scheduleDraw = () => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      renderFrame();
    });
  };
  useEffect(() => {
    draftAnchorRef.current = null;
    if (tool === "horizontal") {
      setDraftHint("\u6C34\u5E73\u7EBF\uFF1A\u5728\u56FE\u8868\u4E0A\u70B9\u51FB\u7B2C\u4E00\u4E2A\u951A\u70B9\u786E\u5B9A\u4EF7\u683C\u6C34\u5E73");
    } else if (tool === "trendline") {
      setDraftHint("\u8D8B\u52BF\u7EBF\uFF1A\u70B9\u51FB\u8D77\u70B9\u951A\u70B9\uFF0C\u518D\u70B9\u51FB\u7EC8\u70B9\u951A\u70B9\uFF08\u53EF\u62D6\u81F3\u53F3\u4FA7\u672A\u6765\u533A\u95F4\uFF09");
    } else {
      setDraftHint(null);
    }
    setCursorStyle(tool === "select" ? "crosshair" : "cell");
    scheduleDraw();
  }, [tool, symbol]);
  useEffect(() => {
    const key = `${symbol}:${interval}`;
    const rectW = containerRef.current?.clientWidth || sizeRef.current.width;
    const rectH = containerRef.current?.clientHeight || sizeRef.current.height;
    const nextLayout = computePaneLayout(rectH, TIME_AXIS_HEIGHT, indicators);
    layoutRef.current = nextLayout;
    setPaneLayout(nextLayout);
    if (klines.length === 0) {
      if (lastSeriesKeyRef.current !== key) {
        viewportRef.current = null;
        lastSeriesKeyRef.current = key;
      }
      scheduleDraw();
      return;
    }
    const plotW = Math.max(120, rectW - PRICE_AXIS_WIDTH);
    const plotH = Math.max(100, nextLayout.main.height);
    const initialBars = plotW < 420 ? 45 : 86;
    const initialFuture = plotW < 420 ? 8 : 22;
    if (!viewportRef.current || lastSeriesKeyRef.current !== key) {
      viewportRef.current = createInitialViewport(klines, interval, plotW, plotH, initialBars, initialFuture);
      autoScaleRef.current = true;
      lastSeriesKeyRef.current = key;
    } else {
      viewportRef.current.plotWidth = plotW;
      viewportRef.current.plotHeight = plotH;
      if (autoScaleRef.current) {
        const range = computeAutoPriceRange(klines, viewportRef.current);
        viewportRef.current.minPrice = range.minPrice;
        viewportRef.current.maxPrice = range.maxPrice;
      }
    }
    scheduleDraw();
  }, [
    symbol,
    interval,
    klines,
    drawings,
    selectedDrawingId,
    triggers,
    indicators?.macd?.enabled,
    indicators?.macd?.fast,
    indicators?.macd?.slow,
    indicators?.macd?.signal,
    indicators?.rsi?.enabled,
    indicators?.rsi?.period,
    indicators?.rsi?.overbought,
    indicators?.rsi?.oversold
  ]);
  useEffect(() => {
    if (resetSignal === 0 || klines.length === 0) return;
    const rectW = containerRef.current?.clientWidth || sizeRef.current.width;
    const rectH = containerRef.current?.clientHeight || sizeRef.current.height;
    const nextLayout = computePaneLayout(rectH, TIME_AXIS_HEIGHT, indicators);
    layoutRef.current = nextLayout;
    setPaneLayout(nextLayout);
    const plotW = Math.max(120, rectW - PRICE_AXIS_WIDTH);
    const plotH = Math.max(100, nextLayout.main.height);
    viewportRef.current = createInitialViewport(
      klines,
      interval,
      plotW,
      plotH,
      plotW < 420 ? 45 : 86,
      plotW < 420 ? 8 : 22
    );
    autoScaleRef.current = true;
    scheduleDraw();
  }, [resetSignal]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(240, Math.floor(entry.contentRect.height));
      sizeRef.current = { width: w, height: h };
      const nextLayout = computePaneLayout(h, TIME_AXIS_HEIGHT, propsRef.current.indicators);
      layoutRef.current = nextLayout;
      setPaneLayout(nextLayout);
      if (viewportRef.current) {
        viewportRef.current.plotWidth = Math.max(120, w - PRICE_AXIS_WIDTH);
        viewportRef.current.plotHeight = Math.max(100, nextLayout.main.height);
      }
      scheduleDraw();
    });
    ro.observe(container);
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => scheduleDraw(), 1e3);
    return () => window.clearInterval(id);
  }, []);
  function snapPoint(x, y, vp) {
    const { klines: bars, interval: itv, magnet: useMagnet } = propsRef.current;
    const rawTime = xToTime(x, vp);
    const rawPrice = Math.max(1e-8, yToPrice(y, vp));
    const step = intervalToMs(itv);
    const precision = bars.length > 0 ? inferPricePrecision(bars[bars.length - 1].close) : 2;
    if (!useMagnet || bars.length === 0) {
      return {
        time: Math.round(rawTime / Math.max(1e3, step / 4)) * Math.max(1e3, step / 4),
        price: roundPrice(rawPrice, precision)
      };
    }
    let nearest = null;
    let bestDx = 16;
    for (const k of bars) {
      const cx = timeToX(k.openTime + step / 2, vp);
      const dx = Math.abs(cx - x);
      if (dx < bestDx) {
        bestDx = dx;
        nearest = k;
      }
    }
    if (!nearest) {
      return { time: Math.round(rawTime), price: roundPrice(rawPrice, precision) };
    }
    const candidates = [nearest.open, nearest.high, nearest.low, nearest.close];
    let bestPrice = rawPrice;
    let bestDy = 18;
    for (const c of candidates) {
      const dy = Math.abs(priceToY(c, vp) - y);
      if (dy < bestDy) {
        bestDy = dy;
        bestPrice = c;
      }
    }
    return { time: nearest.openTime, price: roundPrice(bestPrice, precision) };
  }
  function renderFrame() {
    const canvas = canvasRef.current;
    const vp = viewportRef.current;
    if (!canvas) return;
    const { width, height } = sizeRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#0B0E11";
    ctx.fillRect(0, 0, width, height);
    if (!vp) {
      ctx.restore();
      return;
    }
    const { klines: bars, interval: itv, drawings: list, selectedDrawingId: selId, triggers: trigs, alertCountByDrawing: counts, indicators: inds } = propsRef.current;
    const layout = computePaneLayout(height, TIME_AXIS_HEIGHT, inds);
    layoutRef.current = layout;
    const plotW = vp.plotWidth;
    const plotH = layout.main.height;
    vp.plotHeight = plotH;
    const timeAxisTop = layout.timeAxisTop;
    const step = intervalToMs(itv);
    const leftTime = vp.rightTime - plotW * vp.msPerPx;
    const latestBar = bars.length > 0 ? bars[bars.length - 1] : null;
    const nowTime = latestBar ? Math.max(Date.now(), latestBar.openTime) : Date.now();
    const precision = latestBar ? inferPricePrecision(latestBar.close) : 2;
    const candleSlotPx = step / vp.msPerPx;
    const bodyWidth = Math.max(1.5, Math.min(24, candleSlotPx * 0.68));
    if (latestBar) {
      const nowX = timeToX(latestBar.openTime + step, vp);
      if (nowX < plotW) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.015)";
        ctx.fillRect(Math.max(0, nowX), 0, plotW - Math.max(0, nowX), plotH);
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, plotH);
    ctx.clip();
    const priceTicks = generateNicePriceTicks(vp.minPrice, vp.maxPrice, Math.max(4, Math.floor(plotH / 70)));
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const p of priceTicks) {
      const y = Math.round(priceToY(p, vp)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
    }
    ctx.stroke();
    const timeTicks = generateNiceTimeTicks(leftTime, vp.rightTime, plotW);
    ctx.beginPath();
    for (const t of timeTicks) {
      const x = Math.round(timeToX(t, vp)) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, plotH);
    }
    ctx.stroke();
    const volHeight = plotH * VOLUME_RATIO;
    let maxVol = 0;
    for (const k of bars) {
      if (k.closeTime < leftTime || k.openTime > vp.rightTime) continue;
      if (k.volume > maxVol) maxVol = k.volume;
    }
    if (maxVol > 0) {
      for (const k of bars) {
        if (k.closeTime < leftTime || k.openTime > vp.rightTime) continue;
        const cx = timeToX(k.openTime + step / 2, vp);
        const h = Math.max(1, k.volume / maxVol * (volHeight - 4));
        ctx.fillStyle = k.close >= k.open ? "rgba(14, 203, 129, 0.22)" : "rgba(246, 70, 93, 0.22)";
        ctx.fillRect(cx - bodyWidth / 2, plotH - h, bodyWidth, h);
      }
    }
    for (const k of bars) {
      if (k.closeTime < leftTime - step || k.openTime > vp.rightTime + step) continue;
      const cx = timeToX(k.openTime + step / 2, vp);
      const yOpen = priceToY(k.open, vp);
      const yClose = priceToY(k.close, vp);
      const yHigh = priceToY(k.high, vp);
      const yLow = priceToY(k.low, vp);
      const isUp = k.close >= k.open;
      const color = isUp ? "#0ECB81" : "#F6465D";
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const wx = Math.round(cx) + 0.5;
      ctx.moveTo(wx, yHigh);
      ctx.lineTo(wx, yLow);
      ctx.stroke();
      const top = Math.min(yOpen, yClose);
      const bh = Math.max(1.2, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyWidth / 2, top, bodyWidth, bh);
    }
    if (latestBar) {
      const ly = Math.round(priceToY(latestBar.close, vp)) + 0.5;
      const isUp = latestBar.close >= latestBar.open;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isUp ? "rgba(14, 203, 129, 0.55)" : "rgba(246, 70, 93, 0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(plotW, ly);
      ctx.stroke();
      ctx.restore();
    }
    const activeDrag = liveDragDrawingRef.current;
    const effectiveDrawings = list.map(
      (d) => activeDrag && activeDrag.id === d.id ? { ...d, t1: activeDrag.t1, p1: activeDrag.p1, t2: activeDrag.t2, p2: activeDrag.p2 } : d
    );
    const axisBadges = [];
    const placedLabels = [];
    for (const d of effectiveDrawings) {
      const isSelected = d.id === selId;
      const isHovered = d.id === hoverDrawingIdRef.current;
      const stroke = isSelected ? "#F0B90B" : d.color || (d.type === "horizontal" ? "#38BDF8" : "#3B82F6");
      const x1 = timeToX(d.t1, vp);
      const y1 = priceToY(d.p1, vp);
      const x2 = timeToX(d.t2, vp);
      const y2 = priceToY(d.type === "horizontal" ? d.p1 : d.p2, vp);
      const alertCnt = counts[d.id] ?? 0;
      const futureExt = isFutureExtrapolated(d, nowTime);
      const levelNow = computeDrawingLevel(d, nowTime);
      if (d.type === "trendline" && d.t1 !== d.t2) {
        const yLeft = priceToY(computeDrawingLevel(d, leftTime), vp);
        const yRight = priceToY(computeDrawingLevel(d, vp.rightTime), vp);
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = isSelected ? "rgba(240, 185, 11, 0.45)" : "rgba(59, 130, 246, 0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, yLeft);
        ctx.lineTo(plotW, yRight);
        ctx.stroke();
        ctx.restore();
      } else if (d.type === "horizontal") {
        ctx.save();
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = isSelected ? "rgba(240, 185, 11, 0.35)" : "rgba(56, 189, 248, 0.22)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.max(x1, x2), y1);
        ctx.lineTo(plotW, y1);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = isSelected ? 2.2 : isHovered ? 2 : 1.6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
      if (d.type === "trendline" && latestBar) {
        const nx = timeToX(latestBar.openTime + step / 2, vp);
        const ny = priceToY(levelNow, vp);
        if (nx >= 0 && nx <= plotW && ny >= 0 && ny <= plotH) {
          ctx.fillStyle = futureExt ? "#F0B90B" : stroke;
          ctx.beginPath();
          ctx.arc(nx, ny, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      const suffix = [
        alertCnt > 0 ? `${alertCnt}\u8B66\u62A5` : "",
        futureExt ? "\u5916\u63A8" : ""
      ].filter(Boolean).join(" \xB7 ");
      let text = suffix ? `${d.name} (${suffix})` : d.name;
      ctx.font = '500 11px "Public Sans", "Noto Sans SC", sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      const maxLabelW = Math.max(76, plotW - 24);
      let tw = ctx.measureText(text).width;
      if (tw > maxLabelW) {
        const shortSuffix = suffix ? ` (${suffix})` : "";
        let base = d.name;
        while (base.length > 2 && ctx.measureText(`${base}\u2026${shortSuffix}`).width > maxLabelW) {
          base = base.slice(0, -1);
        }
        text = `${base}\u2026${shortSuffix}`;
        tw = ctx.measureText(text).width;
      }
      const rightIs2 = x2 >= x1;
      const rx = rightIs2 ? x2 : x1;
      const ry = rightIs2 ? y2 : y1;
      const padX = 4;
      const boxH = 16;
      const fitsRight = rx + 10 + tw + padX <= plotW - 6;
      const labelX = fitsRight ? Math.max(8, rx + 10) : Math.max(8, Math.min(plotW - tw - 10, rx - tw - 8));
      const baseLabelY = fitsRight ? ry - 6 : ry - 14;
      let labelY = Math.max(18, Math.min(plotH - 8, baseLabelY));
      const overlaps = (lx, ly) => {
        const bx = lx - padX;
        const by = ly - 12;
        const bw = tw + padX * 2;
        return placedLabels.some(
          (o) => bx < o.x + o.w + 4 && bx + bw + 4 > o.x && by < o.y + o.h + 2 && by + boxH + 2 > o.y
        );
      };
      if (overlaps(labelX, labelY)) {
        const offsets = [-19, 19, -38, 38, -57, 57, -76, 76];
        for (const dy of offsets) {
          const cand = baseLabelY + dy;
          if (cand >= 18 && cand <= plotH - 8 && !overlaps(labelX, cand)) {
            labelY = cand;
            break;
          }
        }
      }
      placedLabels.push({ x: labelX - padX, y: labelY - 12, w: tw + padX * 2, h: boxH });
      ctx.fillStyle = "rgba(11, 14, 17, 0.86)";
      ctx.fillRect(labelX - padX, labelY - 12, tw + padX * 2, boxH);
      ctx.fillStyle = isSelected || futureExt ? "#F0B90B" : "#EAECEF";
      ctx.fillText(text, labelX, labelY);
      if (isSelected || isHovered) {
        for (const [ax, ay] of [
          [x1, y1],
          [x2, y2]
        ]) {
          ctx.fillStyle = "#0B0E11";
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ax, ay, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      if (isSelected || alertCnt > 0) {
        axisBadges.push({
          price: levelNow,
          color: isSelected ? "#F0B90B" : stroke,
          label: formatPrice(levelNow, precision),
          priority: isSelected ? 2 : 1
        });
      }
    }
    if (draftAnchorRef.current && pointerRef.current.inside) {
      const draft = draftAnchorRef.current;
      const snapped = snapPoint(pointerRef.current.x, pointerRef.current.y, vp);
      const x1 = timeToX(draft.t1, vp);
      const y1 = priceToY(draft.p1, vp);
      const x2 = timeToX(snapped.time, vp);
      const y2 = priceToY(draft.type === "horizontal" ? draft.p1 : snapped.price, vp);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "#F0B90B";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#F0B90B";
      ctx.beginPath();
      ctx.arc(x1, y1, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x2, y2, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    const boxes = [];
    const barByOpen = /* @__PURE__ */ new Map();
    for (const k of bars) barByOpen.set(k.openTime, k);
    for (const rec of trigs) {
      if (rec.symbol !== propsRef.current.symbol) continue;
      if (rec.sourceType && rec.sourceType !== "drawing") continue;
      const markerTime = rec.barCloseConfirmed ? rec.barOpenTime : rec.triggeredAt;
      if (markerTime < leftTime - step || markerTime > vp.rightTime + step) continue;
      const matchedBar = barByOpen.get(rec.barOpenTime);
      const mx = matchedBar ? timeToX(matchedBar.openTime + step / 2, vp) : timeToX(markerTime, vp);
      const isUp = rec.operator === "cross_up";
      const isDown = rec.operator === "cross_down";
      const anchorPrice = matchedBar ? isUp ? matchedBar.low : isDown ? matchedBar.high : rec.triggerPrice : rec.triggerPrice;
      const my = priceToY(anchorPrice, vp) + (isUp ? 14 : isDown ? -14 : 0);
      const color = rec.suppressed ? "#9AA4B2" : isUp ? "#0ECB81" : isDown ? "#F6465D" : "#F0B90B";
      ctx.save();
      ctx.translate(mx, my);
      ctx.fillStyle = rec.barCloseConfirmed ? color : "#0B0E11";
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (isUp) {
        ctx.moveTo(0, -6);
        ctx.lineTo(5.5, 5);
        ctx.lineTo(-5.5, 5);
        ctx.closePath();
      } else if (isDown) {
        ctx.moveTo(0, 6);
        ctx.lineTo(5.5, -5);
        ctx.lineTo(-5.5, -5);
        ctx.closePath();
      } else {
        ctx.moveTo(0, -6);
        ctx.lineTo(6, 0);
        ctx.lineTo(0, 6);
        ctx.lineTo(-6, 0);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      boxes.push({ x: mx, y: my, record: rec });
    }
    if (pointerRef.current.inside && pointerRef.current.x <= plotW && pointerRef.current.y <= timeAxisTop) {
      const px = Math.round(pointerRef.current.x) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(234, 236, 239, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, plotH);
      if (pointerRef.current.y <= plotH) {
        const py = Math.round(pointerRef.current.y) + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(plotW, py);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Draw optional MACD & RSI sub-panes synced to the same time axis
    const indData = indicatorDataRef.current;
    if (layout.macd && indData.macd) {
      const macdBoxes = drawMacdPane({
        ctx,
        pane: layout.macd,
        plotW,
        priceAxisWidth: PRICE_AXIS_WIDTH,
        bars,
        interval: itv,
        vp,
        leftTime,
        timeTicks,
        macdData: indData.macd,
        triggers: trigs,
        symbol: propsRef.current.symbol,
        bodyWidth,
        pointer: pointerRef.current,
      });
      for (const b of macdBoxes) boxes.push(b);
    }
    if (layout.rsi && indData.rsi) {
      const rsiBoxes = drawRsiPane({
        ctx,
        pane: layout.rsi,
        plotW,
        priceAxisWidth: PRICE_AXIS_WIDTH,
        bars,
        interval: itv,
        vp,
        leftTime,
        timeTicks,
        rsiSeries: indData.rsi,
        rsiParams: inds?.rsi,
        triggers: trigs,
        symbol: propsRef.current.symbol,
        pointer: pointerRef.current,
      });
      for (const b of rsiBoxes) boxes.push(b);
    }
    markerBoxesRef.current = boxes;

    // Right price axis and bottom time axis dividers
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotW + 0.5, 0);
    ctx.lineTo(plotW + 0.5, height);
    ctx.moveTo(0, timeAxisTop + 0.5);
    ctx.lineTo(width, timeAxisTop + 0.5);
    ctx.stroke();
    ctx.font = '400 11px "JetBrains Mono", monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#848E9C";
    for (const p of priceTicks) {
      const y = priceToY(p, vp);
      if (y < 10 || y > plotH - 10) continue;
      ctx.fillText(formatPrice(p, precision), plotW + 8, y);
    }
    axisBadges.sort((a, b) => a.priority - b.priority);
    for (const b of axisBadges) {
      const y = priceToY(b.price, vp);
      if (y < 8 || y > plotH - 8) continue;
      ctx.fillStyle = b.color;
      ctx.fillRect(plotW + 1, y - 9, PRICE_AXIS_WIDTH - 2, 18);
      ctx.fillStyle = "#0B0E11";
      ctx.font = '600 10.5px "JetBrains Mono", monospace';
      ctx.fillText(b.label, plotW + 7, y);
    }
    if (latestBar) {
      const y = Math.max(10, Math.min(plotH - 10, priceToY(latestBar.close, vp)));
      const isUp = latestBar.close >= latestBar.open;
      ctx.fillStyle = isUp ? "#0ECB81" : "#F6465D";
      ctx.fillRect(plotW + 1, y - 10, PRICE_AXIS_WIDTH - 2, 20);
      ctx.fillStyle = "#0B0E11";
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText(formatPrice(latestBar.close, precision), plotW + 7, y);
    }
    if (pointerRef.current.inside && pointerRef.current.x <= plotW && pointerRef.current.y <= timeAxisTop) {
      if (pointerRef.current.y <= plotH) {
        const hp = yToPrice(pointerRef.current.y, vp);
        const hy = pointerRef.current.y;
        ctx.fillStyle = "#2B3139";
        ctx.fillRect(plotW + 1, hy - 9, PRICE_AXIS_WIDTH - 2, 18);
        ctx.fillStyle = "#EAECEF";
        ctx.font = '500 10.5px "JetBrains Mono", monospace';
        ctx.fillText(formatPrice(hp, precision), plotW + 7, hy);
      }
      const ht = xToTime(pointerRef.current.x, vp);
      const label = formatDateTime(ht).slice(5);
      const lw = ctx.measureText(label).width + 12;
      const lx = Math.max(2, Math.min(plotW - lw - 2, pointerRef.current.x - lw / 2));
      ctx.fillStyle = "#2B3139";
      ctx.fillRect(lx, timeAxisTop + 3, lw, TIME_AXIS_HEIGHT - 6);
      ctx.fillStyle = "#EAECEF";
      ctx.textAlign = "center";
      ctx.fillText(label, lx + lw / 2, timeAxisTop + TIME_AXIS_HEIGHT / 2);
      ctx.textAlign = "left";
    }
    ctx.font = '400 11px "JetBrains Mono", monospace';
    ctx.fillStyle = "#848E9C";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const t of timeTicks) {
      const x = timeToX(t, vp);
      if (x < 30 || x > plotW - 30) continue;
      ctx.fillText(formatAxisTime(t, itv), x, timeAxisTop + TIME_AXIS_HEIGHT / 2);
    }
    ctx.restore();
  }
  function getLocalPos(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function updateHoveredKline(x, vp) {
    const { klines: bars, interval: itv } = propsRef.current;
    if (bars.length === 0 || x < 0 || x > vp.plotWidth) {
      onHoverKline(null);
      setHoverIdx(null);
      return;
    }
    const t = xToTime(x, vp);
    const step = intervalToMs(itv);
    let lo = 0;
    let hi = bars.length - 1;
    let found = null;
    let foundIdx = null;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      const k = bars[mid];
      if (t >= k.openTime && t < k.openTime + step) {
        found = k;
        foundIdx = mid;
        break;
      }
      if (t < k.openTime) hi = mid - 1;
      else lo = mid + 1;
    }
    onHoverKline(found);
    setHoverIdx(foundIdx);
  }
  function handlePointerDown(e) {
    if (e.button !== 0) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const { x, y } = getLocalPos(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (x > vp.plotWidth && y <= vp.plotHeight) {
      autoScaleRef.current = false;
      dragRef.current = {
        mode: "price-scale",
        startX: x,
        startY: y,
        startRightTime: vp.rightTime,
        startMinPrice: vp.minPrice,
        startMaxPrice: vp.maxPrice,
        moved: false
      };
      setCursorStyle("ns-resize");
      return;
    }
    if (y > layoutRef.current.timeAxisTop) return;
    if (y > vp.plotHeight) {
      for (const mb of markerBoxesRef.current) {
        if (Math.hypot(x - mb.x, y - mb.y) <= 10) {
          setSelectedMarker(mb.record);
          return;
        }
      }
      setSelectedMarker(null);
      dragRef.current = {
        mode: "pan",
        startX: x,
        startY: y,
        startRightTime: vp.rightTime,
        startMinPrice: vp.minPrice,
        startMaxPrice: vp.maxPrice,
        moved: false
      };
      setCursorStyle("grabbing");
      return;
    }
    if (tool === "horizontal" || tool === "trendline") {
      if (!isAuthenticated) {
        onRequireAuth();
        return;
      }
      const snapped = snapPoint(x, y, vp);
      if (!draftAnchorRef.current) {
        draftAnchorRef.current = { t1: snapped.time, p1: snapped.price, type: tool };
        setDraftHint(
          tool === "horizontal" ? "\u70B9\u51FB\u7B2C\u4E8C\u4E2A\u951A\u70B9\u786E\u5B9A\u6C34\u5E73\u7EBF\u8D77\u6B62\u8303\u56F4" : "\u70B9\u51FB\u7EC8\u70B9\u951A\u70B9\u5B8C\u6210\u8D8B\u52BF\u7EBF\uFF08\u652F\u6301\u843D\u5728\u53F3\u4FA7\u672A\u6765\u533A\u95F4\uFF09"
        );
        scheduleDraw();
        return;
      }
      const first = draftAnchorRef.current;
      draftAnchorRef.current = null;
      const step = intervalToMs(interval);
      let t2 = snapped.time;
      if (first.type === "trendline" && Math.abs(t2 - first.t1) < step / 4) {
        t2 = first.t1 + step * 8;
      }
      if (first.type === "horizontal" && Math.abs(t2 - first.t1) < step / 4) {
        t2 = first.t1 + step * 16;
      }
      onCreateDrawing({
        type: first.type,
        t1: first.t1,
        p1: first.p1,
        t2,
        p2: first.type === "horizontal" ? first.p1 : snapped.price
      });
      setDraftHint(null);
      scheduleDraw();
      return;
    }
    for (const mb of markerBoxesRef.current) {
      if (Math.hypot(x - mb.x, y - mb.y) <= 10) {
        setSelectedMarker(mb.record);
        return;
      }
    }
    setSelectedMarker(null);
    const hit = hitTestDrawings(x, y, drawings, vp);
    if (hit) {
      const target = drawings.find((d) => d.id === hit.drawingId);
      onSelectDrawing(hit.drawingId);
      if (target) {
        dragRef.current = {
          mode: hit.part,
          startX: x,
          startY: y,
          startRightTime: vp.rightTime,
          startMinPrice: vp.minPrice,
          startMaxPrice: vp.maxPrice,
          drawingId: target.id,
          origDrawing: { t1: target.t1, p1: target.p1, t2: target.t2, p2: target.p2, type: target.type },
          moved: false
        };
        setCursorStyle(hit.part === "line" ? "grabbing" : "move");
      }
      scheduleDraw();
      return;
    }
    onSelectDrawing(null);
    dragRef.current = {
      mode: "pan",
      startX: x,
      startY: y,
      startRightTime: vp.rightTime,
      startMinPrice: vp.minPrice,
      startMaxPrice: vp.maxPrice,
      moved: false
    };
    setCursorStyle("grabbing");
  }
  function handlePointerMove(e) {
    const vp = viewportRef.current;
    if (!vp) return;
    const { x, y } = getLocalPos(e);
    pointerRef.current = { x, y, inside: true };
    const drag = dragRef.current;
    if (drag) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (Math.hypot(dx, dy) > 2) drag.moved = true;
      if (drag.mode === "pan") {
        vp.rightTime = drag.startRightTime - dx * vp.msPerPx;
        if (autoScaleRef.current) {
          const range = computeAutoPriceRange(klines, vp);
          vp.minPrice = range.minPrice;
          vp.maxPrice = range.maxPrice;
        } else {
          const pricePerPx = (drag.startMaxPrice - drag.startMinPrice) / vp.plotHeight;
          vp.minPrice = drag.startMinPrice + dy * pricePerPx;
          vp.maxPrice = drag.startMaxPrice + dy * pricePerPx;
        }
        if (klines.length > 0 && onRequestLoadMore) {
          const leftTime = vp.rightTime - vp.plotWidth * vp.msPerPx;
          const now = Date.now();
          if (leftTime < klines[0].openTime && now - loadMoreCooldownRef.current > 1500) {
            loadMoreCooldownRef.current = now;
            onRequestLoadMore(klines[0].openTime);
          }
        }
      } else if (drag.mode === "price-scale") {
        const factor = Math.exp(dy * 5e-3);
        const mid = (drag.startMinPrice + drag.startMaxPrice) / 2;
        const half = Math.max((drag.startMaxPrice - drag.startMinPrice) / 2 * factor, mid * 5e-4);
        vp.minPrice = Math.max(0, mid - half);
        vp.maxPrice = mid + half;
      } else if (drag.origDrawing && drag.drawingId) {
        const orig = drag.origDrawing;
        const snapped = snapPoint(x, y, vp);
        if (drag.mode === "anchor1") {
          liveDragDrawingRef.current = {
            id: drag.drawingId,
            t1: snapped.time,
            p1: snapped.price,
            t2: orig.t2,
            p2: orig.type === "horizontal" ? snapped.price : orig.p2
          };
        } else if (drag.mode === "anchor2") {
          liveDragDrawingRef.current = {
            id: drag.drawingId,
            t1: orig.t1,
            p1: orig.type === "horizontal" ? snapped.price : orig.p1,
            t2: snapped.time,
            p2: snapped.price
          };
        } else if (drag.mode === "line") {
          const dt = dx * vp.msPerPx;
          const dp = -dy * ((vp.maxPrice - vp.minPrice) / vp.plotHeight);
          const precision = klines.length > 0 ? inferPricePrecision(klines[klines.length - 1].close) : 2;
          const np1 = Math.max(1e-8, roundPrice(orig.p1 + dp, precision));
          const np2 = orig.type === "horizontal" ? np1 : Math.max(1e-8, roundPrice(orig.p2 + dp, precision));
          liveDragDrawingRef.current = {
            id: drag.drawingId,
            t1: orig.t1 + dt,
            p1: np1,
            t2: orig.t2 + dt,
            p2: np2
          };
        }
      }
      scheduleDraw();
      return;
    }
    if (x > vp.plotWidth && y <= vp.plotHeight) {
      setCursorStyle("ns-resize");
    } else if (tool === "select") {
      const hit = hitTestDrawings(x, y, drawings, vp);
      hoverDrawingIdRef.current = hit ? hit.drawingId : null;
      if (hit) {
        setCursorStyle(hit.part === "line" ? "grab" : "move");
      } else {
        setCursorStyle("crosshair");
      }
    } else {
      setCursorStyle("cell");
    }
    updateHoveredKline(x, vp);
    scheduleDraw();
  }
  function handlePointerUp(e) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && drag.moved && liveDragDrawingRef.current && drag.drawingId) {
      const next = liveDragDrawingRef.current;
      liveDragDrawingRef.current = null;
      onUpdateDrawingCoords(drag.drawingId, {
        t1: next.t1,
        p1: next.p1,
        t2: next.t2,
        p2: next.p2
      });
    } else {
      liveDragDrawingRef.current = null;
    }
    setCursorStyle(tool === "select" ? "crosshair" : "cell");
    scheduleDraw();
  }
  function handlePointerLeave() {
    pointerRef.current.inside = false;
    hoverDrawingIdRef.current = null;
    onHoverKline(null);
    setHoverIdx(null);
    scheduleDraw();
  }
  function handleWheel(e) {
    e.preventDefault();
    const vp = viewportRef.current;
    if (!vp) return;
    const { x } = getLocalPos(e);
    const step = intervalToMs(interval);
    const anchorX = Math.max(0, Math.min(vp.plotWidth, x));
    const anchorTime = xToTime(anchorX, vp);
    const zoomFactor = e.deltaY > 0 ? 1.14 : 0.88;
    const minMsPerPx = 15 * step / vp.plotWidth;
    const maxMsPerPx = 500 * step / vp.plotWidth;
    const nextMsPerPx = Math.max(minMsPerPx, Math.min(maxMsPerPx, vp.msPerPx * zoomFactor));
    vp.msPerPx = nextMsPerPx;
    vp.rightTime = anchorTime + (vp.plotWidth - anchorX) * nextMsPerPx;
    if (autoScaleRef.current) {
      const range = computeAutoPriceRange(klines, vp);
      vp.minPrice = range.minPrice;
      vp.maxPrice = range.maxPrice;
    }
    scheduleDraw();
  }
  function handleDoubleClick(e) {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX - rect.left > vp.plotWidth) {
      autoScaleRef.current = true;
      const range = computeAutoPriceRange(klines, vp);
      vp.minPrice = range.minPrice;
      vp.maxPrice = range.maxPrice;
      scheduleDraw();
    }
  }
  const activeIdx = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < klines.length
    ? hoverIdx
    : klines.length - 1;
  const readoutDif = macdData && activeIdx >= 0 ? macdData.dif[activeIdx] : null;
  const readoutDea = macdData && activeIdx >= 0 ? macdData.dea[activeIdx] : null;
  const readoutHist = macdData && activeIdx >= 0 ? macdData.hist[activeIdx] : null;
  const readoutRsi = rsiSeries && activeIdx >= 0 ? rsiSeries[activeIdx] : null;

  return <div ref={containerRef} className="relative flex-1 min-w-0 min-h-[360px] bg-[#0B0E11] overflow-hidden select-none">
      <canvas
    ref={canvasRef}
    data-testid="kline-canvas"
    aria-label={`${symbol} ${interval} K \u7EBF\u4E3B\u56FE`}
    onPointerDown={handlePointerDown}
    onPointerMove={handlePointerMove}
    onPointerUp={handlePointerUp}
    onPointerLeave={handlePointerLeave}
    onWheel={handleWheel}
    onDoubleClick={handleDoubleClick}
    className={`block w-full h-full touch-none ${cursorStyle === "cell" ? "cursor-cell" : cursorStyle === "grab" ? "cursor-grab" : cursorStyle === "grabbing" ? "cursor-grabbing" : cursorStyle === "move" ? "cursor-move" : cursorStyle === "ns-resize" ? "cursor-ns-resize" : "cursor-crosshair"}`}
  />

      {paneLayout.macd && indicators?.macd?.enabled && (
        <div
          className="absolute left-2 right-[86px] flex flex-wrap items-center justify-between gap-2 pointer-events-none"
          style={{ top: `${paneLayout.macd.top + 4}px` }}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums bg-[#0D1117]/85 px-1.5 py-0.5 rounded">
            <span className="text-[#EAECEF] font-semibold">
              MACD({indicators.macd.fast},{indicators.macd.slow},{indicators.macd.signal})
            </span>
            <span className="text-[#F0B90B]">DIF {formatMacdValue(readoutDif)}</span>
            <span className="text-[#38BDF8]">DEA {formatMacdValue(readoutDea)}</span>
            <span className={readoutHist !== null && readoutHist >= 0 ? "text-[#0ECB81]" : "text-[#F6465D]"}>
              柱 {formatMacdValue(readoutHist)}
            </span>
          </div>
          <div className="flex items-center gap-1 pointer-events-auto">
            {onOpenIndicatorSettings && (
              <button
                type="button"
                onClick={() => onOpenIndicatorSettings("macd")}
                aria-label="设置 MACD 参数"
                title="设置 MACD 参数"
                className="h-5 px-1.5 rounded bg-[#181D25]/90 hover:bg-[#1E242E] border border-white/[0.10] text-[10px] text-[#9AA4B2] hover:text-[#EAECEF] inline-flex items-center gap-1"
              >
                <Settings2 className="w-3 h-3" />
                <span className="hidden sm:inline">参数</span>
              </button>
            )}
            {onCreateIndicatorAlert && (
              <button
                type="button"
                onClick={() => onCreateIndicatorAlert("macd")}
                aria-label="创建 MACD Webhook 警报"
                className="h-5 px-1.5 rounded bg-[#181D25]/90 hover:bg-[#1E242E] border border-[#F0B90B]/35 text-[10px] text-[#F0B90B] inline-flex items-center gap-1"
              >
                <BellPlus className="w-3 h-3" />
                <span>警报</span>
              </button>
            )}
          </div>
        </div>
      )}

      {paneLayout.rsi && indicators?.rsi?.enabled && (
        <div
          className="absolute left-2 right-[86px] flex flex-wrap items-center justify-between gap-2 pointer-events-none"
          style={{ top: `${paneLayout.rsi.top + 4}px` }}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums bg-[#0D1117]/85 px-1.5 py-0.5 rounded">
            <span className="text-[#EAECEF] font-semibold">
              RSI({indicators.rsi.period})
            </span>
            <span className="text-[#A78BFA]">{formatRsiValue(readoutRsi)}</span>
            <span className="text-[#76808F] hidden sm:inline">
              参考 {indicators.rsi.oversold}/{indicators.rsi.overbought}
            </span>
          </div>
          <div className="flex items-center gap-1 pointer-events-auto">
            {onOpenIndicatorSettings && (
              <button
                type="button"
                onClick={() => onOpenIndicatorSettings("rsi")}
                aria-label="设置 RSI 参数"
                title="设置 RSI 参数"
                className="h-5 px-1.5 rounded bg-[#181D25]/90 hover:bg-[#1E242E] border border-white/[0.10] text-[10px] text-[#9AA4B2] hover:text-[#EAECEF] inline-flex items-center gap-1"
              >
                <Settings2 className="w-3 h-3" />
                <span className="hidden sm:inline">参数</span>
              </button>
            )}
            {onCreateIndicatorAlert && (
              <button
                type="button"
                onClick={() => onCreateIndicatorAlert("rsi")}
                aria-label="创建 RSI Webhook 警报"
                className="h-5 px-1.5 rounded bg-[#181D25]/90 hover:bg-[#1E242E] border border-[#A78BFA]/45 text-[10px] text-[#A78BFA] inline-flex items-center gap-1"
              >
                <BellPlus className="w-3 h-3" />
                <span>警报</span>
              </button>
            )}
          </div>
        </div>
      )}

      {draftHint && <div className="pointer-events-none absolute top-3 left-3 px-3 py-1.5 rounded-md bg-[#181D25]/95 border border-[#F0B90B]/40 text-xs text-[#EAECEF]">
          {draftHint}
        </div>}

      {selectedMarker && <div className="absolute top-3 right-24 w-72 rounded-lg bg-[#181D25] border border-white/[0.14] p-3.5 shadow-xl z-20">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold text-[#EAECEF] leading-snug">
              {selectedMarker.alertName}
            </p>
            <button
    type="button"
    onClick={() => setSelectedMarker(null)}
    className="text-xs text-[#9AA4B2] hover:text-[#EAECEF] shrink-0"
    aria-label="关闭触发详情"
  >
              关闭
            </button>
          </div>
          <dl className="mt-2.5 grid grid-cols-2 gap-y-1.5 gap-x-3 text-[11px] font-mono tabular-nums">
            <dt className="text-[#9AA4B2] font-sans">算子 / 方式</dt>
            <dd className="text-[#EAECEF] font-sans text-right">
              {OPERATOR_LABELS[selectedMarker.operator] || selectedMarker.operator} · {selectedMarker.barCloseConfirmed ? "\u6536\u7EBF\u786E\u8BA4" : "\u5B9E\u65F6\u89E6\u8FBE"}
            </dd>
            <dt className="text-[#9AA4B2] font-sans">触发价格</dt>
            <dd className="text-[#EAECEF] text-right">{formatPrice(selectedMarker.triggerPrice)}</dd>
            {selectedMarker.payload?.indicator?.type === "macd" ? (
              <>
                <dt className="text-[#9AA4B2] font-sans">DIF / DEA</dt>
                <dd className="text-[#EAECEF] text-right">
                  {formatMacdValue(selectedMarker.payload.indicator.dif)} / {formatMacdValue(selectedMarker.payload.indicator.dea)}
                </dd>
              </>
            ) : selectedMarker.payload?.indicator?.type === "rsi" ? (
              <>
                <dt className="text-[#9AA4B2] font-sans">RSI / 阈值</dt>
                <dd className="text-[#EAECEF] text-right">
                  {formatRsiValue(selectedMarker.payload.indicator.rsi)} / {selectedMarker.payload.indicator.threshold}
                </dd>
              </>
            ) : (
              <>
                <dt className="text-[#9AA4B2] font-sans">触发水平</dt>
                <dd className="text-[#EAECEF] text-right">{formatPrice(selectedMarker.triggerLevel)}</dd>
              </>
            )}
            <dt className="text-[#9AA4B2] font-sans">触发时间</dt>
            <dd className="text-[#EAECEF] text-right">{formatDateTime(selectedMarker.triggeredAt, true).slice(5)}</dd>
          </dl>
          {selectedMarker.suppressed && selectedMarker.suppressReason && <p className="mt-2 text-[11px] text-[#F0B90B] leading-relaxed">
              {selectedMarker.suppressReason}
            </p>}
        </div>}

      {loading && klines.length === 0 && <div className="absolute inset-0 bg-[#0B0E11]/80 flex items-center justify-center">
          <p className="text-sm text-[#9AA4B2]">正在加载币安 {symbol} 历史 K 线...</p>
        </div>}

      {error && klines.length === 0 && <div className="absolute inset-0 bg-[#0B0E11]/90 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-[#F6465D] max-w-md">{error}</p>
          <button
    type="button"
    onClick={onRetry}
    className="h-9 px-4 rounded-md bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.12] text-xs text-[#EAECEF]"
  >
            重新加载
          </button>
        </div>}
    </div>;
}
export {
  KlineCanvas
};
