"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";

import { useAuth, API_BASE_URL, isAdminLevel, isSuperAdmin } from "@/lib/auth";
import { AdminShell } from "@/components/admin/admin-shell";
import { DashboardViewTabs } from "@/components/admin/dashboard-tabs";
import { StatusBadge, SeverityBadge, WarrantyBadge, HoldBadge, HoldReason } from "@/components/admin/status-badge";
import { Input } from "@/components/ui/Field";
import { fmtIst, fmtIstDate, fmtIstTime, fmtIstDateDMY, fmtIstDaysAgo } from "@/lib/format-date";
import { describeDrill, isExactDrill, NO_PRODUCT, readDrill } from "@/lib/inbox-link";
import { CloseTicketDialog } from "@/components/admin/close-ticket-dialog";
import { DeleteTicketDialog } from "@/components/admin/delete-ticket-dialog";
import { LatestNotePopover } from "@/components/admin/latest-note-popover";
import { ReportDownload } from "@/components/admin/report-download";

type AdminTicket = {
  id: number;
  reference: string;
  business_name: string;
  contact_name: string;
  contact_person_profile?: string | null;
  city: string;
  state: string;
  product_category: string;
  serial_number: string;
  issue_category: string;
  severity: string;
  status: string;
  warranty_status: string;
  raised_by?: { id: number; name: string; role?: string } | null;
  assigned_engineer?: { id: number; name: string } | null;
  // Overlay on `status` — a held ticket keeps its workflow status and is
  // badged rather than hidden.
  on_hold?: boolean;
  hold_reason?: string | null;
  created_at: string;
};

const STATUSES = ["OPEN", "ACKNOWLEDGED", "ASSIGNED", "ACCEPTED", "RESOLVING", "RESOLVED", "CLOSED"] as const;

// Inbox "Sort by" control. Most options map straight to the backend `sort`
// param; "business" / "engineer" instead narrow the list to one value (picked
// in the second dropdown) and order those rows by workflow status.
type SortKey =
  | "newest"
  | "oldest"
  | "severity"
  | "status"
  | "unassigned"
  | "business"
  | "engineer";
const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "severity", label: "Severity (high → low)" },
  { value: "status", label: "Status (workflow)" },
  { value: "unassigned", label: "Unassigned first" },
  { value: "business", label: "By business" },
  { value: "engineer", label: "By engineer" },
];
const REFRESH_INTERVAL_MS = 30_000;
const PAGE_SIZES = [25, 50, 100] as const;
type PageSize = (typeof PAGE_SIZES)[number];

// Inbox view saved when a ticket is opened, so coming back ("← Back to
// tickets" or the browser's Back) lands on the same filters and page, scrolled
// to the ticket that was opened — not the top of page 1. One-shot: consumed by
// the next mount of this page. sessionStorage keeps it per browser tab.
const RETURN_STATE_KEY = "skpos.ticketInbox.return";
type InboxSnapshot = {
  statusFilter: string;
  holdFilter: "" | "held" | "live";
  search: string;
  sortBy: SortKey;
  businessValue: string;
  engineerValue: string;
  pageSize: PageSize;
  page: number;
  drill: Record<string, string>;
  drillLabel: string | null;
  openedRef: string;
};

type TicketListResponse = {
  items: AdminTicket[];
  total: number;
  limit: number;
  offset: number;
};

export default function AdminTicketsPage() {
  const router = useRouter();
  const { ready, user, authFetch } = useAuth();
  // Quick close stays a Super Admin shortcut here; quick delete (soft-delete
  // with a required reason) is Admin-level, so the Actions column shows for
  // Admin + Super Admin and the Close link only for Super Admin.
  const isSuper = isSuperAdmin(user?.role);
  const canDelete = isAdminLevel(user?.role);
  // Quick close/delete — actionRef is the row being acted on.
  const [actionRef, setActionRef] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<"close" | "delete" | null>(null);
  const [tickets, setTickets] = useState<AdminTicket[]>([]);
  // Every visible ticket held => the severity column shows only hold reasons,
  // so its header is relabelled "Reason".
  const allOnHold = tickets.length > 0 && tickets.every((t) => t.on_hold);
  const [total, setTotal] = useState(0);
  // Per-status counts come from a dedicated aggregate endpoint, NOT from the
  // currently-fetched page — otherwise selecting one status would zero out the
  // counts on every other pill.
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  // Held tickets are counted here and nowhere else — the API leaves them out of
  // by_status so the pills partition the inbox rather than double-counting.
  const [holdCount, setHoldCount] = useState(0);
  const [grandTotal, setGrandTotal] = useState(0);
  // True once the aggregate endpoint answers successfully. While false (e.g.
  // backend not yet deployed) we fall back to counts derived from the loaded
  // page so the pills never regress to blank/zero.
  const [countsAvailable, setCountsAvailable] = useState(false);
  // First-load skeleton is distinct from background refetch — never flicker
  // skeletons over existing rows when filters change or auto-refresh fires.
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshAt, setLastRefreshAt] = useState<Date | null>(null);

  // Filters
  // Drill-down filters arriving from the analytics dashboard via the URL.
  // They live outside the inbox's own controls (there's no UI for warranty or
  // payment state here) — a banner shows what's applied, with one click to
  // clear. Read from window.location rather than useSearchParams so the page
  // doesn't need a Suspense boundary at build time.
  const [drill, setDrill] = useState<Record<string, string>>({});
  const [drillLabel, setDrillLabel] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState("");
  // Hold is orthogonal to status, so it gets its own pill: "" = show all
  // (held rows included, badged), "held" / "live" narrow to one side.
  const [holdFilter, setHoldFilter] = useState<"" | "held" | "live">("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Sort / group control. `sortBy` is the dimension; `businessValue` /
  // engineerValue hold the second-dropdown pick for the "by business" /
  // "by engineer" views.
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [businessValue, setBusinessValue] = useState("");
  const [engineerValue, setEngineerValue] = useState(""); // engineer id as string
  // Picker options for the second dropdown, loaded once.
  const [businesses, setBusinesses] = useState<string[]>([]);
  const [engineers, setEngineers] = useState<{ id: number; name: string }[]>([]);

  // Translate the sort control into backend query params. "by business" /
  // "by engineer" sort by status and narrow to the picked value (once chosen).
  const applySortParams = useCallback(
    (qs: URLSearchParams) => {
      if (sortBy === "business") {
        qs.set("sort", "status");
        if (businessValue) qs.set("business_name", businessValue);
      } else if (sortBy === "engineer") {
        qs.set("sort", "status");
        if (engineerValue) qs.set("assigned_engineer_id", engineerValue);
      } else {
        qs.set("sort", sortBy);
      }
    },
    [sortBy, businessValue, engineerValue]
  );

  // Pagination
  const [pageSize, setPageSize] = useState<PageSize>(50);
  const [page, setPage] = useState(0);

  // Debounce the search input so typing doesn't fire a fetch per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Ticket to scroll to (and briefly highlight) once the restored list loads.
  const [focusRef, setFocusRef] = useState<string | null>(null);
  const [highlightRef, setHighlightRef] = useState<string | null>(null);

  // Reset to page 0 whenever the filter set changes, otherwise we might be
  // sitting on a page that no longer exists. Restoring a saved view also
  // changes the filters, but must keep its saved page — `restoredFilterKey`
  // marks that one change so it's skipped.
  const filterKey = JSON.stringify([
    statusFilter, holdFilter, debouncedSearch, sortBy, businessValue, engineerValue, pageSize, drill,
  ]);
  const restoredFilterKey = useRef<string | null>(null);
  useEffect(() => {
    if (restoredFilterKey.current !== null) {
      const skip = restoredFilterKey.current === filterKey;
      restoredFilterKey.current = null;
      if (skip) return;
    }
    setPage(0);
    // The user changed the view themselves — drop any pending scroll-to-row.
    setFocusRef(null);
  }, [filterKey]);

  // Gate: redirect to login if not authed
  useEffect(() => {
    if (ready && !user) router.replace("/admin/login");
  }, [ready, user, router]);

  // One-time read of analytics drill-down params from the URL — or, when the
  // URL carries none, the view saved when a ticket was last opened.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    let snap: InboxSnapshot | null = null;
    try {
      const raw = sessionStorage.getItem(RETURN_STATE_KEY);
      sessionStorage.removeItem(RETURN_STATE_KEY);
      if (raw) snap = JSON.parse(raw) as InboxSnapshot;
    } catch {
      /* storage blocked or bad JSON — just start fresh */
    }
    if (snap && p.toString() === "") {
      restoredFilterKey.current = JSON.stringify([
        snap.statusFilter, snap.holdFilter, snap.search, snap.sortBy,
        snap.businessValue, snap.engineerValue, snap.pageSize, snap.drill,
      ]);
      setStatusFilter(snap.statusFilter);
      setHoldFilter(snap.holdFilter);
      setSearch(snap.search);
      setDebouncedSearch(snap.search);
      setSortBy(snap.sortBy);
      setBusinessValue(snap.businessValue);
      setEngineerValue(snap.engineerValue);
      setPageSize(snap.pageSize);
      setPage(snap.page);
      setDrill(snap.drill);
      setDrillLabel(snap.drillLabel);
      setFocusRef(snap.openedRef);
      return;
    }
    const picked = readDrill(p);
    // status / on_hold map onto the inbox's own controls so the pills reflect them.
    const status = p.get("status");
    if (status) setStatusFilter(status);
    const held = p.get("on_hold");
    if (held === "true") setHoldFilter("held");
    else if (held === "false") setHoldFilter("live");
    const q = p.get("search");
    if (q) setSearch(q);

    if (Object.keys(picked).length > 0) {
      setDrill(picked);
      setDrillLabel(p.get("label") || "Filtered from analytics");
    }
  }, []);

  const clearDrill = useCallback(() => {
    setDrill({});
    setDrillLabel(null);
    setStatusFilter("");
    setHoldFilter("");
    window.history.replaceState(null, "", "/admin/tickets");
  }, []);

  // Only the latest list request may update the table: restoring a saved view
  // fires a second fetch right after the default one, and the older response
  // must not land last and overwrite it.
  const fetchSeq = useRef(0);
  const fetchTickets = useCallback(async () => {
    const seq = ++fetchSeq.current;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(drill)) qs.set(k, v);
    if (statusFilter) qs.set("status", statusFilter);
    if (holdFilter) {
      qs.set("on_hold", holdFilter === "held" ? "true" : "false");
    } else if (statusFilter && !drill.cohort) {
      // A status pill counts live tickets only — held ones are counted under
      // "On hold" — so the list has to exclude them too, or "Resolving · 8"
      // would open a list of 10. Unfiltered ("All") still shows everything.
      qs.set("on_hold", "false");
    }
    if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());
    applySortParams(qs);
    qs.set("limit", String(pageSize));
    qs.set("offset", String(page * pageSize));

    try {
      const res = await authFetch(`${API_BASE_URL}/api/v1/admin/tickets?${qs.toString()}`);
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Server ${res.status}: ${text.slice(0, 120)}`);
      }
      const data = (await res.json()) as TicketListResponse;
      if (seq !== fetchSeq.current) return;
      setTickets(data.items);
      setTotal(data.total);
      setError(null);
      setLastRefreshAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load tickets");
    } finally {
      setInitialLoading(false);
    }
  }, [authFetch, router, statusFilter, holdFilter, debouncedSearch, applySortParams, page, pageSize, drill]);

  // Aggregate counts for the status pills. Note: the status filter is
  // intentionally NOT sent — every pill must show its count regardless of which
  // status is currently selected.
  const countsSeq = useRef(0);
  const fetchCounts = useCallback(async () => {
    const seq = ++countsSeq.current;
    const qs = new URLSearchParams();
    if (isExactDrill(drill)) for (const [k, v] of Object.entries(drill)) qs.set(k, v);
    if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());
    // The pills mirror the narrowed list when sorting by business / engineer.
    if (sortBy === "business" && businessValue) qs.set("business_name", businessValue);
    if (sortBy === "engineer" && engineerValue) qs.set("assigned_engineer_id", engineerValue);

    try {
      const res = await authFetch(`${API_BASE_URL}/api/v1/admin/tickets/counts?${qs.toString()}`);
      if (seq !== countsSeq.current) return; // a newer request has the right filters
      if (!res.ok) {
        // Endpoint missing/unavailable — keep the client-side fallback active.
        setCountsAvailable(false);
        return;
      }
      const data = (await res.json()) as {
        by_status: Record<string, number>;
        on_hold?: number;
        total: number;
      };
      setStatusCounts(data.by_status ?? {});
      setHoldCount(data.on_hold ?? 0);
      setGrandTotal(data.total ?? 0);
      setCountsAvailable(true);
    } catch {
      // Non-fatal: fall back to client-side counts. The list fetch surfaces errors.
      setCountsAvailable(false);
    }
  }, [authFetch, debouncedSearch, sortBy, businessValue, engineerValue, drill]);

  // Refetch on filter or page change. Skeleton only shows during the FIRST
  // load — subsequent fetches leave the current rows in place while loading.
  useEffect(() => {
    if (!user) return;
    fetchTickets();
  }, [user, fetchTickets]);

  // Counts refresh whenever the non-status filters change (independent of the
  // selected status and pagination).
  useEffect(() => {
    if (!user) return;
    fetchCounts();
  }, [user, fetchCounts]);

  // Load the "by business" / "by engineer" picker options once. Best-effort —
  // a failure just leaves those sort views without a value list.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const [bRes, eRes] = await Promise.all([
          authFetch(`${API_BASE_URL}/api/v1/admin/businesses`),
          authFetch(`${API_BASE_URL}/api/v1/admin/engineers`),
        ]);
        if (cancelled) return;
        if (bRes.ok) setBusinesses((await bRes.json()) as string[]);
        if (eRes.ok) {
          const list = (await eRes.json()) as { id: number; name: string }[];
          setEngineers(list.map((e) => ({ id: e.id, name: e.name })));
        }
      } catch {
        /* non-fatal */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, authFetch]);

  // After returning from a ticket, bring the row that was opened back into view.
  useEffect(() => {
    if (!focusRef) return;
    const row = document.querySelector<HTMLElement>(
      `[data-ticket-ref="${CSS.escape(focusRef)}"]`
    );
    if (!row) return; // not loaded yet (or no longer in this view)
    row.scrollIntoView({ block: "center" });
    setHighlightRef(focusRef);
    setFocusRef(null);
    const t = setTimeout(() => setHighlightRef(null), 2000);
    return () => clearTimeout(t);
  }, [tickets, focusRef]);

  const openTicket = useCallback(
    (reference: string) => {
      const snap: InboxSnapshot = {
        statusFilter, holdFilter, search, sortBy, businessValue, engineerValue,
        pageSize, page, drill, drillLabel, openedRef: reference,
      };
      try {
        sessionStorage.setItem(RETURN_STATE_KEY, JSON.stringify(snap));
      } catch {
        /* storage blocked — the list just opens fresh on return */
      }
      router.push(`/admin/tickets/${reference}`);
    },
    [router, statusFilter, holdFilter, search, sortBy, businessValue, engineerValue, pageSize, page, drill, drillLabel]
  );

  // Auto-refresh interval (only when authed and tab is visible-ish)
  useEffect(() => {
    if (!user) return;
    const i = setInterval(() => {
      fetchTickets();
      fetchCounts();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(i);
  }, [user, fetchTickets, fetchCounts]);

  // Prefer the aggregate endpoint. If it isn't available, derive counts from the
  // loaded page (matches the pre-fix behaviour) rather than showing zeros.
  // Held tickets go to the On hold tally only, mirroring the API, so the
  // fallback partitions the same way the aggregate endpoint does.
  const clientCounts: Record<string, number> = {};
  let clientHoldCount = 0;
  for (const t of tickets) {
    if (t.on_hold) {
      clientHoldCount += 1;
      continue;
    }
    clientCounts[t.status] = (clientCounts[t.status] ?? 0) + 1;
  }
  const counts = countsAvailable ? statusCounts : clientCounts;
  const holdTotal = countsAvailable ? holdCount : clientHoldCount;
  const allCount = countsAvailable ? grandTotal : total;

  if (!ready || !user) return null;

  return (
    <AdminShell>
      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="mb-6">
          <DashboardViewTabs />
        </div>
        <div
          className={`flex items-end justify-between gap-4 border-b border-line pb-6 ${
            drillLabel ? "flex-wrap sm:flex-nowrap" : ""
          }`}
        >
          <div>
            <p className="text-[12px] uppercase tracking-[0.18em] text-ink-subtle">
              {user.role === "ENGINEER" ? "My work" : "Tickets"}
            </p>
            <h1 className="mt-2 font-display text-4xl font-medium tracking-tightest text-ink">
              {user.role === "ENGINEER" ? "Assigned to me" : "Inbox"}
            </h1>
            <p className="mt-1 text-[13.5px] text-ink-muted">
              {total} ticket{total === 1 ? "" : "s"}
              {lastRefreshAt && (
                <>
                  {" "}· auto-refreshed at {fmtIstTime(lastRefreshAt, { withSeconds: true })}
                </>
              )}
            </p>
          </div>

          {/* Analytics drill-down banner — shows which slice arrived from the
              dashboard, since the inbox has no controls for warranty/payment. */}
          {drillLabel && (
            <div className="mb-3 flex w-full sm:w-auto flex-wrap items-center gap-3 rounded-xl2 border border-amber-300 bg-amber-50 px-4 py-2.5">
              <span className="text-[13px] text-amber-900">
                Showing{" "}
                {isExactDrill(drill) ? (
                  describeDrill(drill, fmtIstDate).map((f, i) => (
                    <span key={f.name} className="[overflow-wrap:anywhere]">
                      {i > 0 && " · "}
                      {f.name}: <span className="font-medium">{f.value}</span>
                    </span>
                  ))
                ) : (
                  <span className="font-medium">{drillLabel}</span>
                )}{" "}
                — from Analytics
              </span>
              <button
                type="button"
                onClick={clearDrill}
                className="text-[12.5px] text-amber-800 underline-offset-2 hover:underline"
              >
                Clear filter
              </button>
            </div>
          )}

          <div className="flex flex-col items-end gap-3">
            <ReportDownload kind="ticket" />

            {/* Status pill counts */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusFilter("")}
                className={`rounded-full border px-3 py-1 text-[12px] transition-colors ${
                  statusFilter === ""
                    ? "border-ink bg-ink text-white"
                    : "border-line bg-white text-ink hover:border-ink-soft"
                }`}
              >
                All · {allCount}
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
                    {s.charAt(0) + s.slice(1).toLowerCase()} {counts[s] ? `· ${counts[s]}` : ""}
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
                On hold {holdTotal ? `· ${holdTotal}` : ""}
              </button>
            </div>
          </div>
        </div>

        {/* Filters + sort row */}
        <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center">
          <div className="md:flex-1">
            <Input
              placeholder="Search by reference, business name, or serial number…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {/* Sort by (dimension) */}
            <ChevronSelect
              aria-label="Sort tickets by"
              value={sortBy}
              onChange={(e) => {
                const next = e.target.value as SortKey;
                setSortBy(next);
                // Reset the second-dropdown pick when leaving its view.
                if (next !== "business") setBusinessValue("");
                if (next !== "engineer") setEngineerValue("");
              }}
              className="sm:w-[190px]"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  Sort: {o.label}
                </option>
              ))}
            </ChevronSelect>

            {/* Second dropdown (value) — only for the business / engineer views */}
            {sortBy === "business" && (
              <ChevronSelect
                aria-label="Filter by business"
                value={businessValue || drill.business_name || ""}
                onChange={(e) => {
                  const name = e.target.value;
                  setBusinessValue(name);
                  // Replaces the business of an Analytics link, so the banner
                  // never names a business the list isn't showing.
                  if (isExactDrill(drill)) {
                    const rest = { ...drill };
                    delete rest.business_name;
                    setDrill(name ? { ...rest, business_name: name } : rest);
                  }
                }}
                className="sm:w-[200px]"
              >
                <option value="">All businesses</option>
                {businesses.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </ChevronSelect>
            )}
            {sortBy === "engineer" && (
              <ChevronSelect
                aria-label="Filter by engineer"
                value={engineerValue}
                onChange={(e) => setEngineerValue(e.target.value)}
                className="sm:w-[200px]"
              >
                <option value="">All engineers</option>
                {engineers.map((eng) => (
                  <option key={eng.id} value={String(eng.id)}>
                    {eng.name}
                  </option>
                ))}
              </ChevronSelect>
            )}

            <button
              type="button"
              onClick={() => {
                fetchTickets();
                fetchCounts();
              }}
              className="rounded-xl2 border border-line bg-white px-5 py-3.5 text-[13.5px] text-ink hover:border-ink hover:bg-surface-raised transition-colors"
            >
              Refresh now
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="mt-8 overflow-x-auto rounded-xl2 border border-line shadow-soft">
          <table className="w-full min-w-[760px] text-left text-[13.5px]">
            <thead className="bg-surface-raised">
              <tr className="text-[11px] uppercase tracking-[0.12em] text-ink-subtle">
                <Th>Reference</Th>
                <Th>Business</Th>
                <Th>Product · Serial</Th>
                <Th>Issue</Th>
                {/* When every visible ticket is on hold (the "On hold" filter,
                    typically) that column holds nothing but hold reasons, so
                    label it for what it actually shows. */}
                <Th>{allOnHold ? "Reason" : "Severity"}</Th>
                <Th>Status</Th>
                <Th>Warranty</Th>
                <Th>Created</Th>
                {canDelete && <Th>Actions</Th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {initialLoading && tickets.length === 0 ? (
                <SkeletonRows />
              ) : tickets.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 9 : 8} className="px-5 py-12 text-center text-ink-subtle">
                    {error ? error : "No tickets match these filters."}
                  </td>
                </tr>
              ) : (
                tickets.map((t, i) => (
                  <motion.tr
                    key={t.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i * 0.012, 0.2) }}
                    data-ticket-ref={t.reference}
                    className={`cursor-pointer transition-colors hover:bg-surface-raised ${
                      highlightRef === t.reference ? "bg-amber-50" : ""
                    }`}
                    onClick={() => openTicket(t.reference)}
                  >
                    <Td>
                      <span className="font-mono text-[13px] text-ink">{t.reference}</span>
                    </Td>
                    <Td>
                      <div className="text-ink">{t.business_name}</div>
                      <div className="text-[12px] text-ink-subtle">
                        {t.city}, {t.state}
                      </div>
                      {t.raised_by ? (
                        <div
                          className="mt-1.5 inline-flex max-w-[210px] items-center gap-1.5 rounded-md border border-line bg-surface-raised px-2 py-0.5 text-[11px] text-ink-muted"
                          title={`Created by ${t.raised_by.name}`}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-subtle" aria-hidden />
                          <span className="truncate">Created by {t.raised_by.name}</span>
                        </div>
                      ) : (
                        <div
                          className="mt-1.5 inline-flex max-w-[210px] items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700"
                          title={`Raised by customer — ${t.contact_name}${t.contact_person_profile ? ` — ${t.contact_person_profile}` : ""}`}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
                          <span className="truncate">
                            Created by customer · {t.contact_name}
                            {t.contact_person_profile ? ` · ${t.contact_person_profile}` : ""}
                          </span>
                        </div>
                      )}
                    </Td>
                    <Td>
                      <div className="text-ink">{t.product_category.trim() || NO_PRODUCT}</div>
                      <div className="font-mono text-[12px] text-ink-subtle">{t.serial_number || "—"}</div>
                    </Td>
                    <Td>
                      <span className="text-ink">{t.issue_category}</span>
                    </Td>
                    <Td>
                      {t.on_hold ? (
                        <HoldReason reason={t.hold_reason} />
                      ) : (
                        <SeverityBadge severity={t.severity} />
                      )}
                    </Td>
                    <Td>
                      <StatusBadge status={t.status} />
                      {t.on_hold && (
                        <div className="mt-1">
                          <HoldBadge reason={t.hold_reason} />
                        </div>
                      )}
                      {t.assigned_engineer && (
                        <div
                          className="mt-1 max-w-[150px] truncate text-[12px] text-ink-subtle"
                          title={`Assigned to ${t.assigned_engineer.name}`}
                        >
                          {t.assigned_engineer.name}
                        </div>
                      )}
                      <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                        <LatestNotePopover
                          notesUrl={`${API_BASE_URL}/api/v1/admin/tickets/${t.reference}/notes`}
                          authFetch={authFetch}
                        />
                      </div>
                    </Td>
                    <Td><WarrantyBadge status={t.warranty_status} /></Td>
                    <Td>
                      <div className="whitespace-nowrap text-ink-muted" title={fmtIst(t.created_at)}>
                        {fmtIstDateDMY(t.created_at)}
                      </div>
                      <div className="mt-0.5 whitespace-nowrap text-[11px] text-ink-subtle">
                        {fmtIstDaysAgo(t.created_at)}
                      </div>
                    </Td>
                    {canDelete && (
                      <Td>
                        <div className="flex items-center gap-3 whitespace-nowrap">
                          {isSuper && t.status !== "CLOSED" && (
                            <button
                              type="button"
                              className="text-[12.5px] font-medium text-red-600 hover:text-red-700"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActionRef(t.reference);
                                setActionMode("close");
                              }}
                            >
                              Close
                            </button>
                          )}
                          <button
                            type="button"
                            className="text-[12.5px] font-medium text-red-600 hover:text-red-700"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActionRef(t.reference);
                              setActionMode("delete");
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </Td>
                    )}
                  </motion.tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={(n) => setPageSize(n)}
        />
      </section>

      {canDelete && actionRef && (
        <>
          <CloseTicketDialog
            open={isSuper && actionMode === "close"}
            reference={actionRef}
            authFetch={authFetch}
            onClose={() => setActionMode(null)}
            onClosed={() => {
              setActionMode(null);
              fetchTickets();
              fetchCounts();
            }}
          />
          <DeleteTicketDialog
            open={actionMode === "delete"}
            reference={actionRef}
            authFetch={authFetch}
            onClose={() => setActionMode(null)}
            onDeleted={() => {
              setActionMode(null);
              fetchTickets();
              fetchCounts();
            }}
          />
        </>
      )}
    </AdminShell>
  );
}

/* -------------------------- Pagination ------------------------------- */

function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: PageSize;
  total: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (n: PageSize) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-muted">
      <div className="flex items-center gap-2">
        <span>Rows per page</span>
        <select
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value) as PageSize)}
          className="rounded-md border border-line bg-white px-2 py-1 text-[12.5px] text-ink hover:border-ink-soft focus:border-ink focus:outline-none"
        >
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          {from}–{to} of {total}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(0, page - 1))}
            disabled={page === 0}
            className="rounded-md border border-line bg-white px-3 py-1 text-[12.5px] text-ink hover:border-ink hover:bg-surface-raised disabled:opacity-40 disabled:hover:border-line disabled:hover:bg-white transition-colors"
          >
            Previous
          </button>
          <span className="px-2 text-[12.5px] tabular-nums">
            Page {page + 1} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages - 1, page + 1))}
            disabled={page >= totalPages - 1}
            className="rounded-md border border-line bg-white px-3 py-1 text-[12.5px] text-ink hover:border-ink hover:bg-surface-raised disabled:opacity-40 disabled:hover:border-line disabled:hover:bg-white transition-colors"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------- Layout helpers ---------------------------- */

// A styled native <select> with a chevron — used for the sort + value pickers
// where option value ≠ label (so the string-only ui/Field Select can't be used).
function ChevronSelect({
  children,
  className,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        className={`w-full appearance-none rounded-xl2 border border-line bg-white px-4 py-3.5 pr-10 text-[13.5px] text-ink hover:border-ink-soft focus:border-ink focus:outline-none transition-colors ${className ?? ""}`}
        {...rest}
      >
        {children}
      </select>
      <svg
        className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-subtle"
        width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden
      >
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="px-3 py-3.5 font-medium first:pl-5 last:pr-5">{children}</th>;
}

// Tighter side padding (edges keep px-5) so all 9 columns, Actions
// included, fit the max-w-7xl page without horizontal scrolling.
function Td({ children }: { children: React.ReactNode }) {
  return <td className="px-3 py-4 align-top first:pl-5 last:pr-5">{children}</td>;
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 4 }).map((_, i) => (
        <tr key={i} className="animate-pulse">
          {Array.from({ length: 8 }).map((_, j) => (
            <td key={j} className="px-3 py-4 first:pl-5 last:pr-5">
              <div className="h-3 w-3/4 rounded bg-line" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
