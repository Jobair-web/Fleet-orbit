"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, MapPin, Play, Square, Truck } from "lucide-react";
import type { ShipmentDTO, TripDTO } from "@/lib/types";
import { postJson } from "@/components/api";
import AssignDialog from "@/components/AssignDialog";
import {
  CapacityBar, EmptyState, ErrorState, LoadingCards, PageHeader, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtAgo, fmtDateTime, fmtKg } from "@/lib/utils";

const FleetMap = dynamic(() => import("@/components/Map"), { ssr: false });

interface BoardData {
  shipments: ShipmentDTO[];
  deliveredToday: number;
  trips: (TripDTO & { latestPing: { lat: number; lng: number; recordedAt: string } | null })[];
}

const COLUMNS: { title: string; statuses: string[]; hint: string }[] = [
  { title: "Requests", statuses: ["REQUESTED"], hint: "Confirm or reject" },
  { title: "Unassigned", statuses: ["CONFIRMED", "FAILED_DELIVERY"], hint: "Needs driver + vehicle" },
  { title: "Assigned", statuses: ["ASSIGNED"], hint: "Trip planned" },
  { title: "In transit", statuses: ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"], hint: "On the road" },
];

export default function DispatchPage() {
  const { data, error, loading, reload } = useFetch<BoardData>("/api/dispatch", 8000);
  const [assigning, setAssigning] = useState<ShipmentDTO | null>(null);
  const [simulating, setSimulating] = useState(false);
  const simTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (simTimer.current) clearInterval(simTimer.current);
  }, []);

  const toggleSimulator = async () => {
    if (simulating) {
      if (simTimer.current) clearInterval(simTimer.current);
      simTimer.current = null;
      setSimulating(false);
      toast.info("Demo GPS simulator stopped");
      return;
    }
    const tick = async () => {
      try {
        const res = await postJson<{ moved: number; message: string }>("/api/simulator", {});
        if (res.moved === 0) {
          toast.warning(res.message);
          if (simTimer.current) clearInterval(simTimer.current);
          setSimulating(false);
        }
        reload();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Simulator failed");
        if (simTimer.current) clearInterval(simTimer.current);
        setSimulating(false);
      }
    };
    setSimulating(true);
    toast.success("Demo GPS simulator running — started trips move every 4 seconds");
    await tick();
    simTimer.current = setInterval(() => void tick(), 4000);
  };

  if (loading && !data) return (<><PageHeader title="Dispatch Board" /><LoadingCards /></>);
  if (error && !data) return (<><PageHeader title="Dispatch Board" /><ErrorState message={error} onRetry={reload} /></>);
  if (!data) return null;

  const markers = data.trips
    .filter((t) => t.latestPing)
    .map((t) => ({
      lat: t.latestPing!.lat,
      lng: t.latestPing!.lng,
      label: `${t.tripCode} · ${t.vehicle.plateNumber} · ${t.driver.user.name} · ${fmtAgo(t.latestPing!.recordedAt)}`,
      kind: "vehicle" as const,
    }));

  return (
    <>
      <PageHeader
        breadcrumb="Operations"
        title="Dispatch Board"
        subtitle="Live board — refreshes every 8 seconds. Confirm requests, assign capacity-checked trips, watch vehicles move."
        actions={
          <>
            <span className="badge bg-emerald-100 px-3 py-1.5 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
              Delivered today: {data.deliveredToday}
            </span>
            <button className={simulating ? "btn-danger" : "btn-dark"} onClick={() => void toggleSimulator()}>
              {simulating ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {simulating ? "Stop GPS simulator" : "Demo GPS simulator"}
            </button>
            <Link href="/shipments/new" className="btn-primary">Create shipment</Link>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-4 md:grid-cols-2">
        {COLUMNS.map((col) => {
          const items = data.shipments.filter((s) => col.statuses.includes(s.status));
          return (
            <section key={col.title} className="card flex max-h-[640px] flex-col">
              <header className="flex items-center justify-between border-b border-graphite-200 px-4 py-3 dark:border-graphite-800">
                <div>
                  <h2 className="font-extrabold">{col.title}</h2>
                  <p className="text-xs text-graphite-400">{col.hint}</p>
                </div>
                <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-graphite-950 px-2 font-bold text-white dark:bg-white dark:text-graphite-950">
                  {items.length}
                </span>
              </header>
              <div className="flex-1 space-y-3 overflow-y-auto p-3">
                {items.length === 0 && <EmptyState title="Empty" />}
                {items.map((s) => (
                  <article
                    key={s.id}
                    className={`rounded-2xl border p-3 ${
                      s.status === "FAILED_DELIVERY"
                        ? "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-500/10"
                        : s.priority === "URGENT"
                          ? "border-signal-300 bg-signal-50 dark:border-signal-700 dark:bg-signal-500/10"
                          : "border-graphite-200 dark:border-graphite-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/shipments/${s.id}`} className="font-mono text-sm font-bold text-signal-600 hover:underline">
                        {s.trackingCode}
                      </Link>
                      <StatusBadge status={s.status} />
                    </div>
                    <p className="mt-1 text-sm font-semibold">{s.description}</p>
                    <p className="text-xs text-graphite-500">
                      {s.customer?.name} · {fmtKg(s.weightKg)}
                      {s.priority === "URGENT" ? " · URGENT" : ""}
                    </p>
                    <p className="mt-1 text-xs text-graphite-500">
                      {s.pickupAddress} → {s.dropoffAddress}
                    </p>
                    <p className="text-xs text-graphite-400">Pickup {fmtDateTime(s.scheduledPickupAt)}</p>
                    {s.tripShipment && (
                      <p className="mt-1 text-xs font-semibold">
                        {s.tripShipment.trip.tripCode} · {s.tripShipment.trip.vehicle.plateNumber} ·{" "}
                        {s.tripShipment.trip.driver.user.name}
                      </p>
                    )}
                    {s.failureReason && <p className="mt-1 text-xs font-medium text-red-600">{s.failureReason}</p>}
                    <div className="mt-3 flex gap-2">
                      {s.status === "REQUESTED" && (
                        <button
                          className="btn-primary btn-sm flex-1"
                          onClick={async () => {
                            try {
                              await postJson(`/api/shipments/${s.id}/status`, { to: "CONFIRMED", note: "Confirmed from dispatch board." });
                              toast.success(`${s.trackingCode} confirmed`);
                              reload();
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : "Failed");
                            }
                          }}
                        >
                          <Check className="h-3.5 w-3.5" /> Confirm
                        </button>
                      )}
                      {(s.status === "CONFIRMED" || s.status === "FAILED_DELIVERY") && (
                        <button className="btn-primary btn-sm flex-1" onClick={() => setAssigning(s)}>
                          <Truck className="h-3.5 w-3.5" /> Assign trip
                        </button>
                      )}
                      <Link href={`/shipments/${s.id}`} className="btn-ghost btn-sm flex-1">Details</Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <section className="card p-3">
          <h2 className="flex items-center gap-2 px-2 pb-2 font-extrabold">
            <MapPin className="h-5 w-5 text-signal-500" /> Live fleet map
            <span className="text-xs font-medium text-graphite-400">
              {markers.length} vehicle{markers.length === 1 ? "" : "s"} reporting GPS
            </span>
          </h2>
          <FleetMap height={380} markers={markers} />
          {markers.length === 0 && (
            <p className="px-2 py-2 text-sm text-graphite-500">
              No GPS yet. Start a trip (driver screen), then run the Demo GPS simulator or let the
              driver share real location.
            </p>
          )}
        </section>

        <section className="card">
          <h2 className="p-5 pb-2 font-extrabold">Active trips &amp; load</h2>
          {data.trips.length === 0 ? (
            <EmptyState title="No active trips" hint="Assign a confirmed shipment to create the first trip." />
          ) : (
            <ul className="divide-y divide-graphite-100 dark:divide-graphite-800">
              {data.trips.map((t) => (
                <li key={t.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/trips/${t.id}`} className="font-bold hover:underline">
                      {t.tripCode} · {t.vehicle.plateNumber}
                    </Link>
                    <StatusBadge status={t.status} />
                  </div>
                  <p className="text-sm text-graphite-500">
                    {t.driver.user.name} · {t.shipments.length} shipment{t.shipments.length === 1 ? "" : "s"}
                    {t.latestPing ? ` · GPS ${fmtAgo(t.latestPing.recordedAt)}` : " · no GPS yet"}
                  </p>
                  <div className="mt-2">
                    <CapacityBar maxKg={t.vehicle.maxLoadKg} usedKg={t.loadKg ?? 0} plateNumber={t.vehicle.plateNumber} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <AssignDialog
        shipment={assigning}
        open={assigning !== null}
        onClose={() => setAssigning(null)}
        onDone={reload}
      />
    </>
  );
}
