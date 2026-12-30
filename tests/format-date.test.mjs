// Dates on screen are in IST, whichever database the backend uses (TC-X05).
import assert from "node:assert/strict";
import test from "node:test";

import { fmtIst, fmtIstDateDMY } from "../lib/format-date.ts";

test("a time without a zone (SQLite) is read as UTC", () => {
  for (const t of ["2026-12-30T06:10:00", "2026-12-30T06:10:00.123456", "2026-12-30T06:10"]) {
    assert.equal(fmtIst(t), "30 Dec 2026, 11:40 IST");
  }
  assert.equal(fmtIstDateDMY("2026-12-30T19:00:00"), "31-12-2026");
});

test("a time with a zone (PostgreSQL, Reports page) is unchanged", () => {
  for (const t of [
    "2026-12-30T06:10:00Z",
    "2026-12-30T06:10:00.123456Z",
    "2026-12-30T06:10:00+00:00",
    "2026-12-30T11:40:00+05:30",
    new Date(Date.UTC(2026, 11, 30, 6, 10)),
    Date.UTC(2026, 11, 30, 6, 10),
  ]) {
    assert.equal(fmtIst(t), "30 Dec 2026, 11:40 IST");
  }
});

test("dates and missing values are unchanged", () => {
  assert.equal(fmtIstDateDMY("2026-12-30"), "30-12-2026");
  for (const t of [null, undefined, "", "not a date"]) assert.equal(fmtIst(t), "—");
});
