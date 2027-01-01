// The Analytics custom range: no maximum length, and weekly points on long charts.
import assert from "node:assert/strict";
import test from "node:test";

import { averagesByWeek, canApplyRange, countsByWeek, showWeekly } from "../lib/analytics-range.ts";

const THREE_YEARS = 1096;
const START = Date.UTC(2024, 0, 1);
const iso = (i) => new Date(START + i * 86_400_000).toISOString().slice(0, 10);
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);

test("365 days, 366 days and 3 years can be applied", () => {
  for (const days of [1, 365, 366, THREE_YEARS]) {
    assert.equal(canApplyRange(iso(0), iso(days - 1)), true, `${days} days`);
  }
});

test("a missing date or From after To can't be applied", () => {
  assert.equal(canApplyRange("2026-12-31", "2026-12-30"), false);
  assert.equal(canApplyRange("", "2026-12-30"), false);
  assert.equal(canApplyRange("2026-12-31", ""), false);
});

test("charts stay daily up to 366 days", () => {
  assert.deepEqual([365, 366, 367, THREE_YEARS].map(showWeekly), [false, false, true, true]);
});

test("weekly counts add up to the daily counts", () => {
  const days = Array.from({ length: THREE_YEARS }, (_, i) => ({ date: iso(i), created: i % 5, resolved: i % 3 }));
  const weeks = countsByWeek(days);
  assert.equal(weeks.length, 157); // 156 full weeks and 4 days
  assert.deepEqual([weeks[0].date, weeks[1].date], ["2024-01-01", "2024-01-08"]);
  assert.equal(sum(weeks, "created"), sum(days, "created"));
  assert.equal(sum(weeks, "resolved"), sum(days, "resolved"));
  assert.deepEqual(countsByWeek([]), []);
});

test("the weekly average counts each resolution once", () => {
  const empty = { avg_hours: null, count: 0 };
  const days = Array.from({ length: 14 }, (_, i) => ({ date: iso(i), ...empty }));
  days[0] = { date: iso(0), avg_hours: 10, count: 1 };
  days[3] = { date: iso(3), avg_hours: 2, count: 3 };
  assert.deepEqual(averagesByWeek(days), [
    { date: iso(0), avg_hours: 4, count: 4 },
    { date: iso(7), avg_hours: null, count: 0 },
  ]);
});
