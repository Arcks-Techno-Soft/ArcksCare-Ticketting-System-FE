/**
 * Report date window (CR-001): quick ranges and validation.
 *
 * Dates are plain "YYYY-MM-DD" strings on the IST calendar, the same form the
 * date inputs and the API use. The arithmetic runs in UTC, so the computer's
 * own timezone never moves a date by a day.
 */
export type ReportRange = { from: string; to: string };

const MAX_RANGE_DAYS = 366; // both ends included
const DAY_MS = 86_400_000;

/** Today by the IST calendar, whatever the computer's timezone. */
export function todayIst(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** A date as YYYY-MM-DD. Month is 1 to 12; day 0 is the last day of the month before. */
function iso(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

export function thisMonth(today: string): ReportRange {
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

function lastMonth(today: string): ReportRange {
  const [y, m] = today.split("-").map(Number);
  return { from: iso(y, m - 1, 1), to: iso(y, m, 0) };
}

/** From the same date three months ago up to today. When that month is
 * shorter (31 May), from its last day (28 February). */
function lastThreeMonths(today: string): ReportRange {
  const [y, m, d] = today.split("-").map(Number);
  const sameDate = iso(y, m - 3, d);
  const monthEnd = iso(y, m - 2, 0);
  return { from: sameDate < monthEnd ? sameDate : monthEnd, to: today };
}

/** The Indian financial year runs from 1 April to 31 March. */
function thisFinancialYear(today: string): ReportRange {
  const [y, m] = today.split("-").map(Number);
  return { from: iso(m >= 4 ? y : y - 1, 4, 1), to: today };
}

export const QUICK_RANGES: { label: string; range: (today: string) => ReportRange }[] = [
  { label: "This month", range: thisMonth },
  { label: "Last month", range: lastMonth },
  { label: "Last 3 months", range: lastThreeMonths },
  { label: "This financial year (Apr–Mar)", range: thisFinancialYear },
];

/** What is wrong with the chosen dates, or null. The API uses the same words. */
export function reportRangeError({ from, to }: ReportRange, today: string): string | null {
  if (!from || !to) return "Choose both dates";
  if (to < from) return "To date can’t be before From date";
  if (to > today) return "To date can’t be in the future";
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > MAX_RANGE_DAYS) {
    return "Choose a range of 366 days or less";
  }
  return null;
}
