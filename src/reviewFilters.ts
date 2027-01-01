import type { Reading } from "./desktop";

export type ReviewScope = "pending" | "flagged" | "all";

export function reviewRows<T extends Pick<Reading, "reason" | "status">>(
  rows: T[], show: ReviewScope, flagType: string,
) {
  const flags = rows.filter(row => row.reason);
  const pending = flags.filter(row => row.status === "pending");
  const scope = show === "flagged" ? flags : pending;
  const counts = new Map<string, number>();
  for (const row of flags) {
    if (row.reason) counts.set(row.reason, 0);
  }
  for (const row of scope) {
    if (row.reason) counts.set(row.reason, (counts.get(row.reason) ?? 0) + 1);
  }
  const options = [{ value: "", label: "All types", count: scope.length }];
  if (counts.has("Low confidence") && counts.size > 1) {
    options.push({ value: "other", label: "All except low confidence", count: scope.length - counts.get("Low confidence")! });
  }
  for (const reason of [...counts.keys()].sort()) {
    options.push({ value: reason, label: reason, count: counts.get(reason)! });
  }
  const visible = show === "all" ? rows : !flagType ? scope : scope.filter(row =>
    flagType === "other" ? row.reason !== "Low confidence" : row.reason === flagType);
  return { flags, pending, visible, options };
}
