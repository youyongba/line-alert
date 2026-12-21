import test from "node:test";
import assert from "node:assert/strict";
import {
  distanceToSegment,
  formatPrice,
  hitTestDrawings,
  priceToY,
  timeToX,
  xToTime,
  yToPrice
} from "./chartMath.js";
const vp = {
  rightTime: 1e6,
  msPerPx: 1e3,
  minPrice: 6e4,
  maxPrice: 7e4,
  plotWidth: 1e3,
  plotHeight: 500
};
test("time and price projections round-trip cleanly including future coordinates", () => {
  const futureTime = 1e6;
  const x = timeToX(futureTime, vp);
  assert.equal(x, 1e3);
  assert.equal(xToTime(x, vp), futureTime);
  const midTime = 5e5;
  assert.equal(timeToX(midTime, vp), 500);
  assert.equal(xToTime(250, vp), 25e4);
  assert.equal(priceToY(65e3, vp), 250);
  assert.equal(yToPrice(100, vp), 68e3);
});
test("hitTestDrawings distinguishes anchors from line body", () => {
  const drawings = [
    {
      id: "d1",
      type: "trendline",
      t1: 2e5,
      p1: 62e3,
      t2: 8e5,
      p2: 68e3
    }
  ];
  const x1 = timeToX(2e5, vp);
  const y1 = priceToY(62e3, vp);
  const hitAnchor = hitTestDrawings(x1 + 2, y1 - 1, drawings, vp);
  assert.equal(hitAnchor?.part, "anchor1");
  assert.equal(hitAnchor?.drawingId, "d1");
  const xm = timeToX(5e5, vp);
  const ym = priceToY(65e3, vp);
  const hitLine = hitTestDrawings(xm, ym + 3, drawings, vp);
  assert.equal(hitLine?.part, "line");
  const miss = hitTestDrawings(xm, ym + 80, drawings, vp);
  assert.equal(miss, null);
});
test("distanceToSegment and formatPrice behave accurately", () => {
  assert.equal(distanceToSegment(5, 3, 0, 0, 10, 0), 3);
  assert.equal(distanceToSegment(15, 0, 0, 0, 10, 0), 5);
  assert.equal(formatPrice(68432.1), "68432.10");
  assert.equal(formatPrice(0.123456), "0.12346");
});
