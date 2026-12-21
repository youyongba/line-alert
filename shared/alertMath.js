const INTERVAL_MS_MAP = {
  "1m": 6e4,
  "3m": 3 * 6e4,
  "5m": 5 * 6e4,
  "15m": 15 * 6e4,
  "30m": 30 * 6e4,
  "1h": 60 * 6e4,
  "2h": 2 * 60 * 6e4,
  "4h": 4 * 60 * 6e4,
  "6h": 6 * 60 * 6e4,
  "8h": 8 * 60 * 6e4,
  "12h": 12 * 60 * 6e4,
  "1d": 24 * 60 * 6e4,
  "3d": 3 * 24 * 60 * 6e4,
  "1w": 7 * 24 * 60 * 6e4
};
function intervalToMs(interval) {
  return INTERVAL_MS_MAP[interval];
}
function computeDrawingLevel(drawing, t) {
  if (drawing.type === "horizontal") {
    return drawing.p1;
  }
  const dt = drawing.t2 - drawing.t1;
  if (dt === 0) {
    return drawing.p2;
  }
  return drawing.p1 + (drawing.p2 - drawing.p1) * (t - drawing.t1) / dt;
}
function isFutureExtrapolated(drawing, referenceTime) {
  if (drawing.type !== "trendline") {
    return false;
  }
  return drawing.t1 > referenceTime || drawing.t2 > referenceTime;
}
function evaluateCrossing(operator, prevPrice, prevLevel, currPrice, currLevel) {
  switch (operator) {
    case "cross_up":
      return prevPrice <= prevLevel && currPrice > currLevel;
    case "cross_down":
      return prevPrice >= prevLevel && currPrice < currLevel;
    case "touch":
      return currPrice === currLevel || prevPrice < prevLevel && currPrice > currLevel || prevPrice > prevLevel && currPrice < currLevel;
  }
}
function evaluateAlertStep(input) {
  const {
    drawing,
    operator,
    barCloseConfirm,
    bar,
    evalTime,
    isBackfill = false
  } = input;
  let prev = input.prev;
  let lastClosedBarOpenTime = input.lastClosedBarOpenTime;
  const triggers = [];
  if (barCloseConfirm) {
    if (input.lastBarOpenTime !== null && input.lastBarClosePrice !== null && input.lastBarCloseTime !== null && bar.openTime > input.lastBarOpenTime && lastClosedBarOpenTime !== input.lastBarOpenTime) {
      const implicitCloseTime = input.lastBarCloseTime;
      const implicitClosePrice = input.lastBarClosePrice;
      const currLevel2 = computeDrawingLevel(drawing, implicitCloseTime);
      if (prev !== null) {
        const prevLevel = computeDrawingLevel(drawing, prev.time);
        if (evaluateCrossing(operator, prev.price, prevLevel, implicitClosePrice, currLevel2)) {
          triggers.push({
            triggerPrice: implicitClosePrice,
            triggerLevel: currLevel2,
            barOpenTime: input.lastBarOpenTime,
            barCloseTime: implicitCloseTime,
            barCloseConfirmed: true
          });
        }
      }
      prev = { price: implicitClosePrice, time: implicitCloseTime };
      lastClosedBarOpenTime = input.lastBarOpenTime;
    }
    if (bar.isClosed && lastClosedBarOpenTime !== bar.openTime) {
      const tClose = bar.closeTime;
      const currLevel2 = computeDrawingLevel(drawing, tClose);
      if (prev !== null) {
        const prevLevel = computeDrawingLevel(drawing, prev.time);
        if (evaluateCrossing(operator, prev.price, prevLevel, bar.close, currLevel2)) {
          triggers.push({
            triggerPrice: bar.close,
            triggerLevel: currLevel2,
            barOpenTime: bar.openTime,
            barCloseTime: tClose,
            barCloseConfirmed: true
          });
        }
      }
      prev = { price: bar.close, time: tClose };
      lastClosedBarOpenTime = bar.openTime;
    }
    return {
      triggers,
      nextPrev: prev,
      nextLastBarOpenTime: bar.openTime,
      nextLastBarClosePrice: bar.close,
      nextLastBarCloseTime: bar.closeTime,
      nextLastClosedBarOpenTime: lastClosedBarOpenTime
    };
  }
  if (isBackfill) {
    return {
      triggers,
      nextPrev: prev,
      nextLastBarOpenTime: Math.max(input.lastBarOpenTime ?? 0, bar.openTime),
      nextLastBarClosePrice: bar.close,
      nextLastBarCloseTime: bar.closeTime,
      nextLastClosedBarOpenTime: lastClosedBarOpenTime
    };
  }
  const tEval = evalTime;
  const currLevel = computeDrawingLevel(drawing, tEval);
  if (prev !== null) {
    const prevLevel = computeDrawingLevel(drawing, prev.time);
    const prevRel = Math.sign(prev.price - prevLevel);
    const currRel = Math.sign(bar.close - currLevel);
    if (prevRel !== currRel || currRel === 0) {
      if (evaluateCrossing(operator, prev.price, prevLevel, bar.close, currLevel)) {
        triggers.push({
          triggerPrice: bar.close,
          triggerLevel: currLevel,
          barOpenTime: bar.openTime,
          barCloseTime: bar.closeTime,
          barCloseConfirmed: false
        });
      }
    }
  }
  return {
    triggers,
    nextPrev: { price: bar.close, time: tEval },
    nextLastBarOpenTime: bar.openTime,
    nextLastBarClosePrice: bar.close,
    nextLastBarCloseTime: bar.closeTime,
    nextLastClosedBarOpenTime: bar.isClosed ? bar.openTime : lastClosedBarOpenTime
  };
}
function checkCooldown(lastSentAt, cooldownSec, now) {
  if (lastSentAt === null || cooldownSec <= 0) {
    return { suppressed: false, remainingSec: 0, reason: null };
  }
  const elapsedMs = now - lastSentAt;
  const windowMs = cooldownSec * 1e3;
  if (elapsedMs < windowMs) {
    const remainingSec = Math.max(1, Math.ceil((windowMs - elapsedMs) / 1e3));
    return {
      suppressed: true,
      remainingSec,
      reason: `\u51B7\u5374\u7A97\u53E3\u5185\u6291\u5236\u91CD\u590D\u63A8\u9001\uFF08\u5269\u4F59 ${remainingSec} \u79D2\uFF09`
    };
  }
  return { suppressed: false, remainingSec: 0, reason: null };
}
function checkValidityWindow(validFrom, validUntil, now) {
  if (validUntil !== null && now > validUntil) {
    return "expired";
  }
  if (validFrom !== null && now < validFrom) {
    return "not_started";
  }
  return "active";
}
function countMissedBars(lastSeenOpenTime, interval, now, maxBars = 200) {
  if (lastSeenOpenTime === null) {
    return 0;
  }
  const step = intervalToMs(interval);
  const diff = Math.floor((now - lastSeenOpenTime) / step);
  if (diff <= 0) {
    return 0;
  }
  return Math.min(diff + 1, maxBars);
}
function roundPrice(value, decimals = 8) {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}
export {
  checkCooldown,
  checkValidityWindow,
  computeDrawingLevel,
  countMissedBars,
  evaluateAlertStep,
  evaluateCrossing,
  intervalToMs,
  isFutureExtrapolated,
  roundPrice
};
