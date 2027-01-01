import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewRows } from "./reviewFilters.ts";

const rows = [
  { reason: "Low confidence", status: "pending" },
  { reason: "Tracking uncertain", status: "pending" },
  { reason: "No reading", status: "corrected" },
  { reason: null, status: "accepted" },
] as const;

test("flag type respects review scope and retains empty filters after resolution", () => {
  const pending = reviewRows([...rows], "pending", "Low confidence");
  assert.deepEqual(pending.visible, [rows[0]]);
  assert.equal(pending.pending.length, 2);
  assert.equal(pending.options.find(option => option.value === "No reading")?.count, 0);
  assert.deepEqual(reviewRows([...rows], "pending", "other").visible, [rows[1]]);
  assert.deepEqual(reviewRows([...rows], "flagged", "other").visible, [rows[1], rows[2]]);
  assert.deepEqual(reviewRows([...rows], "flagged", "No reading").visible, [rows[2]]);
  assert.deepEqual(reviewRows([...rows], "all", "Low confidence").visible, rows);
});
