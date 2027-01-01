"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { inboxHref, NO_PRODUCT, productParams, type InboxParams } from "@/lib/inbox-link";

export type RepeatBusiness = {
  business_name: string;
  tickets: number;
  open_now: number;
  // Most tickets first; product null = no product on the ticket. Optional so
  // the table still renders against an older backend.
  products?: { product: string | null; tickets: number }[];
};

/** Businesses with several tickets. A row opens to show its products, one
 *  business at a time; every number links to exactly the tickets it counted. */
export function RepeatBusinesses({
  rows,
  range,
}: {
  rows: RepeatBusiness[];
  /** Inbox filters for the range the numbers were counted over. */
  range: InboxParams;
}) {
  const [openName, setOpenName] = useState<string | null>(null);
  return (
    <table className="w-full text-left text-[12.5px]">
      <thead>
        <tr className="text-[10.5px] uppercase tracking-[0.12em] text-ink-subtle">
          <th className="py-2 font-medium">Business</th>
          <th className="py-2 pl-3 text-right font-medium">Tickets</th>
          <th className="py-2 pl-3 text-right font-medium">Open now</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((b, i) => {
          const open = openName === b.business_name;
          const listId = `repeat-business-${i}`;
          const filters = { ...range, business_name: b.business_name };
          const label = `tickets from ${b.business_name}`;
          return (
            <Fragment key={b.business_name}>
              {/* The button's click bubbles up here, so the keyboard and a click
                  anywhere on the row do the same thing once. */}
              <tr
                onClick={() => setOpenName(open ? null : b.business_name)}
                className="cursor-pointer transition-colors hover:bg-surface-raised"
              >
                <td className="py-2.5 text-ink">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={open && b.products?.length ? listId : undefined}
                    className="flex items-start gap-1.5 text-left"
                  >
                    <ChevronRight
                      aria-hidden
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-subtle transition-transform ${open ? "rotate-90" : ""}`}
                    />
                    <span className="[overflow-wrap:anywhere]">{b.business_name}</span>
                  </button>
                </td>
                <td className="py-2.5 pl-3 text-right tabular-nums">{b.tickets}</td>
                <td className="py-2.5 pl-3 text-right tabular-nums">
                  {b.open_now > 0 ? (
                    <Link
                      href={inboxHref({ ...filters, cohort: "open" }, `open ${label}`)}
                      onClick={(e) => e.stopPropagation()}
                      className="text-amber-700 hover:underline"
                    >
                      {b.open_now}
                    </Link>
                  ) : (
                    <span className="text-ink-subtle">0</span>
                  )}
                </td>
              </tr>
              {open &&
                (b.products ?? []).map((p, n) => (
                  // Counts stay under "Tickets". The link covers the whole row.
                  <tr
                    key={p.product ?? ""}
                    id={n === 0 ? listId : undefined}
                    className="group relative !border-t-0 transition-colors hover:bg-surface-raised"
                  >
                    <td className="py-1.5 pl-5">
                      <Link
                        href={inboxHref({ ...filters, ...productParams(p.product) }, label)}
                        className="text-ink-muted [overflow-wrap:anywhere] after:absolute after:inset-0 group-hover:text-ink group-hover:underline"
                      >
                        {p.product ?? NO_PRODUCT}
                      </Link>
                    </td>
                    <td className="py-1.5 pl-3 text-right tabular-nums text-ink-muted">{p.tickets}</td>
                    <td />
                  </tr>
                ))}
              {open && (
                <tr className="!border-t-0">
                  <td colSpan={3} className="pb-3 pl-5 pt-1">
                    <Link
                      href={inboxHref(filters, label)}
                      className="text-[12px] text-ink-subtle underline-offset-2 hover:text-ink hover:underline"
                    >
                      View all tickets →
                    </Link>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
