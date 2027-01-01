/** Links from Analytics into the ticket inbox, and reading them back there.
 *  No imports, so `npm test` can load it. */

export type InboxParams = Record<string, string | number | undefined>;

/** Build a deep link into the ticket inbox. `label` is echoed in the inbox's
 *  banner so the user can see which slice they clicked through from. */
export function inboxHref(params: InboxParams, label?: string): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  }
  if (label) qs.set("label", label);
  return `/admin/tickets?${qs.toString()}`;
}

/** Shown for a ticket without a product category. */
export const NO_PRODUCT = "Not specified";

/** The filter for one product; null = tickets without a product. */
export function productParams(product: string | null): InboxParams {
  return product === null ? { product_missing: "true" } : { product };
}

// Filters the inbox has no controls of its own for; passed on to the API.
const DRILL_KEYS = [
  "warranty_status",
  "service_type",
  "created_from",
  "created_to",
  "created_at_from",
  "created_at_to",
  "cohort",
  "age_bucket",
  "payment_state",
  "business_name",
  "assigned_engineer_id",
  "product",
  "product_missing",
  "severity",
  "issue_category",
];

export function readDrill(query: URLSearchParams): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const k of DRILL_KEYS) {
    const v = query.get(k);
    if (v) picked[k] = v;
  }
  return picked;
}

/** Links from the Repeat businesses table carry the exact time range. The inbox
 *  lists their filters by name and narrows its status counts to them too. */
export function isExactDrill(drill: Record<string, string>): boolean {
  return Boolean(drill.created_at_from && drill.created_at_to);
}

/** The filters of an exact link, as the banner shows them. */
export function describeDrill(
  drill: Record<string, string>,
  fmtDate: (iso: string) => string
): { name: string; value: string }[] {
  const rows = [
    { name: "Business", value: drill.business_name },
    { name: "Product", value: drill.product_missing ? NO_PRODUCT : drill.product },
    { name: "Status", value: drill.cohort === "open" ? "Open now" : undefined },
    { name: "Created", value: `${fmtDate(drill.created_at_from)} – ${fmtDate(drill.created_at_to)}` },
  ];
  return rows.filter((r): r is { name: string; value: string } => Boolean(r.value));
}
