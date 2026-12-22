/**
 * Preset reasons for deleting a ticket. Keep in step with the backend
 * (app/schemas/auth.py: DeleteReasonCode / DELETE_REASON_LABELS) and the
 * mobile app (lib/deleteReasons.ts).
 */
export const DELETE_REASONS = [
  { code: "DUPLICATE", label: "Duplicate ticket" },
  { code: "TEST", label: "Test / training ticket" },
  { code: "RAISED_IN_ERROR", label: "Raised by mistake" },
  { code: "CUSTOMER_CANCELLED", label: "Customer cancelled" },
  { code: "OTHER", label: "Other" },
] as const;

export type DeleteReasonCode = (typeof DELETE_REASONS)[number]["code"];

export const DELETE_REASON_LABEL: Record<string, string> = Object.fromEntries(
  DELETE_REASONS.map((r) => [r.code, r.label])
);

/** Minimum length of the free-text reason when "Other" is chosen (matches the API). */
export const OTHER_REASON_MIN = 3;

/** Same rule the API enforces: a preset is enough; "Other" needs 3+ chars of text. */
export function isDeleteReasonValid(code: string, text: string): boolean {
  if (!code) return false;
  if (code === "OTHER") return text.trim().length >= OTHER_REASON_MIN;
  return true;
}
