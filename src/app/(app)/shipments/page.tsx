"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Check, Eye, PackagePlus, Search, Truck, X } from "lucide-react";
import type { MeUser, PageDTO, ShipmentDTO } from "@/lib/types";
import { postJson } from "@/components/api";
import AssignDialog from "@/components/AssignDialog";
import {
  ConfirmDialog, EmptyState, ErrorState, LoadingCards, PageHeader, Pagination, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtDateTime, fmtKg } from "@/lib/utils";

const STATUSES = ["", "REQUESTED", "CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED_DELIVERY", "CANCELLED", "RETURNED"];

function ShipmentsInner() {
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [priority, setPriority] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [assigning, setAssigning] = useState<ShipmentDTO | null>(null);
  const [rejecting, setRejecting] = useState<ShipmentDTO | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);

  const meQ = useFetch<{ user: MeUser }>("/api/me");
  const role = meQ.data?.user.role;
  const isDispatcher = role === "ADMIN" || role === "DISPATCHER";

  const query = new URLSearchParams({ page: String(page), pageSize: "15" });
  if (status) query.set("status", status);
  if (priority) query.set("priority", priority);
  if (q.trim()) query.set("q", q.trim());
  const { data, error, loading, reload } = useFetch<PageDTO<ShipmentDTO>>(`/api/shipments?${query}`);

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumb="Operations"
        title={role === "CUSTOMER" ? "My Shipments" : "Shipments"}
        subtitle={
          role === "CUSTOMER"
            ? "Your requests and deliveries. Open one for live tracking and your delivery PIN."
            : "Every shipment with filters, search and assignment actions."
        }
        actions={
          (role === "CUSTOMER" || isDispatcher) && (
            <Link href="/shipments/new" className="btn-primary">
              <PackagePlus className="h-4 w-4" /> {role === "CUSTOMER" ? "New delivery request" : "Create shipment"}
            </Link>
          )
        }
      />

      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_200px_160px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
          <input
            className="input pl-9"
            placeholder="Search tracking code, goods, address, customer…"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            aria-label="Search shipments"
          />
        </div>
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status">
          {STATUSES.map((s) => (
            <option key={s} value={s}>{s ? s.replaceAll("_", " ") : "All statuses"}</option>
          ))}
        </select>
        <select className="input" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }} aria-label="Filter by priority">
          <option value="">All priorities</option>
          <option value="URGENT">Urgent</option>
          <option value="NORMAL">Normal</option>
        </select>
      </div>

      {loading && !data && <LoadingCards count={3} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? (
            <EmptyState
              title="No shipments match"
              hint={role === "CUSTOMER" ? "Send your first delivery request and it will appear here." : "Try a different filter, or create a shipment."}
            />
          ) : (
            <div className="table-wrap">
              <table className="w-full min-w-[900px]">
                <thead>
                  <tr className="border-b border-graphite-200 dark:border-graphite-800">
                    <th className="th">Tracking</th>
                    {role !== "CUSTOMER" && <th className="th">Customer</th>}
                    <th className="th">Route</th>
                    <th className="th">Weight</th>
                    <th className="th">Pickup</th>
                    <th className="th">Trip / Vehicle</th>
                    <th className="th">Status</th>
                    <th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((s) => (
                    <tr key={s.id} className="border-b border-graphite-100 last:border-0 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50">
                      <td className="td">
                        <Link href={`/shipments/${s.id}`} className="font-mono font-bold text-signal-600 hover:underline">
                          {s.trackingCode}
                        </Link>
                        <p className="max-w-[220px] truncate text-xs text-graphite-500">{s.description}</p>
                        {s.priority === "URGENT" && <StatusBadge status="URGENT" />}
                      </td>
                      {role !== "CUSTOMER" && (
                        <td className="td">
                          <p className="font-semibold">{s.customer?.name}</p>
                          <p className="text-xs text-graphite-500">{s.customer?.phone ?? s.customer?.email}</p>
                        </td>
                      )}
                      <td className="td max-w-[260px] text-graphite-600 dark:text-graphite-300">
                        {s.pickupAddress} → {s.dropoffAddress}
                      </td>
                      <td className="td font-semibold">{fmtKg(s.weightKg)}</td>
                      <td className="td text-graphite-500">{fmtDateTime(s.scheduledPickupAt)}</td>
                      <td className="td">
                        {s.tripShipment ? (
                          <>
                            <Link href={`/trips/${s.tripShipment.trip.id}`} className="font-semibold hover:underline">
                              {s.tripShipment.trip.tripCode}
                            </Link>
                            <p className="text-xs text-graphite-500">
                              {s.tripShipment.trip.vehicle.plateNumber} · {s.tripShipment.trip.driver.user.name}
                            </p>
                          </>
                        ) : (
                          <span className="text-graphite-400">—</span>
                        )}
                      </td>
                      <td className="td"><StatusBadge status={s.status} /></td>
                      <td className="td">
                        <div className="flex justify-end gap-1.5">
                          <Link href={`/shipments/${s.id}`} className="btn-ghost btn-sm" aria-label={`View ${s.trackingCode}`}>
                            <Eye className="h-3.5 w-3.5" /> View
                          </Link>
                          {isDispatcher && s.status === "REQUESTED" && (
                            <>
                              <button
                                className="btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => act(
                                  () => postJson(`/api/shipments/${s.id}/status`, { to: "CONFIRMED", note: "Confirmed by dispatcher." }),
                                  `${s.trackingCode} confirmed — now assign a driver + vehicle.`,
                                )}
                              >
                                <Check className="h-3.5 w-3.5" /> Confirm
                              </button>
                              <button className="btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => setRejecting(s)}>
                                <X className="h-3.5 w-3.5" /> Reject
                              </button>
                            </>
                          )}
                          {isDispatcher && (s.status === "CONFIRMED" || s.status === "FAILED_DELIVERY") && (
                            <button className="btn-primary btn-sm" onClick={() => setAssigning(s)}>
                              <Truck className="h-3.5 w-3.5" /> Assign
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
        </div>
      )}

      <AssignDialog
        shipment={assigning}
        open={assigning !== null}
        onClose={() => setAssigning(null)}
        onDone={reload}
      />
      <ConfirmDialog
        open={rejecting !== null}
        title={`Reject ${rejecting?.trackingCode ?? ""}?`}
        body="The customer will be notified with your reason. This cancels the request."
        confirmLabel="Reject request"
        danger
        busy={busy}
        onClose={() => setRejecting(null)}
        onConfirm={() =>
          rejecting &&
          act(
            () => postJson(`/api/shipments/${rejecting.id}/status`, { to: "CANCELLED", note: rejectReason || "Rejected by dispatcher" }),
            `${rejecting.trackingCode} rejected.`,
          ).then(() => { setRejecting(null); setRejectReason(""); })
        }
      >
        <textarea
          className="input mt-4"
          rows={3}
          placeholder="Reason (e.g. route not served this week, goods need special handling…)"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
        />
      </ConfirmDialog>
    </>
  );
}

export default function ShipmentsPage() {
  return (
    <Suspense>
      <ShipmentsInner />
    </Suspense>
  );
}
