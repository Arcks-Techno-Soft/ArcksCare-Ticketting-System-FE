// Links from the Repeat businesses table to the ticket inbox.
import assert from "node:assert/strict";
import test from "node:test";

import { fmtIstDate } from "../lib/format-date.ts";
import { describeDrill, inboxHref, isExactDrill, productParams, readDrill } from "../lib/inbox-link.ts";

const WINDOW = {
  created_at_from: "2026-12-02T06:15:30.123456+00:00",
  created_at_to: "2027-01-01T06:15:30.123456+00:00",
};
const open = (href) => readDrill(new URL(href, "http://localhost").searchParams);

test("names come back from the link unchanged", () => {
  for (const name of ["Two  Spaces", "A & B", `"Quoted" 'Shop'`, "North/South", "50% + #1 = ?", "ಶ್ರೀ ಸ್ಟೋರ್"]) {
    const drill = open(inboxHref({ ...WINDOW, business_name: name, ...productParams(name) }));
    assert.deepEqual(drill, { ...WINDOW, business_name: name, product: name });
  }
});

test("no product is not the same as a product called Not specified", () => {
  const missing = open(inboxHref({ ...WINDOW, ...productParams(null) }));
  const typed = open(inboxHref({ ...WINDOW, ...productParams("Not specified") }));
  assert.deepEqual([missing.product_missing, missing.product], ["true", undefined]);
  assert.deepEqual([typed.product_missing, typed.product], [undefined, "Not specified"]);
  assert.equal(describeDrill(missing, fmtIstDate)[0].value, "Not specified");
});

test("the banner names every active filter", () => {
  const text = (drill) => describeDrill(drill, fmtIstDate).map((f) => `${f.name}: ${f.value}`);
  assert.deepEqual(text({ ...WINDOW, business_name: "A & B", product: "POS" }), [
    "Business: A & B",
    "Product: POS",
    "Created: 02 Dec 2026 – 01 Jan 2027",
  ]);
  assert.deepEqual(text({ ...WINDOW, business_name: "A & B", cohort: "open" })[1], "Status: Open now");
});

test("other Analytics links keep their own label", () => {
  const href = inboxHref({ created_from: "2026-12-02", warranty_status: "", status: undefined }, "a label");
  assert.equal(href, "/admin/tickets?created_from=2026-12-02&label=a+label");
  assert.equal(isExactDrill(open(href)), false);
  assert.equal(isExactDrill(WINDOW), true);
});
