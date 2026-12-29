"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Play, Square } from "lucide-react";
import type { TripDTO } from "@/lib/types";
import { postJson } from "@/components/api";
import { CapacityBar, EmptyState, ErrorState, LoadingCards, PageHeader, StatusBadge, useFetch } from "@/components/ui";
import { fmtAgo } from "@/lib/utils";

const FleetMap = dynamic(() => import("@/components/Map"), { ssr: false });

interface BoardData {
  trips: (TripDTO & { latestPing: { lat: number; lng: number; recordedAt: string; speed: number | null } | null })[];
}

export default function LiveMapPage() {
  const { data, error, loading, reload } = useFetch<BoardData>("/api/dispatch", 8000);
  const [simulating, setSimulating] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const toggle = async () => {
    if (simulating) {
      if (timer.current) clearInterval(timer.current);
      setSimulating(false);
      return;
    }
    const tick = async () => {
      try {
        const res = await postJson<{ moved: number; message: string }>("/api/simulator", {});
        if (res.moved === 0) {
          toast.warning(res.message);
          if (timer.current) clearInterval(timer.current);
          setSimulating(false);
        }
        reload();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Simulator failed");
        if (timer.current) clearInterval(timer.current);
        setSimulating(false);
      }
    };
    setSimulating(true);
    await tick();
    timer.current = setInterval(() => void tick(), 4000);
  };

  if (loading && !data) return (<><PageHeader title="Live Fleet Map" /><LoadingCards count={2} /></>);
  if (error && !data) return (<><PageHeader title="Live Fleet Map" /><ErrorState message={error} onRetry={reload} /></>);
  const trips = data?.trips ?? [];
  const markers = trips.flatMap((t) => [
    ...(t.latestPing
      ? [{
          lat: t.latestPing.lat, lng: t.latestPing.lng,
          label: `${t.vehicle.plateNumber} · ${t.driver.user.name} · ${t.tripCode} · ${fmtAgo(t.latestPing.recordedAt)}`,
          kind: "vehicle" as const,
        }]
      : []),
    ...t.shipments
      .filter((s) => !["DELIVERED", "CANCELLED", "RETURNED"].includes(s.shipment.status))
      .map((s) => ({
        lat: s.shipment.dropoffLat, lng: s.shipment.dropoffLng,
        label: `Drop-off ${s.shipment.trackingCode}: ${s.shipment.dropoffAddress}`,
        kind: "dropoff" as const,
      })),
  ]);

  return (
    <>
      <PageHeader
        breadcrumb="Operations"
        title="Live Fleet Map"
        subtitle="All active vehicles and their next drop-offs. Refreshes every 8 seconds; drivers share GPS from their trip screen."
        actions={
          <button className={simulating ? "btn-danger" : "btn-dark"} onClick={() => void toggle()}>
            {simulating ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {simulating ? "Stop simulator" : "Demo GPS simulator"}
          </button>
        }
      />
      <div className="card p-3">
        <FleetMap height={520} markers={markers} />
      </div>
      <section className="card mt-4">
        <h2 className="p-5 pb-2 font-extrabold">Active trips ({trips.length})</h2>
        {trips.length === 0 ? (
          <EmptyState title="No active trips" hint="Assign a shipment from the dispatch board to start one." />
        ) : (
          <div className="table-wrap">
            <table className="w-full min-w-[820px]">
              <thead><tr className="border-y border-graphite-200 dark:border-graphite-800">
                <th className="th">Trip</th><th className="th">Vehicle / Driver</th><th className="th">Load</th>
                <th className="th">Shipments</th><th className="th">Last GPS</th><th className="th">Status</th>
              </tr></thead>
              <tbody>
                {trips.map((t) => (
                  <tr key={t.id} className="border-b border-graphite-100 last:border-0 dark:border-graphite-800">
                    <td className="td"><Link href={`/trips/${t.id}`} className="font-bold text-signal-600 hover:underline">{t.tripCode}</Link></td>
                    <td className="td">{t.vehicle.plateNumber}<p className="text-xs text-graphite-500">{t.driver.user.name}</p></td>
                    <td className="td min-w-[220px]"><CapacityBar maxKg={t.vehicle.maxLoadKg} usedKg={t.loadKg ?? 0} /></td>
                    <td className="td">{t.shipments.map((s) => s.shipment.trackingCode).join(", ")}</td>
                    <td className="td text-graphite-500">
                      {t.latestPing ? `${fmtAgo(t.latestPing.recordedAt)}${t.latestPing.speed ? ` · ${Math.round(t.latestPing.speed)} km/h` : ""}` : "No GPS yet"}
                    </td>
                    <td className="td"><StatusBadge status={t.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
