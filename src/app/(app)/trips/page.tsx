"use client";

import Link from "next/link";
import { useState } from "react";
import { Search } from "lucide-react";
import type { PageDTO, TripDTO } from "@/lib/types";
import {
  CapacityBar, EmptyState, ErrorState, LoadingCards, PageHeader, Pagination, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";

export default function TripsPage() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ page: String(page), pageSize: "15" });
  if (status) query.set("status", status);
  if (q.trim()) query.set("q", q.trim());
  const { data, error, loading, reload } = useFetch<PageDTO<TripDTO>>(`/api/trips?${query}`, 20000);

  return (
    <>
      <PageHeader
        breadcrumb="Operations"
        title="Trips"
        subtitle="One driver + one vehicle carrying one or more shipments. Load is capacity-checked on every change."
      />
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
          <input className="input pl-9" placeholder="Search trip code…" value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search trips" />
        </div>
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Trip status">
          <option value="">All statuses</option>
          {["PLANNED", "STARTED", "COMPLETED", "CANCELLED"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {loading && !data && <LoadingCards count={3} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? (
            <EmptyState title="No trips yet" hint="Assign a confirmed shipment from the dispatch board to create a trip." />
          ) : (
            <div className="table-wrap">
              <table className="w-full min-w-[960px]">
                <thead><tr className="border-b border-graphite-200 dark:border-graphite-800">
                  <th className="th">Trip</th><th className="th">Driver</th><th className="th">Vehicle & load</th>
                  <th className="th">Shipments</th><th className="th">Planned start</th><th className="th">Distance</th><th className="th">Status</th>
                </tr></thead>
                <tbody>
                  {data.items.map((t) => (
                    <tr key={t.id} className="border-b border-graphite-100 last:border-0 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50">
                      <td className="td">
                        <Link href={`/trips/${t.id}`} className="font-mono font-bold text-signal-600 hover:underline">{t.tripCode}</Link>
                        {t.startedAt && <p className="text-xs text-graphite-500">Started {fmtDateTime(t.startedAt)}</p>}
                        {t.endedAt && <p className="text-xs text-graphite-500">Ended {fmtDateTime(t.endedAt)}</p>}
                      </td>
                      <td className="td">
                        <p className="font-semibold">{t.driver.user.name}</p>
                        <p className="text-xs text-graphite-500">{t.driver.user.phone ?? ""}</p>
                      </td>
                      <td className="td min-w-[230px]">
                        <p className="font-semibold">{t.vehicle.plateNumber} <span className="text-xs font-normal text-graphite-500">{t.vehicle.type.replaceAll("_", " ")}</span></p>
                        <CapacityBar maxKg={t.vehicle.maxLoadKg} usedKg={t.loadKg ?? 0} />
                      </td>
                      <td className="td">
                        {t.shipments.map((s) => (
                          <Link key={s.id} href={`/shipments/${s.shipment.id}`} className="mr-1 font-mono text-xs font-semibold hover:underline">
                            {s.shipment.trackingCode}
                          </Link>
                        ))}
                      </td>
                      <td className="td text-graphite-500">{fmtDateTime(t.plannedStartAt)}</td>
                      <td className="td">{t.distanceKm != null ? `${t.distanceKm} km` : "—"}</td>
                      <td className="td"><StatusBadge status={t.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
        </div>
      )}
    </>
  );
}
