"use client";

/**
 * ReportDownload — the "Download report" button on the Tickets and
 * Installations lists, with its date dialog and success message.
 *
 * Both lists share it, since only the endpoint and the wording differ. The API
 * builds the Excel file; this asks for it and saves it under the server's file
 * name. Shown to Manager level and above only; the API checks the role too.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { API_BASE_URL, isManagerLevel, useAuth } from "@/lib/auth";
import { errorMessage, saveBlob } from "@/lib/quotations-api";
import { QUICK_RANGES, reportRangeError, thisMonth, todayIst } from "@/lib/report-dates";

type ReportKind = "ticket" | "installation";

const TOAST_MS = 5_000;

export function ReportDownload({ kind }: { kind: ReportKind }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  if (!isManagerLevel(user?.role)) return null;

  return (
    <>
      <Button ref={trigger} type="button" variant="outline" onClick={() => setOpen(true)}>
        <Download size={16} aria-hidden />
        Download report
      </Button>
      <AnimatePresence>
        {open && (
          <ReportDialog
            key="dialog"
            kind={kind}
            onClose={close}
            onDownloaded={(count) => {
              close();
              setToast(`Downloaded ${count} ${kind}${count === 1 ? "" : "s"}`);
            }}
          />
        )}
      </AnimatePresence>
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        {toast && (
          <p className="rounded-xl2 bg-ink px-4 py-3 text-[14px] text-white shadow-lift">{toast}</p>
        )}
      </div>
    </>
  );
}

function ReportDialog({
  kind,
  onClose,
  onDownloaded,
}: {
  kind: ReportKind;
  onClose: () => void;
  onDownloaded: (count: number) => void;
}) {
  const { authFetch } = useAuth();
  const [range, setRange] = useState(() => thisMonth(todayIst()));
  const [downloading, setDownloading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const dateError = reportRangeError(range, todayIst());
  const error = dateError ?? apiError;

  // Closing the dialog also cancels a download that is still being prepared.
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choose = (next: Partial<typeof range>) => {
    setRange((r) => ({ ...r, ...next }));
    setApiError(null);
  };

  const download = async (e: FormEvent) => {
    e.preventDefault();
    if (dateError || downloading) return;
    const controller = new AbortController();
    request.current = controller;
    setDownloading(true);
    setApiError(null);
    try {
      const res = await authFetch(
        `${API_BASE_URL}/api/v1/admin/reports/${kind}s/export?date_from=${range.from}&date_to=${range.to}`,
        { signal: controller.signal }
      );
      if (!res.ok) {
        setApiError(
          res.status >= 500
            ? "The report could not be created. Try again in a minute."
            : await errorMessage(res)
        );
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
      saveBlob(blob, name ?? "report.xlsx");
      onDownloaded(Number(res.headers.get("X-Report-Row-Count")));
    } catch {
      if (!controller.signal.aborted) {
        setApiError("Could not reach the server. Check your connection and try again.");
      }
    } finally {
      setDownloading(false);
    }
  };

  // Tab and Shift+Tab stay inside the dialog while it is open.
  const keepFocusInside = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Tab") return;
    const items = e.currentTarget.querySelectorAll<HTMLElement>("input, button:not([disabled])");
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 px-4 py-10 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.form
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={keepFocusInside}
        onSubmit={download}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        className="w-full max-w-md rounded-2xl border border-line bg-white shadow-lift"
      >
        <div className="border-b border-line px-6 py-4">
          <h2 id="report-title" className="font-display text-2xl font-medium tracking-tight text-ink">
            Download {kind} report
          </h2>
        </div>

        <div className="px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="report-from">From</Label>
              <Input
                id="report-from"
                type="date"
                autoFocus
                value={range.from}
                onChange={(e) => choose({ from: e.target.value })}
                aria-invalid={!!dateError}
                aria-describedby="report-error"
              />
            </div>
            <div>
              <Label htmlFor="report-to">To</Label>
              <Input
                id="report-to"
                type="date"
                value={range.to}
                onChange={(e) => choose({ to: e.target.value })}
                aria-invalid={!!dateError}
                aria-describedby="report-error"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {QUICK_RANGES.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => choose(q.range(todayIst()))}
                className="rounded-full border border-line bg-white px-3 py-1 text-[12px] text-ink transition-colors hover:border-ink-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
              >
                {q.label}
              </button>
            ))}
          </div>

          <p id="report-error" role="alert" className="mt-3 min-h-[20px] text-[13px] text-red-600">
            {error}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-6 py-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={downloading} disabled={!!dateError}>
            Download Excel
          </Button>
        </div>
      </motion.form>
    </motion.div>
  );
}
