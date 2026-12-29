import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultInterval, makeBox, rateLabel, sourcePoint } from "./video.ts";

test("sampling uses whole frame intervals without rounding FPS", () => {
  assert.equal(defaultInterval(30), 6);
  assert.equal(defaultInterval(24), 5);
  assert.equal(defaultInterval(30000 / 1001), 6);
  assert.equal(defaultInterval(4), 1);
  assert.equal(defaultInterval(60), 12);
  assert.match(rateLabel(24, 5, false), /^4.8 readings\/sec · every 5 frames$/);
  assert.match(rateLabel(30000 / 1001, 6, true), /^≈ 4.995 readings\/sec · every 6 frames$/);
});

test("portrait video rejects padded starts and clamps a reverse drag at the image edge", () => {
  const view = { left: 14, top: 20, width: 800, height: 450 };
  const source = { width: 360, height: 720 };
  assert.equal(sourcePoint(view, source, { x: 200, y: 200 }), null);
  const start = sourcePoint(view, source, { x: 470.25, y: 245 })!;
  const end = sourcePoint(view, source, { x: 10, y: 1 }, true)!;
  assert.deepEqual(makeBox(start, end), [0, 0, 270, 360]);
});

test("wide video maps through top and bottom letterboxing", () => {
  const view = { left: 30, top: 60, width: 400, height: 400 };
  const source = { width: 1600, height: 800 };
  assert.equal(sourcePoint(view, source, { x: 32, y: 103 }), null);
  const start = sourcePoint(view, source, { x: 80, y: 210 })!;
  const end = sourcePoint(view, source, { x: 230.2, y: 285.2 })!;
  assert.deepEqual(makeBox(start, end), [200, 200, 801, 501]);
});
