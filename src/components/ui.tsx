"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Inbox, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  subtitle,
  actions,
  breadcrumb,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  breadcrumb?: string;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        {breadcrumb && (
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-graphite-400">
            {breadcrumb}
          </p>
        )}
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-graphite-500 dark:text-graphite-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  REQUESTED: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  CONFIRMED: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  ASSIGNED: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  PICKED_UP: "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300",
  IN_TRANSIT: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  OUT_FOR_DELIVERY: "bg-signal-100 text-signal-700 dark:bg-signal-500/15 dark:text-signal-300",
  DELIVERED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  CANCELLED: "bg-graphite-200 text-graphite-600 dark:bg-graphite-800 dark:text-graphite-300",
  FAILED_DELIVERY: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  RETURNED: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300",
  PLANNED: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  STARTED: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  COMPLETED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  AVAILABLE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  ON_TRIP: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  IN_MAINTENANCE: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  OUT_OF_SERVICE: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  OFF_DUTY: "bg-graphite-200 text-graphite-600 dark:bg-graphite-800 dark:text-graphite-300",
  SUSPENDED: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  SCHEDULED: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  IN_PROGRESS: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  URGENT: "bg-red-600 text-white",
  NORMAL: "bg-graphite-200 text-graphite-600 dark:bg-graphite-800 dark:text-graphite-300",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn("badge", STATUS_STYLES[status] ?? "bg-graphite-200 text-graphite-700")}>
      {status.replaceAll("_", " ")}
    </span>
  );
}

export function ExpiryBadge({ date, label }: { date: string; label: string }) {
  const days = Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
  if (days < 0)
    return <span className="badge bg-red-600 text-white">{label} expired</span>;
  if (days <= 30)
    return (
      <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
        {label} {days}d left
      </span>
    );
  return (
    <span className="badge bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
      {label} ok
    </span>
  );
}

/** Live capacity bar: used (graphite) + adding (orange) vs vehicle max. */
export function CapacityBar({
  maxKg,
  usedKg,
  addingKg = 0,
  plateNumber,
}: {
  maxKg: number;
  usedKg: number;
  addingKg?: number;
  plateNumber?: string;
}) {
  const total = usedKg + addingKg;
  const over = total > maxKg;
  const usedPct = Math.min(100, (usedKg / maxKg) * 100);
  const addPct = Math.min(100 - usedPct, (addingKg / maxKg) * 100);
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-graphite-200 dark:bg-graphite-800" role="img"
        aria-label={`Capacity ${total} of ${maxKg} kilograms${over ? ", over limit" : ""}`}>
        <div className="bg-graphite-700 dark:bg-graphite-300" style={{ width: `${usedPct}%` }} />
        <div className={over ? "bg-red-600" : "bg-signal-500"} style={{ width: `${addPct}%` }} />
      </div>
      <p className={cn("mt-1 text-xs font-medium", over ? "text-red-600" : "text-graphite-500 dark:text-graphite-400")}>
        {plateNumber ? `${plateNumber}: ` : ""}
        {usedKg.toLocaleString()} kg loaded
        {addingKg > 0 && ` + ${addingKg.toLocaleString()} kg this shipment`} = {total.toLocaleString()} /{" "}
        {maxKg.toLocaleString()} kg
        {over
          ? ` — over by ${(total - maxKg).toLocaleString()} kg, assignment blocked`
          : ` — ${(maxKg - total).toLocaleString()} kg remaining`}
      </p>
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <Inbox className="h-10 w-10 text-graphite-300 dark:text-graphite-600" />
      <p className="font-semibold">{title}</p>
      {hint && <p className="max-w-sm text-sm text-graphite-500">{hint}</p>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
      <AlertTriangle className="h-9 w-9 text-red-500" />
      <p className="font-semibold">Could not load this</p>
      <p className="max-w-md text-sm text-graphite-500">{message}</p>
      {onRetry && (
        <button className="btn-ghost btn-sm mt-2" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function LoadingCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skeleton h-28" />
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div
        className={cn(
          "max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl dark:bg-graphite-900 sm:rounded-3xl sm:p-6",
          wide ? "max-w-3xl" : "max-w-lg",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
          <button className="rounded-lg p-1.5 hover:bg-graphite-100 dark:hover:bg-graphite-800" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  danger,
  busy,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm text-graphite-600 dark:text-graphite-300">{body}</p>
      {children}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className={danger ? "btn-danger" : "btn-primary"} onClick={onConfirm} disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (p: number) => void;
}) {
  if (totalPages <= 1)
    return <p className="px-4 py-3 text-xs text-graphite-500">{total} record{total === 1 ? "" : "s"}</p>;
  return (
    <div className="flex items-center justify-between px-4 py-3 text-sm">
      <span className="text-graphite-500">
        Page {page} of {totalPages} · {total} records
      </span>
      <div className="flex gap-2">
        <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button className="btn-ghost btn-sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

export function Field({
  label,
  error,
  children,
  className,
}: {
  label: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
      {children}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

/** Small data-fetching hook with loading/error/reload + optional polling. */
export function useFetch<T>(url: string | null, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const load = async (showLoading: boolean) => {
      if (showLoading) setLoading(true);
      try {
        const res = await fetch(url);
        const json = (await res.json().catch(() => null)) as
          | T
          | { error?: { message?: string } }
          | null;
        if (!res.ok)
          throw new Error(
            (json as { error?: { message?: string } } | null)?.error?.message ??
              `Request failed (${res.status})`,
          );
        if (!cancelled) {
          setData(json as T);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load(true);
    const timer = pollMs ? setInterval(() => void load(false), pollMs) : undefined;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [url, pollMs, nonce]);

  return { data, error, loading, reload: () => setNonce((n) => n + 1) };
}
