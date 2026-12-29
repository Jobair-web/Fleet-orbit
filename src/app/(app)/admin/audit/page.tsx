"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import type { PageDTO } from "@/lib/types";
import { EmptyState, ErrorState, LoadingCards, PageHeader, Pagination, useFetch } from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";

interface AuditDTO {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  meta: Record<string, unknown> | null;
  createdAt: string;
  actor: { name: string; email: string; role: string } | null;
}

const ENTITIES = ["", "Shipment", "Trip", "Vehicle", "DriverProfile", "MaintenanceRecord", "User"];

export default function AuditPage() {
  const [entity, setEntity] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ page: String(page), pageSize: "30" });
  if (entity) query.set("entity", entity);
  if (q.trim()) query.set("q", q.trim());
  const { data, error, loading, reload } = useFetch<PageDTO<AuditDTO>>(`/api/audit?${query}`);

  return (
    <>
      <PageHeader
        breadcrumb="Admin"
        title="Audit Log"
        subtitle="Every mutation — assignments, capacity checks, status changes, role edits — written in the same transaction as the change."
      />
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
          <input className="input pl-9" placeholder="Search action, e.g. trip.created, shipment.status…" value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search audit actions" />
        </div>
        <select className="input" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }} aria-label="Filter entity">
          {ENTITIES.map((e) => <option key={e} value={e}>{e || "All entities"}</option>)}
        </select>
      </div>

      {loading && !data && <LoadingCards count={3} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? <EmptyState title="No audit entries match" /> : (
            <div className="table-wrap">
              <table className="w-full min-w-[900px]">
                <thead><tr className="border-b border-graphite-200 dark:border-graphite-800">
                  <th className="th">When</th><th className="th">Actor</th><th className="th">Action</th>
                  <th className="th">Entity</th><th className="th">Details</th>
                </tr></thead>
                <tbody>
                  {data.items.map((row) => (
                    <tr key={row.id} className="border-b border-graphite-100 last:border-0 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50">
                      <td className="td whitespace-nowrap text-graphite-500">{fmtDateTime(row.createdAt)}</td>
                      <td className="td">
                        {row.actor ? (
                          <>
                            <p className="font-semibold">{row.actor.name}</p>
                            <p className="text-xs text-graphite-500">{row.actor.role.replaceAll("_", " ")}</p>
                          </>
                        ) : (
                          <span className="text-graphite-400">System / seed</span>
                        )}
                      </td>
                      <td className="td"><span className="badge bg-graphite-950 font-mono normal-case text-white dark:bg-white dark:text-graphite-950">{row.action}</span></td>
                      <td className="td">
                        {row.entity}
                        <p className="max-w-[160px] truncate font-mono text-[11px] text-graphite-400">{row.entityId}</p>
                      </td>
                      <td className="td max-w-[380px]">
                        <code className="block truncate text-xs text-graphite-500" title={row.meta ? JSON.stringify(row.meta) : ""}>
                          {row.meta ? JSON.stringify(row.meta) : "—"}
                        </code>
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
    </>
  );
}
