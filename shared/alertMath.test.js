import test from "node:test";
import assert from "node:assert/strict";
import {
  checkCooldown,
  checkValidityWindow,
  computeDrawingLevel,
  countMissedBars,
  evaluateAlertStep,
  evaluateCrossing,
  intervalToMs,
  isFutureExtrapolated
} from "./alertMath.js";
test("horizontal drawing returns constant price regardless of time", () => {
  const line = {
    type: "horizontal",
    t1: 1e3,
    p1: 68500,
    t2: 2e3,
    p2: 68500
  };
  assert.equal(computeDrawingLevel(line, 0), 68500);
  assert.equal(computeDrawingLevel(line, 1500), 68500);
  assert.equal(computeDrawingLevel(line, 999999), 68500);
  assert.equal(isFutureExtrapolated(line, 500), false);
});
test("trendline interpolates and extrapolates linearly", () => {
  const line = {
    type: "trendline",
    t1: 0,
    p1: 100,
    t2: 1e3,
    p2: 200
  };
  assert.equal(computeDrawingLevel(line, 500), 150);
  assert.equal(computeDrawingLevel(line, 1500), 250);
  assert.equal(computeDrawingLevel(line, -500), 50);
  assert.equal(isFutureExtrapolated(line, 800), true);
  assert.equal(isFutureExtrapolated(line, 1e3), false);
});
test("evaluateCrossing enforces strict cross_up, cross_down, and touch semantics", () => {
  assert.equal(evaluateCrossing("cross_up", 99, 100, 101, 100), true);
  assert.equal(evaluateCrossing("cross_up", 100, 100, 101, 100), true);
  assert.equal(evaluateCrossing("cross_up", 101, 100, 105, 100), false);
  assert.equal(evaluateCrossing("cross_up", 99, 100, 100, 100), false);
  assert.equal(evaluateCrossing("cross_down", 101, 100, 99, 100), true);
  assert.equal(evaluateCrossing("cross_down", 100, 100, 99, 100), true);
  assert.equal(evaluateCrossing("cross_down", 99, 100, 95, 100), false);
  assert.equal(evaluateCrossing("touch", 98, 100, 100, 100), true);
  assert.equal(evaluateCrossing("touch", 98, 100, 102, 100), true);
  assert.equal(evaluateCrossing("touch", 102, 100, 98, 100), true);
  assert.equal(evaluateCrossing("touch", 98, 100, 99, 100), false);
});
test("sloping trendline evaluates each step with its own level(t)", () => {
  const line = {
    type: "trendline",
    t1: 0,
    p1: 110,
    t2: 100,
    p2: 90
  };
  const step1 = evaluateAlertStep({
    drawing: line,
    operator: "cross_up",
    barCloseConfirm: false,
    prev: null,
    lastBarOpenTime: null,
    lastBarClosePrice: null,
    lastBarCloseTime: null,
    lastClosedBarOpenTime: null,
    bar: { openTime: 0, closeTime: 200, close: 100, isClosed: false },
    evalTime: 0
  });
  assert.equal(step1.triggers.length, 0);
  const step2 = evaluateAlertStep({
    drawing: line,
    operator: "cross_up",
    barCloseConfirm: false,
    prev: step1.nextPrev,
    lastBarOpenTime: step1.nextLastBarOpenTime,
    lastBarClosePrice: step1.nextLastBarClosePrice,
    lastBarCloseTime: step1.nextLastBarCloseTime,
    lastClosedBarOpenTime: step1.nextLastClosedBarOpenTime,
    bar: { openTime: 0, closeTime: 200, close: 100, isClosed: false },
    evalTime: 100
  });
  assert.equal(step2.triggers.length, 1);
  assert.equal(step2.triggers[0].triggerLevel, 90);
  assert.equal(step2.triggers[0].triggerPrice, 100);
});
test("bar-close alert uses theoretical bar.closeTime rather than delayed evalTime and triggers once", () => {
  const line = {
    type: "trendline",
    t1: 0,
    p1: 100,
    t2: 1e3,
    p2: 200
  };
  const prev = { price: 90, time: 0 };
  const intrabar = evaluateAlertStep({
    drawing: line,
    operator: "cross_up",
    barCloseConfirm: true,
    prev,
    lastBarOpenTime: 1,
    lastBarClosePrice: 95,
    lastBarCloseTime: 500,
    lastClosedBarOpenTime: 0,
    bar: { openTime: 1, closeTime: 500, close: 300, isClosed: false },
    evalTime: 250
  });
  assert.equal(intrabar.triggers.length, 0);
  const closed = evaluateAlertStep({
    drawing: line,
    operator: "cross_up",
    barCloseConfirm: true,
    prev: intrabar.nextPrev,
    lastBarOpenTime: intrabar.nextLastBarOpenTime,
    lastBarClosePrice: intrabar.nextLastBarClosePrice,
    lastBarCloseTime: intrabar.nextLastBarCloseTime,
    lastClosedBarOpenTime: intrabar.nextLastClosedBarOpenTime,
    bar: { openTime: 1, closeTime: 500, close: 160, isClosed: true },
    evalTime: 900
  });
  assert.equal(closed.triggers.length, 1);
  assert.equal(closed.triggers[0].triggerLevel, 150);
  assert.equal(closed.triggers[0].barCloseConfirmed, true);
  const duplicate = evaluateAlertStep({
    drawing: line,
    operator: "cross_up",
    barCloseConfirm: true,
    prev: closed.nextPrev,
    lastBarOpenTime: closed.nextLastBarOpenTime,
    lastBarClosePrice: closed.nextLastBarClosePrice,
    lastBarCloseTime: closed.nextLastBarCloseTime,
    lastClosedBarOpenTime: closed.nextLastClosedBarOpenTime,
    bar: { openTime: 1, closeTime: 500, close: 160, isClosed: true },
    evalTime: 910
  });
  assert.equal(duplicate.triggers.length, 0);
});
test("bar-close alert supports implicit close when next bar arrives", () => {
  const line = {
    type: "horizontal",
    t1: 0,
    p1: 100,
    t2: 1e3,
    p2: 100
  };
  const nextTick = evaluateAlertStep({
    drawing: line,
    operator: "cross_up",
    barCloseConfirm: true,
    prev: { price: 95, time: 0 },
    lastBarOpenTime: 6e4,
    lastBarClosePrice: 105,
    lastBarCloseTime: 119999,
    lastClosedBarOpenTime: 0,
    bar: { openTime: 12e4, closeTime: 179999, close: 99, isClosed: false },
    evalTime: 120100
  });
  assert.equal(nextTick.triggers.length, 1);
  assert.equal(nextTick.triggers[0].barOpenTime, 6e4);
  assert.equal(nextTick.triggers[0].triggerPrice, 105);
  assert.equal(nextTick.triggers[0].barCloseConfirmed, true);
});
test("cooldown window anchors strictly to lastSentAt", () => {
  const sentAt = 1e4;
  assert.equal(checkCooldown(sentAt, 60, 4e4).suppressed, true);
  assert.equal(checkCooldown(sentAt, 60, 4e4).remainingSec, 30);
  assert.equal(checkCooldown(sentAt, 60, 7e4).suppressed, false);
  assert.equal(checkCooldown(null, 60, 1e4).suppressed, false);
});
test("validity window and interval backfill calculations", () => {
  assert.equal(checkValidityWindow(100, 200, 50), "not_started");
  assert.equal(checkValidityWindow(100, 200, 150), "active");
  assert.equal(checkValidityWindow(100, 200, 201), "expired");
  assert.equal(intervalToMs("4h"), 144e5);
  assert.equal(countMissedBars(0, "1m", 3e5), 6);
});
