"use client";

import Link from "next/link";
import { ChevronRight, MapPin, Package, Truck } from "lucide-react";
import type { PageDTO, TripDTO } from "@/lib/types";
import { CapacityBar, EmptyState, ErrorState, LoadingCards, PageHeader, StatusBadge, useFetch } from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";

/** Driver home — mobile-first list of own trips with big tap targets. */
export default function DriverHomePage() {
  const { data, error, loading, reload } = useFetch<PageDTO<TripDTO>>("/api/trips?pageSize=30", 15000);
  const trips = data?.items ?? [];
  const active = trips.filter((t) => ["PLANNED", "STARTED"].includes(t.status));
  const done = trips.filter((t) => ["COMPLETED", "CANCELLED"].includes(t.status));

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        breadcrumb="Driver"
        title="My Trips"
        subtitle="Tap a trip to start it, update each shipment, share GPS and collect proof of delivery."
      />
      {loading && !data && <LoadingCards count={2} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && active.length === 0 && (
        <div className="card">
          <EmptyState
            title="No trip assigned right now"
            hint="When dispatch assigns you a trip it will appear here with the vehicle, stops and big action buttons."
          />
        </div>
      )}
      <div className="space-y-4">
        {active.map((t) => (
          <Link key={t.id} href={`/driver/trips/${t.id}`} className="card block p-5 transition hover:-translate-y-0.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-lg font-extrabold">{t.tripCode}</p>
                <p className="flex items-center gap-1.5 text-sm text-graphite-500">
                  <Truck className="h-4 w-4 text-signal-500" />
                  {t.vehicle.plateNumber} · {t.vehicle.type.replaceAll("_", " ")}
                </p>
                <p className="text-sm text-graphite-500">Planned {fmtDateTime(t.plannedStartAt)}</p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <StatusBadge status={t.status} />
                <ChevronRight className="h-6 w-6 text-graphite-300" />
              </div>
            </div>
            <div className="mt-4">
              <CapacityBar maxKg={t.vehicle.maxLoadKg} usedKg={t.loadKg ?? 0} />
            </div>
            <ul className="mt-4 space-y-2">
              {t.shipments.map((link) => (
                <li key={link.id} className="flex items-start gap-2 text-sm">
                  <Package className="mt-0.5 h-4 w-4 shrink-0 text-signal-500" />
                  <span className="flex-1">
                    <strong>{link.shipment.trackingCode}</strong> · {link.shipment.description}
                    <span className="block text-xs text-graphite-500">
                      <MapPin className="mr-0.5 inline h-3 w-3" />
                      {link.shipment.pickupAddress} → {link.shipment.dropoffAddress}
                    </span>
                  </span>
                  <StatusBadge status={link.shipment.status} />
                </li>
              ))}
            </ul>
            <span className="btn-primary mt-5 w-full py-3.5 text-base">
              {t.status === "PLANNED" ? "Open trip — start driving" : "Continue trip"}
            </span>
          </Link>
        ))}
      </div>

      {done.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 font-extrabold">Finished trips</h2>
          <div className="card divide-y divide-graphite-100 dark:divide-graphite-800">
            {done.slice(0, 10).map((t) => (
              <Link key={t.id} href={`/driver/trips/${t.id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-graphite-50 dark:hover:bg-graphite-800/50">
                <span>
                  <span className="font-mono font-bold">{t.tripCode}</span>
                  <span className="block text-xs text-graphite-500">
                    {t.vehicle.plateNumber} · {t.shipments.length} shipments
                    {t.distanceKm != null ? ` · ${t.distanceKm} km` : ""}
                  </span>
                </span>
                <StatusBadge status={t.status} />
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
