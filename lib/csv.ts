/**
 * CSV helpers that are safe to open in Excel / Google Sheets.
 *
 * Formula injection: a cell starting with = + - @ (or tab / carriage return)
 * is treated as a formula by spreadsheet apps, so text typed by a user (e.g. a
 * delete reason of "=HYPERLINK(...)") could run when an admin opens the
 * export. Such cells get a leading apostrophe, which spreadsheets show as
 * plain text. Then normal CSV quoting is applied.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/** Trigger a browser download. Adds a UTF-8 BOM so Excel shows ₹ and
 * non-English names correctly. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
