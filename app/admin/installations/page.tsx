"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";

import { useAuth, API_BASE_URL } from "@/lib/auth";
import { AdminShell } from "@/components/admin/admin-shell";
import { DashboardViewTabs } from "@/components/admin/dashboard-tabs";
import { Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { LatestNotePopover } from "@/components/admin/latest-note-popover";
import { ReportDownload } from "@/components/admin/report-download";
import { HoldBadge } from "@/components/admin/status-badge";
import { fmtIst, fmtIstDate } from "@/lib/format-date";

type InstallationRow = {
  id: number;
  reference: string;
  business_name: string;
  business_category: string;
  contact_name: string;
  phone: string;
  invoice_number: string;
  // Bare calendar date (yyyy-mm-dd), or null when none is planned yet.
  expected_installation_date?: string | null;
  status: string;
  created_by?: { id: number; name: string; role: string } | null;
  assigned_engineer?: { id: number; name: string; role: string } | null;
  sales_rep?: { id: number; name: string; role: string } | null;
  // Overlay on `status` — a held installation keeps its workflow status and is
  // badged rather than hidden.
  on_hold?: boolean;
  hold_reason?: string | null;
  created_at: string;
};

type ListResponse = {
  items: InstallationRow[];
  total: number;
  limit: number;
  offset: number;
};

const STATUSES = ["NEW", "ASSIGNED", "COMPLETED", "CLOSED"] as const;

// List view saved when an installation is opened, so coming back ("← All
// installations" or the browser's Back) keeps the filters and scrolls to the
// installation that was opened. One-shot: consumed by the next mount of this
// page. sessionStorage keeps it per browser tab.
const RETURN_STATE_KEY = "skpos.installationList.return";
type ListSnapshot = {
  statusFilter: string;
  holdFilter: "" | "held";
  search: string;
  openedRef: string;
};

const STATUS_STYLES: Record<string, string> = {
  NEW: "bg-amber-50 text-amber-800 border-amber-200",
  ASSIGNED: "bg-blue-50 text-blue-800 border-blue-200",
  COMPLETED: "bg-violet-50 text-violet-800 border-violet-200",
  CLOSED: "bg-emerald-50 text-emerald-800 border-emerald-200",
};

export default function InstallationsListPage() {
  const router = useRouter();
  const { ready, user, authFetch } = useAuth();

  const [rows, setRows] = useState<InstallationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  // Hold is orthogonal to status, so it gets its own pill.
  const [holdFilter, setHoldFilter] = useState<"" | "held">("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Installation to scroll to (and briefly highlight) once the restored list loads.
  const [focusRef, setFocusRef] = useState<string | null>(null);
  const [highlightRef, setHighlightRef] = useState<string | null>(null);

  // Restore the view saved when an installation was last opened.
  useEffect(() => {
    let snap: ListSnapshot | null = null;
    try {
      const raw = sessionStorage.getItem(RETURN_STATE_KEY);
      sessionStorage.removeItem(RETURN_STATE_KEY);
      if (raw) snap = JSON.parse(raw) as ListSnapshot;
    } catch {
      /* storage blocked or bad JSON — just start fresh */
    }
    if (!snap) return;
    setStatusFilter(snap.statusFilter);
    setHoldFilter(snap.holdFilter);
    setSearch(snap.search);
    setDebouncedSearch(snap.search);
    setFocusRef(snap.openedRef);
  }, []);

  // Admins and managers only — engineers see their assigned installs in tickets
  // dashboard equivalent; we still allow them to view but the page is most
  // useful to Admin/Manager.
  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace("/admin/login");
  }, [ready, user, router]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Only the latest list request may update the table: restoring a saved view
  // fires a second fetch right after the default one, and the older response
  // must not land last and overwrite it.
  const fetchSeq = useRef(0);
  const fetchRows = useCallback(async () => {
    const seq = ++fetchSeq.current;
    const qs = new URLSearchParams();
    if (statusFilter) qs.set("status", statusFilter);
    if (holdFilter) qs.set("on_hold", "true");
    if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());
    qs.set("limit", "50");

    try {
      const res = await authFetch(`${API_BASE_URL}/api/v1/admin/installations?${qs.toString()}`);
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(`Server ${res.status}`);
      const data = (await res.json()) as ListResponse;
      if (seq !== fetchSeq.current) return;
      setRows(data.items);
      setTotal(data.total);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load installations");
    } finally {
      setLoading(false);
    }
  }, [authFetch, router, statusFilter, holdFilter, debouncedSearch]);

  useEffect(() => {
    if (!user) return;
    fetchRows();
  }, [user, fetchRows]);

  // After returning from an installation, bring the row that was opened back into view.
  useEffect(() => {
    if (!focusRef) return;
    const row = document.querySelector<HTMLElement>(
      `[data-installation-ref="${CSS.escape(focusRef)}"]`
    );
    if (!row) return; // not loaded yet (or no longer in this view)
    row.scrollIntoView({ block: "center" });
    setHighlightRef(focusRef);
    setFocusRef(null);
    const t = setTimeout(() => setHighlightRef(null), 2000);
    return () => clearTimeout(t);
  }, [rows, focusRef]);

  const openInstallation = useCallback(
    (reference: string) => {
      const snap: ListSnapshot = { statusFilter, holdFilter, search, openedRef: reference };
      try {
        sessionStorage.setItem(RETURN_STATE_KEY, JSON.stringify(snap));
      } catch {
        /* storage blocked — the list just opens fresh on return */
      }
      router.push(`/admin/installations/${reference}`);
    },
    [router, statusFilter, holdFilter, search]
  );

  if (!ready || !user) return null;

  // Any staff member can open an installation; engineer-opened ones land in the
  // admin queue tagged with who opened them.
  const canCreate = true;

  return (
    <AdminShell>
      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="mb-6">
          <DashboardViewTabs />
        </div>
        <div className="flex items-end justify-between gap-4 border-b border-line pb-6">
          <div>
            <p className="text-[12px] uppercase tracking-[0.18em] text-ink-subtle">
              {user.role === "ENGINEER" ? "My work" : "Installations"}
            </p>
            <h1 className="mt-2 font-display text-4xl font-medium tracking-tightest text-ink">
              {user.role === "ENGINEER" ? "Assigned to me" : "New installations"}
            </h1>
            <p className="mt-1 text-[13.5px] text-ink-muted">
              {total} installation{total === 1 ? "" : "s"}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <ReportDownload kind="installation" />
            {canCreate && (
              <Link href="/admin/installations/new">
                <Button type="button" variant="primary" size="md">
                  + Start new installation
                </Button>
              </Link>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStatusFilter("")}
            className={`rounded-full border px-3 py-1 text-[12px] transition-colors ${
              statusFilter === ""
                ? "border-ink bg-ink text-white"
                : "border-line bg-white text-ink hover:border-ink-soft"
            }`}
          >
            All
          </button>
          {STATUSES.map((s) => {
            const active = statusFilter === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(active ? "" : s)}
                className={`rounded-full border px-3 py-1 text-[12px] transition-colors ${
                  active
                    ? "border-ink bg-ink text-white"
                    : "border-line bg-white text-ink hover:border-ink-soft"
                }`}
              >
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setHoldFilter(holdFilter === "held" ? "" : "held")}
            className={`rounded-full border px-3 py-1 text-[12px] transition-colors ${
              holdFilter === "held"
                ? "border-amber-500 bg-amber-500 text-white"
                : "border-amber-300 bg-amber-50 text-amber-800 hover:border-amber-500"
            }`}
          >
            On hold
          </button>
          <div className="ml-auto w-full md:w-80">
            <Input
              placeholder="Search by reference, business, invoice…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-8 overflow-x-auto rounded-xl2 border border-line shadow-soft">
          <table className="w-full min-w-[820px] text-left text-[13.5px]">
            <thead className="bg-surface-raised">
              <tr className="text-[11px] uppercase tracking-[0.12em] text-ink-subtle">
                <Th>Reference</Th>
                <Th>Business</Th>
                <Th>Contact</Th>
                <Th>Invoice #</Th>
                <Th>Expected date</Th>
                <Th>Assigned</Th>
                <Th>Status</Th>
                <Th>Created</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading && rows.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    {Array.from({ length: 8 }).map((_, j) => (
                      <td key={j} className="px-5 py-4">
                        <div className="h-3 w-3/4 rounded bg-line" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-ink-subtle">
                    {error ?? "No installations yet."}
                  </td>
                </tr>
              ) : (
                rows.map((r, i) => (
                  <motion.tr
                    key={r.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i * 0.012, 0.2) }}
                    data-installation-ref={r.reference}
                    className={`cursor-pointer transition-colors hover:bg-surface-raised ${
                      highlightRef === r.reference ? "bg-amber-50" : ""
                    }`}
                    onClick={() => openInstallation(r.reference)}
                  >
                    <Td>
                      <span className="font-mono text-[13px] text-ink">{r.reference}</span>
                    </Td>
                    <Td>
                      <div className="text-ink">{r.business_name}</div>
                      <div className="text-[12px] text-ink-subtle">{r.business_category}</div>
                      {r.created_by && (
                        <div className="mt-1 inline-flex items-center rounded-full border border-line bg-surface-raised px-2 py-0.5 text-[11px] text-ink-muted">
                          Created by {r.created_by.name}
                        </div>
                      )}
                      {r.sales_rep && (
                        <div className="mt-1 inline-flex items-center rounded-full border border-line bg-surface-raised px-2 py-0.5 text-[11px] text-ink-muted">
                          Sales: {r.sales_rep.name}
                        </div>
                      )}
                    </Td>
                    <Td>
                      <div className="text-ink">{r.contact_name}</div>
                      <div className="text-[12px] text-ink-subtle">{r.phone}</div>
                    </Td>
                    <Td>
                      <span className="font-mono text-[13px] text-ink">{r.invoice_number}</span>
                    </Td>
                    <Td>
                      {/* fmtIstDate already renders "—" for null/blank. */}
                      <span className={r.expected_installation_date ? "text-ink" : "text-ink-subtle"}>
                        {fmtIstDate(r.expected_installation_date)}
                      </span>
                    </Td>
                    <Td>
                      <span className="text-ink">
                        {r.assigned_engineer?.name ?? <span className="text-ink-subtle">—</span>}
                      </span>
                    </Td>
                    <Td>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          STATUS_STYLES[r.status] ?? "bg-neutral-50 text-neutral-700 border-neutral-200"
                        }`}
                      >
                        {r.status.charAt(0) + r.status.slice(1).toLowerCase()}
                      </span>
                      {r.on_hold && (
                        <div className="mt-1">
                          <HoldBadge reason={r.hold_reason} />
                        </div>
                      )}
                      <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                        <LatestNotePopover
                          notesUrl={`${API_BASE_URL}/api/v1/admin/installations/${r.reference}/notes`}
                          authFetch={authFetch}
                        />
                      </div>
                    </Td>
                    <Td>
                      <span className="text-ink-muted" title={fmtIst(r.created_at)}>
                        {timeAgo(r.created_at)}
                      </span>
                    </Td>
                  </motion.tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AdminShell>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="px-5 py-3.5 font-medium">{children}</th>;
}

function Td({ children }: { children: React.ReactNode }) {
  return <td className="px-5 py-4 align-top">{children}</td>;
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return fmtIstDate(iso);
}
