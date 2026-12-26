"use client";

/**
 * Deleted Tickets — Admin / Super Admin.
 *
 * Soft-deleted tickets with who deleted them, when, and why, plus a CSV export
 * (formula-injection safe, see lib/csv.ts). Super Admins can restore a ticket,
 * which puts it back in every list in the status it had.
 */
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, RotateCcw } from "lucide-react";

import { AdminShell } from "@/components/admin/admin-shell";
import { StatusBadge } from "@/components/admin/status-badge";
import { apiErrorMessage } from "@/components/admin/delete-ticket-dialog";
import { Button } from "@/components/ui/Button";
import { useAuth, API_BASE_URL, isAdminLevel, isSuperAdmin } from "@/lib/auth";
import { fmtIst } from "@/lib/format-date";
import { DELETE_REASONS } from "@/lib/delete-reasons";
import { downloadCsv, toCsv } from "@/lib/csv";

type DeletedTicket = {
  reference: string;
  business_name: string;
  status: string;
  created_at: string | null;
  deleted_at: string;
  deleted_by_name: string | null;
  deleted_by_role: string | null;
  reason_code: string | null;
  reason_label: string | null;
  reason: string | null;
};

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: "Super Admin",
  OWNER: "Super Admin",
  ADMIN: "Admin",
};

const inputCls =
  "rounded-lg border border-line bg-white px-2.5 py-1.5 text-[13px] text-ink focus:border-ink focus:outline-none";

export default function DeletedTicketsPage() {
  const router = useRouter();
  const { ready, user, authFetch } = useAuth();
  const allowed = isAdminLevel(user?.role);
  const isSuper = isSuperAdmin(user?.role);

  // Empty dates = all time (deletions are rare, so "everything" is a sane default).
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState(""); // debounced search
  const [rows, setRows] = useState<DeletedTicket[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [restoreRef, setRestoreRef] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace("/admin/login");
    else if (!isAdminLevel(user.role)) router.replace("/admin/tickets");
  }, [ready, user, router]);

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (dateFrom) p.set("date_from", dateFrom);
      if (dateTo) p.set("date_to", dateTo);
      if (reasonCode) p.set("reason_code", reasonCode);
      if (query) p.set("q", query);
      const res = await authFetch(`${API_BASE_URL}/api/v1/admin/tickets/deleted?${p}`);
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(apiErrorMessage(await res.text(), res.status));
      setRows((await res.json()) as DeletedTicket[]);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load cancelled tickets");
    } finally {
      setLoading(false);
    }
  }, [authFetch, dateFrom, dateTo, reasonCode, query, router]);

  useEffect(() => {
    if (allowed) fetchRows();
  }, [allowed, fetchRows]);

  const exportCsv = () => {
    if (!rows || rows.length === 0) return;
    const headers = [
      "reference", "business_name", "status_at_cancellation", "created_at_ist",
      "cancelled_at_ist", "cancelled_by", "cancelled_by_role", "reason", "reason_note",
    ];
    const data = rows.map((r) => [
      r.reference,
      r.business_name,
      r.status,
      r.created_at ? fmtIst(r.created_at) : "",
      fmtIst(r.deleted_at),
      r.deleted_by_name ?? "",
      r.deleted_by_role ? ROLE_LABEL[r.deleted_by_role] ?? r.deleted_by_role : "",
      r.reason_label ?? r.reason_code ?? "",
      r.reason ?? "",
    ]);
    const range = dateFrom || dateTo ? `${dateFrom || "start"}_${dateTo || "today"}` : "all";
    downloadCsv(`cancelled_tickets_${range}.csv`, toCsv(headers, data));
  };

  if (!ready || !user || !allowed) return null;

  return (
    <AdminShell>
      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
          <div>
            <p className="text-[12px] uppercase tracking-[0.18em] text-ink-subtle">Tickets</p>
            <h1 className="mt-2 font-display text-4xl font-medium tracking-tightest text-ink">
              Cancelled tickets
            </h1>
            <p className="mt-1 text-[13.5px] text-ink-muted">
              Hidden from every list but never erased · times shown in IST
              {isSuper ? " · you can restore a ticket" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!rows || rows.length === 0}
            className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] text-ink hover:border-ink disabled:opacity-40"
          >
            <Download size={14} /> Download CSV
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference or business"
            className={`${inputCls} w-64`}
          />
          <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className={inputCls}>
            <option value="">All reasons</option>
            {DELETE_REASONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
            Cancelled from
            <input
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(e) => setDateFrom(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
            to
            <input
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(e) => setDateTo(e.target.value)}
              className={inputCls}
            />
          </label>
          {(dateFrom || dateTo || reasonCode || search) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom("");
                setDateTo("");
                setReasonCode("");
                setSearch("");
              }}
              className="text-[12.5px] text-ink-muted underline-offset-2 hover:underline"
            >
              Clear filters
            </button>
          )}
          {rows && (
            <p className="ml-auto text-[13px] text-ink-muted">
              <span className="font-medium text-ink">{rows.length}</span> cancelled
              {rows.length === 1 ? " ticket" : " tickets"}
            </p>
          )}
        </div>

        {loading && !rows ? (
          <div className="mt-6 h-64 animate-pulse rounded-xl2 border border-line bg-surface-raised" />
        ) : error ? (
          <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-[13.5px] text-red-700">
            {error}
          </div>
        ) : rows && rows.length === 0 ? (
          <p className="mt-10 text-center text-[14px] text-ink-muted">No cancelled tickets match.</p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-xl2 border border-line">
            <table className="w-full min-w-[960px] border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-line bg-surface-raised text-left text-[11.5px] uppercase tracking-wide text-ink-subtle">
                  <th className="px-3 py-2.5 font-medium">Reference</th>
                  <th className="px-3 py-2.5 font-medium">Business</th>
                  <th className="px-3 py-2.5 font-medium">Status when cancelled</th>
                  <th className="px-3 py-2.5 font-medium">Cancelled by</th>
                  <th className="px-3 py-2.5 font-medium">Cancelled at (IST)</th>
                  <th className="px-3 py-2.5 font-medium">Reason</th>
                  {isSuper && <th className="px-3 py-2.5 font-medium" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows?.map((r) => (
                  <tr key={r.reference} className="align-top">
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[12.5px] text-ink">{r.reference}</td>
                    <td className="px-3 py-3 text-ink">{r.business_name}</td>
                    <td className="px-3 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-3 py-3 text-ink">
                      {r.deleted_by_name ?? "—"}
                      {r.deleted_by_role && (
                        <span className="block text-[11.5px] text-ink-subtle">
                          {ROLE_LABEL[r.deleted_by_role] ?? r.deleted_by_role}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink-muted">{fmtIst(r.deleted_at)}</td>
                    <td className="max-w-[320px] px-3 py-3">
                      <span className="font-medium text-ink">{r.reason_label ?? r.reason_code ?? "—"}</span>
                      {r.reason && (
                        <span className="block whitespace-pre-wrap break-words text-[12.5px] text-ink-muted">
                          {r.reason}
                        </span>
                      )}
                    </td>
                    {isSuper && (
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setRestoreRef(r.reference)}
                          className="inline-flex items-center gap-1 text-[12.5px] font-medium text-ink hover:underline"
                        >
                          <RotateCcw size={13} /> Restore
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isSuper && restoreRef && (
        <RestoreDialog
          reference={restoreRef}
          authFetch={authFetch}
          onClose={() => setRestoreRef(null)}
          onRestored={() => {
            setRestoreRef(null);
            fetchRows();
          }}
        />
      )}
    </AdminShell>
  );
}

function RestoreDialog({
  reference,
  authFetch,
  onClose,
  onRestored,
}: {
  reference: string;
  authFetch: typeof fetch;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch(`${API_BASE_URL}/api/v1/admin/tickets/${reference}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: note.trim() || null }),
      });
      if (!res.ok) throw new Error(apiErrorMessage(await res.text(), res.status));
      onRestored();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to restore ticket");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 px-4 py-10 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-line bg-white shadow-lift"
      >
        <div className="border-b border-line px-6 py-4">
          <p className="text-[11px] uppercase tracking-[0.18em] text-ink-subtle">Super Admin</p>
          <h2 className="font-display text-2xl font-medium tracking-tight text-ink">Restore {reference}</h2>
        </div>
        <div className="px-6 py-5">
          <p className="text-[13.5px] leading-relaxed text-ink-muted">
            The ticket goes back into every list in the status it had when it was cancelled.
            The cancellation and this restore both stay in its history.
          </p>
          <label htmlFor="restore-note" className="mt-4 block text-[12.5px] font-medium text-ink">
            Note <span className="text-ink-subtle">(optional)</span>
          </label>
          <textarea
            id="restore-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="e.g. Cancelled by mistake"
            className="mt-1 w-full rounded-xl2 border border-line bg-white px-3.5 py-2.5 text-[14px] text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10"
          />
          {error && <p className="mt-3 text-[13px] text-red-600">{error}</p>}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-6 py-4">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" loading={busy} onClick={restore}>Restore ticket</Button>
        </div>
      </div>
    </div>
  );
}
