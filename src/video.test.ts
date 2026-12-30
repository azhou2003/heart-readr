import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBox, maxSamplingRate, rateLabel, sampledFrameCount, samplingInterval, sourcePoint } from "./video.ts";

test("sampling offers whole-number rates using the original source FPS", () => {
  assert.equal(maxSamplingRate(29.9997), 30);
  assert.equal(samplingInterval(29.9997, 30), 1);
  assert.equal(samplingInterval(29.9997, 5), 29.9997 / 5);
  assert.equal(rateLabel(30, 5, false), "5 readings/sec · every 6 frames");
  assert.equal(rateLabel(24, 5, false), "5 readings/sec");
  assert.equal(rateLabel(29.9997, 5, true), "≈ 5 readings/sec");
  assert.equal(rateLabel(29.9997, 30, false), "≈ 30 readings/sec · every frame");
  assert.equal(sampledFrameCount(14, samplingInterval(29.9997, 5)), 2);
});

test("sample totals round to the nearest whole frame with a minimum of one", () => {
  assert.equal(sampledFrameCount(8, 2), 4);
  assert.equal(sampledFrameCount(8, 3), 3);
  assert.equal(sampledFrameCount(8, 6), 1);
  assert.equal(sampledFrameCount(8, 16), 1);
  assert.equal(sampledFrameCount(1, 10), 1);
  assert.equal(sampledFrameCount(10, 4), 3);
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
