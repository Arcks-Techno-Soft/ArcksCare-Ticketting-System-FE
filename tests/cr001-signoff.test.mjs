// CR-001 sign-off screens. These check the source text of the pages: the site
// has no browser tests. Run with `npm test`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const ROOT = new URL("../", import.meta.url);
/** File text on one line, with JSX apostrophes turned into plain ones. */
const read = (path) =>
  readFileSync(new URL(path, ROOT), "utf8")
    .replace(/&apos;|&rsquo;|’/g, "'")
    .replace(/\s+/g, " ");

const TICKET = read("app/admin/tickets/[reference]/page.tsx");
const INSTALLATION = read("app/admin/installations/[reference]/page.tsx");
const ENGINEER_STEP = /sign-engineer|EngineerSignBox|[> ]Engineer: ?[{<]/;
const OLD_WORDING = /countersign|engineer('s)? signature|both signatures/i;

test("FR-SIG-01: the ticket page has only the customer signature step", () => {
  assert.equal(TICKET.split("<CustomerSignatureStep").length - 1, 1);
  assert.doesNotMatch(TICKET, ENGINEER_STEP);
});

test("FR-SIG-02: the installation page has only the customer signature step", () => {
  assert.equal(INSTALLATION.split("<CustomerSignatureStep").length - 1, 1);
  assert.doesNotMatch(INSTALLATION, ENGINEER_STEP);
});

test("FR-SIG-14: payment can be collected once the customer signs or sign-off is confirmed", () => {
  assert.match(TICKET, /customerSigned = !!ticket\.resolution\?\.customer_signed_at;/);
  assert.match(
    TICKET,
    /canCollectNow = isRemote \|\| \(isThirdParty \? signoffConfirmed : customerSigned\);/
  );
});

test("FR-SIG-15: no page mentions an engineer signature", () => {
  for (const folder of ["app", "components", "lib"]) {
    for (const file of readdirSync(new URL(folder, ROOT), { recursive: true })) {
      if (!/\.tsx?$/.test(file)) continue;
      const path = `${folder}/${file.replaceAll("\\", "/")}`;
      assert.doesNotMatch(read(path), OLD_WORDING, path);
    }
  }
});
