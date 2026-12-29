"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useState } from "react";
import { toast } from "sonner";
import {
  Ban, Check, Download, KeyRound, Pencil, RotateCcw, Share2, Truck,
} from "lucide-react";
import type { MeUser, ShipmentDTO } from "@/lib/types";
import { postJson } from "@/components/api";
import AssignDialog from "@/components/AssignDialog";
import { DeliveryBriefCard } from "@/components/AgentCards";
import PodDialog from "@/components/PodDialog";
import { downloadDeliveryReceipt } from "@/components/receipt";
import {
  CapacityBar, ConfirmDialog, ErrorState, LoadingCards, PageHeader, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtAgo, fmtDateTime, fmtKg } from "@/lib/utils";

const FleetMap = dynamic(() => import("@/components/Map"), { ssr: false });

export default function ShipmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const meQ = useFetch<{ user: MeUser }>("/api/me");
  const { data, error, loading, reload } = useFetch<{ shipment: ShipmentDTO }>(
    `/api/shipments/${id}`,
    15000,
  );
  const [assigning, setAssigning] = useState(false);
  const [podOpen, setPodOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | {
    title: string; body: string; label: string; danger?: boolean;
    run: (note: string) => Promise<unknown>; success: string; needNote?: string;
  }>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading && !data) return (<><PageHeader title="Shipment" /><LoadingCards count={3} /></>);
  if (error && !data) return (<><PageHeader title="Shipment" /><ErrorState message={error} onRetry={reload} /></>);
  if (!data) return null;
  const s = data.shipment;
  const role = meQ.data?.user.role;
  const isDispatcher = role === "ADMIN" || role === "DISPATCHER";
  const isOwner = meQ.data?.user.id === s.customerId;
  const trip = s.tripShipment?.trip;
  const latestPing = trip?.locationPings?.[0];
  const pod = s.proofOfDelivery;

  const runConfirm = async () => {
    if (!confirm) return;
    if (confirm.needNote && !note.trim()) return toast.error(confirm.needNote);
    setBusy(true);
    try {
      await confirm.run(note.trim());
      toast.success(confirm.success);
      setConfirm(null);
      setNote("");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  const statusAction = (to: string) => (n: string) =>
    postJson(`/api/shipments/${s.id}/status`, { to, note: n || undefined });

  return (
    <>
      <PageHeader
        breadcrumb="Shipments / Detail"
        title={s.trackingCode}
        subtitle={`${s.description} · ${fmtKg(s.weightKg)}${s.volumeM3 ? ` · ${s.volumeM3} m³` : ""} · created ${fmtDateTime(s.createdAt)}`}
        actions={
          <>
            <StatusBadge status={s.status} />
            {s.priority === "URGENT" && <StatusBadge status="URGENT" />}
            <button
              className="btn-ghost btn-sm"
              onClick={async () => {
                const url = `${window.location.origin}/track/${s.trackingCode}`;
                await navigator.clipboard.writeText(url).catch(() => undefined);
                toast.success("Public tracking link copied", { description: url });
              }}
            >
              <Share2 className="h-3.5 w-3.5" /> Tracking link
            </button>
            {pod && (
              <button className="btn-ghost btn-sm" onClick={() => void downloadDeliveryReceipt(s)}>
                <Download className="h-3.5 w-3.5" /> PDF receipt
              </button>
            )}
          </>
        }
      />

      {(s.rejectReason || s.failureReason) && (
        <div className="card mb-4 border-red-300 bg-red-50 p-4 text-sm dark:border-red-800 dark:bg-red-500/10">
          <strong>{s.status === "FAILED_DELIVERY" ? "Failed delivery reason: " : "Reason: "}</strong>
          {s.failureReason ?? s.rejectReason}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <section className="card p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="label">Pickup</p>
                <p className="font-bold">{s.pickupAddress}</p>
                <p className="text-sm text-graphite-500">
                  {s.pickupContactName} · {s.pickupContactPhone}
                  <br />{fmtDateTime(s.scheduledPickupAt)}
                </p>
              </div>
              <div>
                <p className="label">Drop-off</p>
                <p className="font-bold">{s.dropoffAddress}</p>
                <p className="text-sm text-graphite-500">
                  {s.dropoffContactName} · {s.dropoffContactPhone}
                  {s.expectedDeliveryAt && <><br />Expected {fmtDateTime(s.expectedDeliveryAt)}</>}
                </p>
              </div>
              <div>
                <p className="label">Customer</p>
                <p className="font-bold">{s.customer?.name}</p>
                <p className="text-sm text-graphite-500">{s.customer?.phone ?? s.customer?.email}</p>
              </div>
              <div>
                <p className="label">Trip</p>
                {trip ? (
                  <>
                    <Link href={`/trips/${trip.id}`} className="font-bold text-signal-600 hover:underline">
                      {trip.tripCode}
                    </Link>
                    <p className="text-sm text-graphite-500">
                      {trip.vehicle.plateNumber} ({trip.vehicle.type.replaceAll("_", " ")}) · {trip.driver.user.name}
                      {trip.driver.user.phone ? ` · ${trip.driver.user.phone}` : ""}
                    </p>
                    <div className="mt-2">
                      <CapacityBar
                        maxKg={trip.vehicle.maxLoadKg}
                        usedKg={0}
                        addingKg={s.weightKg}
                        plateNumber={trip.vehicle.plateNumber}
                      />
                      <p className="text-[11px] text-graphite-400">This shipment against vehicle capacity (full trip load is checked on assignment).</p>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-graphite-500">Not assigned yet.</p>
                )}
              </div>
            </div>
            {s.notes && <p className="mt-4 rounded-xl bg-graphite-100 p-3 text-sm dark:bg-graphite-800">Note: {s.notes}</p>}
            {s.deliveryPin && (isOwner || isDispatcher) && s.status !== "DELIVERED" && (
              <p className="mt-4 flex items-center gap-2 rounded-xl bg-signal-50 p-3 text-sm font-semibold text-signal-700 dark:bg-signal-500/10 dark:text-signal-300">
                <KeyRound className="h-4 w-4" />
                Delivery PIN <span className="font-mono text-lg tracking-[0.3em]">{s.deliveryPin}</span>
                — the receiver reads this to the driver as proof of delivery.
              </p>
            )}

            {/* Actions */}
            <div className="mt-5 flex flex-wrap gap-2 border-t border-graphite-200 pt-4 dark:border-graphite-800">
              {isDispatcher && s.status === "REQUESTED" && (
                <>
                  <button className="btn-primary" onClick={() => setConfirm({
                    title: "Confirm this request?",
                    body: "The shipment becomes Confirmed and can be assigned to a driver + vehicle.",
                    label: "Confirm shipment",
                    run: statusAction("CONFIRMED"),
                    success: `${s.trackingCode} confirmed.`,
                  })}>
                    <Check className="h-4 w-4" /> Confirm request
                  </button>
                  <button className="btn-ghost text-red-600" onClick={() => setConfirm({
                    title: "Reject this request?",
                    body: "The customer is notified with your reason.",
                    label: "Reject request", danger: true, needNote: "Give the customer a reason.",
                    run: statusAction("CANCELLED"),
                    success: `${s.trackingCode} rejected.`,
                  })}>
                    <Ban className="h-4 w-4" /> Reject
                  </button>
                </>
              )}
              {isDispatcher && (s.status === "CONFIRMED" || s.status === "FAILED_DELIVERY") && (
                <button className="btn-primary" onClick={() => setAssigning(true)}>
                  <Truck className="h-4 w-4" /> Assign driver + vehicle
                </button>
              )}
              {isDispatcher && s.status === "FAILED_DELIVERY" && (
                <>
                  <button className="btn-ghost" onClick={() => setConfirm({
                    title: "Reschedule this shipment?",
                    body: "It goes back to Confirmed so you can assign a fresh trip. Add a note for the next driver.",
                    label: "Reschedule",
                    run: statusAction("CONFIRMED"),
                    success: `${s.trackingCode} rescheduled — assign a new trip.`,
                  })}>
                    <RotateCcw className="h-4 w-4" /> Reschedule
                  </button>
                  <button className="btn-ghost text-red-600" onClick={() => setConfirm({
                    title: "Mark as returned?",
                    body: "The goods go back to the sender. This is final.",
                    label: "Mark returned", danger: true,
                    run: statusAction("RETURNED"),
                    success: `${s.trackingCode} marked returned.`,
                  })}>
                    Mark returned
                  </button>
                </>
              )}
              {(isDispatcher || (isOwner && ["REQUESTED", "CONFIRMED", "ASSIGNED"].includes(s.status))) &&
                !["DELIVERED", "CANCELLED", "RETURNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(s.status) && (
                  <button className="btn-ghost text-red-600" onClick={() => setConfirm({
                    title: "Cancel this shipment?",
                    body: "Cancellation is allowed before pickup. The other side is notified.",
                    label: "Cancel shipment", danger: true,
                    run: statusAction("CANCELLED"),
                    success: `${s.trackingCode} cancelled.`,
                  })}>
                    <Ban className="h-4 w-4" /> Cancel
                  </button>
                )}
              {(isDispatcher || (isOwner && s.status === "REQUESTED")) &&
                ["REQUESTED", "CONFIRMED", "ASSIGNED", "FAILED_DELIVERY"].includes(s.status) && (
                  <Link href={`/shipments/${s.id}/edit`} className="btn-ghost">
                    <Pencil className="h-4 w-4" /> Edit details
                  </Link>
                )}
              {role === "DRIVER" && s.status === "OUT_FOR_DELIVERY" && (
                <button className="btn-primary px-6 py-3" onClick={() => setPodOpen(true)}>
                  <Check className="h-5 w-5" /> Deliver — proof of delivery
                </button>
              )}
              {role === "DRIVER" && trip && (
                <Link href={`/driver/trips/${trip.id}`} className="btn-dark">Open my trip screen</Link>
              )}
            </div>
          </section>

          <section className="card p-3">
            <FleetMap
              height={380}
              markers={[
                { lat: s.pickupLat, lng: s.pickupLng, label: `Pickup: ${s.pickupAddress}`, kind: "pickup" },
                { lat: s.dropoffLat, lng: s.dropoffLng, label: `Drop-off: ${s.dropoffAddress}`, kind: "dropoff" },
                ...(latestPing
                  ? [{ lat: latestPing.lat, lng: latestPing.lng, label: `${trip?.vehicle.plateNumber} · ${fmtAgo(latestPing.recordedAt)}`, kind: "vehicle" as const }]
                  : []),
              ]}
              route={[
                { lat: s.pickupLat, lng: s.pickupLng },
                ...(latestPing ? [{ lat: latestPing.lat, lng: latestPing.lng }] : []),
                { lat: s.dropoffLat, lng: s.dropoffLng },
              ]}
            />
            {latestPing && (
              <p className="px-2 py-2 text-xs text-graphite-500">
                Vehicle location updated {fmtAgo(latestPing.recordedAt)} · {latestPing.lat.toFixed(5)}, {latestPing.lng.toFixed(5)}
              </p>
            )}
          </section>

          {(isDispatcher || (role === "CUSTOMER" && isOwner)) && (
            <DeliveryBriefCard shipmentId={s.id} />
          )}

          {pod && (
            <section className="card p-5">
              <h2 className="mb-3 font-extrabold">Proof of delivery</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="text-sm">
                  <p>Received by <strong>{pod.recipientName}</strong></p>
                  <p className="text-graphite-500">{fmtDateTime(pod.deliveredAt)}</p>
                  <p className="mt-1">{pod.otpVerified ? "✓ Delivery PIN verified" : "PIN not used"}</p>
                  {pod.lat != null && pod.lng != null && (
                    <p className="text-graphite-500">GPS {pod.lat.toFixed(6)}, {pod.lng.toFixed(6)}</p>
                  )}
                  {pod.note && <p className="mt-1">Note: {pod.note}</p>}
                  <button className="btn-primary btn-sm mt-4" onClick={() => void downloadDeliveryReceipt(s)}>
                    <Download className="h-3.5 w-3.5" /> Download PDF receipt
                  </button>
                </div>
                <div className="space-y-3">
                  {pod.signatureUrl && (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={pod.signatureUrl} alt="Recipient signature" className="h-28 w-full rounded-xl border border-graphite-200 bg-white object-contain dark:border-graphite-700" />
                      <figcaption className="mt-1 text-xs text-graphite-500">Recipient signature</figcaption>
                    </figure>
                  )}
                  {pod.photoUrl && (
                    <figure>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={pod.photoUrl} alt="Delivery photo proof" className="h-44 w-full rounded-xl object-cover" />
                      <figcaption className="mt-1 text-xs text-graphite-500">Delivery photo</figcaption>
                    </figure>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        <aside className="card h-fit p-5">
          <h2 className="mb-4 font-extrabold">Status timeline</h2>
          <ol className="space-y-4">
            {[...(s.statusHistory ?? [])].reverse().map((event) => (
              <li key={event.id} className="flex gap-3">
                <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full bg-signal-500" />
                <div>
                  <p className="font-semibold">{event.status.replaceAll("_", " ")}</p>
                  <p className="text-xs text-graphite-400">
                    {fmtDateTime(event.createdAt)}
                    {event.changedBy ? ` · ${event.changedBy.name} (${event.changedBy.role.replaceAll("_", " ")})` : ""}
                  </p>
                  {event.note && <p className="mt-0.5 text-sm text-graphite-500">{event.note}</p>}
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </div>

      <AssignDialog shipment={s} open={assigning} onClose={() => setAssigning(false)} onDone={reload} />
      <PodDialog shipment={s} open={podOpen} onClose={() => setPodOpen(false)} onDone={reload} />
      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        body={confirm?.body ?? ""}
        confirmLabel={confirm?.label}
        danger={confirm?.danger}
        busy={busy}
        onClose={() => { setConfirm(null); setNote(""); }}
        onConfirm={() => void runConfirm()}
      >
        <textarea
          className="input mt-4"
          rows={3}
          placeholder={confirm?.needNote ?? "Note (optional) — shown in the timeline"}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </ConfirmDialog>
    </>
  );
}
