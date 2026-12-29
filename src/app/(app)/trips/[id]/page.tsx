"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Ban, CheckCircle2, Play, Repeat, Trash2 } from "lucide-react";
import type { DriverDTO, MeUser, PageDTO, TripDTO, VehicleDTO } from "@/lib/types";
import { patchJson, postJson } from "@/components/api";
import {
  CapacityBar, ConfirmDialog, ErrorState, Field, LoadingCards, Modal, PageHeader, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtAgo, fmtDateTime, fmtKg } from "@/lib/utils";

const FleetMap = dynamic(() => import("@/components/Map"), { ssr: false });

export default function TripDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const meQ = useFetch<{ user: MeUser }>("/api/me");
  const { data, error, loading, reload } = useFetch<{ trip: TripDTO }>(`/api/trips/${id}`, 12000);
  const pingsQ = useFetch<{ pings: { lat: number; lng: number; recordedAt: string }[] }>(
    `/api/trips/${id}/location`,
    12000,
  );
  const vehiclesQ = useFetch<PageDTO<VehicleDTO>>("/api/vehicles?pageSize=100");
  const driversQ = useFetch<PageDTO<DriverDTO>>("/api/drivers?pageSize=100");
  const [swapVehicle, setSwapVehicle] = useState(false);
  const [swapDriver, setSwapDriver] = useState(false);
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading && !data) return (<><PageHeader title="Trip" /><LoadingCards count={3} /></>);
  if (error && !data) return (<><PageHeader title="Trip" /><ErrorState message={error} onRetry={reload} /></>);
  if (!data) return null;
  const t = data.trip;
  const role = meQ.data?.user.role;
  const isDispatcher = role === "ADMIN" || role === "DISPATCHER";
  const active = ["PLANNED", "STARTED"].includes(t.status);
  const pings = pingsQ.data?.pings ?? [];
  const latest = pings[pings.length - 1];

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      reload();
      pingsQ.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed", { duration: 8000 });
    } finally {
      setBusy(false);
    }
  };

  const moveStop = (index: number, dir: -1 | 1) => {
    const order = t.shipments.map((s) => ({ shipmentId: s.shipment.id, stopOrder: s.stopOrder }));
    const other = index + dir;
    if (other < 0 || other >= order.length) return;
    [order[index].stopOrder, order[other].stopOrder] = [order[other].stopOrder, order[index].stopOrder];
    void act(
      () => patchJson(`/api/trips/${t.id}`, { action: "reorder", order }),
      "Stop order updated",
    );
  };

  const selectedVehicle = vehiclesQ.data?.items.find((v) => v.id === vehicleId);

  return (
    <>
      <PageHeader
        breadcrumb="Trips / Detail"
        title={t.tripCode}
        subtitle={`${t.vehicle.plateNumber} (${t.vehicle.type.replaceAll("_", " ")}) · Driver ${t.driver.user.name} · planned ${fmtDateTime(t.plannedStartAt)}`}
        actions={
          <>
            <StatusBadge status={t.status} />
            {isDispatcher && t.status === "PLANNED" && (
              <button className="btn-primary" disabled={busy}
                onClick={() => act(() => postJson(`/api/trips/${t.id}/start`, {}), "Trip started — driver and vehicle are ON TRIP")}>
                <Play className="h-4 w-4" /> Start trip
              </button>
            )}
            {isDispatcher && t.status === "STARTED" && (
              <button className="btn-primary" disabled={busy}
                onClick={() => act(() => postJson(`/api/trips/${t.id}/complete`, {}), "Trip completed — driver and vehicle freed")}>
                <CheckCircle2 className="h-4 w-4" /> Complete trip
              </button>
            )}
            {isDispatcher && active && (
              <>
                <button className="btn-ghost" onClick={() => setSwapVehicle(true)}>
                  <Repeat className="h-4 w-4" /> Swap vehicle
                </button>
                <button className="btn-ghost" onClick={() => setSwapDriver(true)}>
                  <Repeat className="h-4 w-4" /> Swap driver
                </button>
                <button className="btn-ghost text-red-600" onClick={() => setConfirmCancel(true)}>
                  <Ban className="h-4 w-4" /> Cancel trip
                </button>
              </>
            )}
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <section className="card p-5">
            <h2 className="mb-3 font-extrabold">Load vs capacity</h2>
            <CapacityBar maxKg={t.vehicle.maxLoadKg} usedKg={t.loadKg ?? 0} plateNumber={t.vehicle.plateNumber} />
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
              <div><p className="label">Shipments</p><p className="font-bold">{t.shipments.length}</p></div>
              <div><p className="label">Start odometer</p><p className="font-bold">{t.startOdometer != null ? `${t.startOdometer.toLocaleString()} km` : "—"}</p></div>
              <div><p className="label">End odometer</p><p className="font-bold">{t.endOdometer != null ? `${t.endOdometer.toLocaleString()} km` : "—"}</p></div>
              <div><p className="label">Distance</p><p className="font-bold">{t.distanceKm != null ? `${t.distanceKm} km` : "—"}</p></div>
            </div>
            {latest && <p className="mt-3 text-xs text-graphite-500">Last GPS {fmtAgo(latest.recordedAt)} · {pings.length} pings recorded</p>}
          </section>

          <section className="card">
            <h2 className="p-5 pb-2 font-extrabold">Stops (in order)</h2>
            <ol className="divide-y divide-graphite-100 dark:divide-graphite-800">
              {t.shipments.map((link, i) => {
                const s = link.shipment;
                return (
                  <li key={link.id} className="flex flex-wrap items-center gap-3 p-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-graphite-950 font-bold text-white dark:bg-white dark:text-graphite-950">
                      {link.stopOrder}
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link href={`/shipments/${s.id}`} className="font-mono font-bold text-signal-600 hover:underline">
                        {s.trackingCode}
                      </Link>
                      <span className="ml-2"><StatusBadge status={s.status} /></span>
                      <p className="truncate text-sm text-graphite-500">
                        {s.description} · {fmtKg(s.weightKg)} · {s.customer?.name}
                      </p>
                      <p className="truncate text-xs text-graphite-400">{s.pickupAddress} → {s.dropoffAddress}</p>
                    </div>
                    {isDispatcher && active && (
                      <div className="flex gap-1">
                        <button className="btn-ghost btn-sm" disabled={busy || i === 0} onClick={() => moveStop(i, -1)} aria-label="Move stop up">
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button className="btn-ghost btn-sm" disabled={busy || i === t.shipments.length - 1} onClick={() => moveStop(i, 1)} aria-label="Move stop down">
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        {s.status === "ASSIGNED" && (
                          <button
                            className="btn-ghost btn-sm text-red-600"
                            disabled={busy}
                            onClick={() => act(
                              () => patchJson(`/api/trips/${t.id}`, { action: "remove-shipment", shipmentId: s.id }),
                              `${s.trackingCode} unassigned — back to Confirmed`,
                            )}
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Unassign
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
              {t.shipments.length === 0 && <li className="p-5 text-sm text-graphite-500">No shipments on this trip.</li>}
            </ol>
          </section>
        </div>

        <section className="card h-fit p-3">
          <h2 className="px-2 pb-2 font-extrabold">Route &amp; live position</h2>
          <FleetMap
            height={460}
            markers={[
              ...t.shipments.flatMap((link) => [
                { lat: link.shipment.pickupLat, lng: link.shipment.pickupLng, label: `Pickup ${link.shipment.trackingCode}`, kind: "pickup" as const },
                { lat: link.shipment.dropoffLat, lng: link.shipment.dropoffLng, label: `Drop-off ${link.shipment.trackingCode}: ${link.shipment.dropoffAddress}`, kind: "dropoff" as const },
              ]),
              ...(latest ? [{ lat: latest.lat, lng: latest.lng, label: `${t.vehicle.plateNumber} · ${fmtAgo(latest.recordedAt)}`, kind: "vehicle" as const }] : []),
            ]}
            route={pings.length > 1 ? pings : t.shipments.flatMap((l) => [
              { lat: l.shipment.pickupLat, lng: l.shipment.pickupLng },
              { lat: l.shipment.dropoffLat, lng: l.shipment.dropoffLng },
            ])}
          />
        </section>
      </div>

      <Modal open={swapVehicle} onClose={() => setSwapVehicle(false)} title="Swap vehicle (capacity re-checked)">
        <Field label="New vehicle">
          <select className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            <option value="">Select vehicle…</option>
            {(vehiclesQ.data?.items ?? []).map((v) => {
              const fits = (t.loadKg ?? 0) <= v.maxLoadKg;
              const disabled = Boolean(v.blockReason) || (Boolean(v.hasActiveTrip) && v.id !== t.vehicleId) || !fits || v.id === t.vehicleId;
              return (
                <option key={v.id} value={v.id} disabled={disabled}>
                  {v.plateNumber} · {v.type.replaceAll("_", " ")} · max {v.maxLoadKg.toLocaleString()} kg
                  {v.id === t.vehicleId ? " · current" : !fits ? ` · too small for ${(t.loadKg ?? 0).toLocaleString()} kg load` : v.blockReason ? ` · ${v.blockReason}` : v.hasActiveTrip ? " · on another trip" : ""}
                </option>
              );
            })}
          </select>
        </Field>
        {selectedVehicle && (
          <div className="mt-4">
            <CapacityBar maxKg={selectedVehicle.maxLoadKg} usedKg={0} addingKg={t.loadKg ?? 0} plateNumber={selectedVehicle.plateNumber} />
          </div>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setSwapVehicle(false)}>Cancel</button>
          <button className="btn-primary" disabled={busy || !vehicleId}
            onClick={() => act(
              () => patchJson(`/api/trips/${t.id}`, { action: "swap-vehicle", vehicleId }),
              `Vehicle swapped to ${selectedVehicle?.plateNumber}`,
            ).then(() => setSwapVehicle(false))}>
            Swap vehicle
          </button>
        </div>
      </Modal>

      <Modal open={swapDriver} onClose={() => setSwapDriver(false)} title="Swap driver">
        <Field label="New driver">
          <select className="input" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
            <option value="">Select driver…</option>
            {(driversQ.data?.items ?? []).map((d) => (
              <option key={d.id} value={d.id}
                disabled={Boolean(d.blockReason) || Boolean(d.activeTrip) || d.id === t.driverId}>
                {d.user.name} — {d.status.replaceAll("_", " ")}
                {d.id === t.driverId ? " · current" : d.activeTrip ? ` · on ${d.activeTrip.tripCode}` : d.blockReason ? ` · ${d.blockReason}` : ""}
              </option>
            ))}
          </select>
        </Field>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setSwapDriver(false)}>Cancel</button>
          <button className="btn-primary" disabled={busy || !driverId}
            onClick={() => act(
              () => patchJson(`/api/trips/${t.id}`, { action: "swap-driver", driverId }),
              "Driver swapped",
            ).then(() => setSwapDriver(false))}>
            Swap driver
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmCancel}
        title={`Cancel trip ${t.tripCode}?`}
        body="Assigned shipments go back to Confirmed for a new assignment. Trips with picked-up goods cannot be cancelled."
        confirmLabel="Cancel trip"
        danger
        busy={busy}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => act(
          () => patchJson(`/api/trips/${t.id}`, { action: "cancel" }),
          `Trip ${t.tripCode} cancelled`,
        ).then(() => setConfirmCancel(false))}
      />
    </>
  );
}
