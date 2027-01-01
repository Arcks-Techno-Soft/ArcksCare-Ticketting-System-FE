/** Helpers for the Analytics date range. No imports, so `npm test` can load it. */

/** Both dates are needed and From can't be after To. There is no maximum length. */
export function canApplyRange(from: string, to: string): boolean {
  return Boolean(from && to) && from <= to;
}

/** Above this many days the daily charts are too crowded and show weeks. */
const MAX_DAILY_POINTS = 366;

export function showWeekly(windowDays: number): boolean {
  return windowDays > MAX_DAILY_POINTS;
}

/** Blocks of 7 days from the first day on; the last one may be shorter. */
function weeks<T>(days: T[]): T[][] {
  return Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7));
}

/** Daily counts added up per week, dated by the first day of the week. */
export function countsByWeek(days: { date: string; created: number; resolved: number }[]) {
  return weeks(days).map((week) => ({
    date: week[0].date,
    created: week.reduce((sum, d) => sum + d.created, 0),
    resolved: week.reduce((sum, d) => sum + d.resolved, 0),
  }));
}

/** Average hours per week. Each day counts by its number of resolutions, so a
 *  day with one ticket doesn't weigh as much as a day with fifty. */
export function averagesByWeek(days: { date: string; avg_hours: number | null; count: number }[]) {
  return weeks(days).map((week) => {
    const count = week.reduce((sum, d) => sum + d.count, 0);
    const hours = week.reduce((sum, d) => sum + (d.avg_hours ?? 0) * d.count, 0);
    return { date: week[0].date, avg_hours: count ? hours / count : null, count };
  });
}
