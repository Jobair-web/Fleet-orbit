"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Play, Plus, Wrench } from "lucide-react";
import type { MeUser, PageDTO, VehicleDTO } from "@/lib/types";
import { patchJson, postJson } from "@/components/api";
import {
  EmptyState, ErrorState, Field, LoadingCards, Modal, PageHeader, Pagination, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtDate, fmtMoney } from "@/lib/utils";

interface MaintenanceDTO {
  id: string;
  vehicleId: string;
  type: string;
  description: string;
  scheduledDate: string;
  completedDate: string | null;
  status: string;
  cost: number;
  odometerAtService: number | null;
  nextServiceKm: number | null;
  nextServiceDate: string | null;
  vendor: string | null;
  overdue: boolean;
  dueSoon: boolean;
  vehicle: { id: string; plateNumber: string; type: string; status: string; odometerKm: number };
  createdBy: { name: string };
}

const TYPES = ["ROUTINE", "REPAIR", "INSPECTION", "TIRE", "OTHER"];
const STATUSES = ["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

export default function MaintenancePage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    vehicleId: "", type: "ROUTINE", description: "",
    scheduledDate: new Date().toISOString().slice(0, 10),
    status: "SCHEDULED", cost: 0, odometerAtService: "", nextServiceKm: "",
    nextServiceDate: "", vendor: "",
  });

  const meQ = useFetch<{ user: MeUser }>("/api/me");
  const canEdit = meQ.data?.user.role === "ADMIN" || meQ.data?.user.role === "FLEET_MANAGER";
  const vehiclesQ = useFetch<PageDTO<VehicleDTO>>("/api/vehicles?pageSize=100");

  const query = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (status) query.set("status", status);
  const { data, error, loading, reload } = useFetch<PageDTO<MaintenanceDTO>>(`/api/maintenance?${query}`);

  const totalCost = (data?.items ?? [])
    .filter((m) => m.status === "COMPLETED")
    .reduce((a, m) => a + m.cost, 0);
  const overdueCount = (data?.items ?? []).filter((m) => m.overdue).length;

  const create = async () => {
    if (!form.vehicleId || !form.description.trim())
      return toast.error("Choose a vehicle and describe the work.");
    setBusy(true);
    try {
      await postJson("/api/maintenance", {
        vehicleId: form.vehicleId,
        type: form.type,
        description: form.description.trim(),
        scheduledDate: new Date(form.scheduledDate).toISOString(),
        status: form.status,
        cost: Number(form.cost) || 0,
        odometerAtService: form.odometerAtService ? Number(form.odometerAtService) : undefined,
        nextServiceKm: form.nextServiceKm ? Number(form.nextServiceKm) : undefined,
        nextServiceDate: form.nextServiceDate ? new Date(form.nextServiceDate).toISOString() : undefined,
        vendor: form.vendor || undefined,
      });
      toast.success(
        form.status === "IN_PROGRESS"
          ? "Maintenance started — vehicle is blocked from assignment until completed."
          : "Maintenance scheduled",
      );
      setCreating(false);
      reload();
      vehiclesQ.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not schedule maintenance", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  const transition = async (record: MaintenanceDTO, next: string) => {
    setBusy(true);
    try {
      await patchJson(`/api/maintenance/${record.id}`, { status: next });
      toast.success(
        next === "COMPLETED"
          ? `${record.vehicle.plateNumber} maintenance completed — vehicle is available again.`
          : next === "IN_PROGRESS"
            ? `${record.vehicle.plateNumber} is now in maintenance and blocked from assignment.`
            : `Maintenance ${next.toLowerCase()}`,
      );
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumb="Fleet"
        title="Maintenance"
        subtitle="Schedules, reminders by date and odometer, and cost history. Starting work blocks the vehicle from assignment; completing frees it."
        actions={canEdit && (
          <button className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Schedule maintenance
          </button>
        )}
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="label">Completed cost (this page)</p>
          <p className="text-2xl font-extrabold">{fmtMoney(totalCost)}</p>
        </div>
        <div className="card p-5">
          <p className="label">Overdue / due by odometer</p>
          <p className={`text-2xl font-extrabold ${overdueCount ? "text-red-600" : ""}`}>{overdueCount}</p>
        </div>
        <div className="card p-4">
          <Field label="Filter by status">
            <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
        </div>
      </div>

      {loading && !data && <LoadingCards count={3} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? (
            <EmptyState title="No maintenance records" hint="Schedule the first service for a vehicle." />
          ) : (
            <div className="table-wrap">
              <table className="w-full min-w-[980px]">
                <thead><tr className="border-y border-graphite-200 dark:border-graphite-800">
                  <th className="th">Vehicle</th><th className="th">Work</th><th className="th">Scheduled</th>
                  <th className="th">Next service</th><th className="th">Cost</th><th className="th">Status</th>
                  {canEdit && <th className="th text-right">Actions</th>}
                </tr></thead>
                <tbody>
                  {data.items.map((m) => (
                    <tr key={m.id} className={`border-b border-graphite-100 last:border-0 dark:border-graphite-800 ${m.overdue ? "bg-red-50 dark:bg-red-500/5" : ""}`}>
                      <td className="td">
                        <p className="font-bold">{m.vehicle.plateNumber}</p>
                        <p className="text-xs text-graphite-500">
                          {m.vehicle.type.replaceAll("_", " ")} · {m.vehicle.odometerKm.toLocaleString()} km
                        </p>
                        <StatusBadge status={m.vehicle.status} />
                      </td>
                      <td className="td max-w-[300px]">
                        <p className="font-semibold">{m.type} — {m.description}</p>
                        <p className="text-xs text-graphite-500">
                          {m.vendor ? `${m.vendor} · ` : ""}by {m.createdBy.name}
                          {m.odometerAtService != null ? ` · at ${m.odometerAtService.toLocaleString()} km` : ""}
                        </p>
                      </td>
                      <td className="td">
                        {fmtDate(m.scheduledDate)}
                        {m.overdue && <span className="badge ml-2 bg-red-600 text-white">Overdue</span>}
                        {!m.overdue && m.dueSoon && <span className="badge ml-2 bg-amber-100 text-amber-800">Due soon</span>}
                        {m.completedDate && <p className="text-xs text-emerald-600">Done {fmtDate(m.completedDate)}</p>}
                      </td>
                      <td className="td text-sm text-graphite-500">
                        {m.nextServiceDate ? fmtDate(m.nextServiceDate) : ""}
                        {m.nextServiceKm != null ? <span className="block">at {m.nextServiceKm.toLocaleString()} km</span> : ""}
                        {!m.nextServiceDate && m.nextServiceKm == null ? "—" : ""}
                      </td>
                      <td className="td font-semibold">{fmtMoney(m.cost)}</td>
                      <td className="td"><StatusBadge status={m.status} /></td>
                      {canEdit && (
                        <td className="td">
                          <div className="flex justify-end gap-1.5">
                            {m.status === "SCHEDULED" && (
                              <button className="btn-primary btn-sm" disabled={busy} onClick={() => void transition(m, "IN_PROGRESS")}>
                                <Play className="h-3.5 w-3.5" /> Start work
                              </button>
                            )}
                            {m.status === "IN_PROGRESS" && (
                              <button className="btn-primary btn-sm" disabled={busy} onClick={() => void transition(m, "COMPLETED")}>
                                <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                              </button>
                            )}
                            {(m.status === "SCHEDULED" || m.status === "IN_PROGRESS") && (
                              <button className="btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => void transition(m, "CANCELLED")}>
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
        </div>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Schedule maintenance" wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vehicle">
            <select className="input" value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
              <option value="">Select vehicle…</option>
              {(vehiclesQ.data?.items ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plateNumber} · {v.type.replaceAll("_", " ")} · {v.status.replaceAll("_", " ")} · {v.odometerKm.toLocaleString()} km
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <input className="input" placeholder="e.g. Engine oil + filters, brake pads" value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Scheduled date">
            <input className="input" type="date" value={form.scheduledDate}
              onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })} />
          </Field>
          <Field label="Status">
            <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="SCHEDULED">Scheduled</option>
              <option value="IN_PROGRESS">In progress (blocks vehicle now)</option>
              <option value="COMPLETED">Already completed</option>
            </select>
          </Field>
          <Field label="Cost (৳)">
            <input className="input" type="number" min="0" value={form.cost}
              onChange={(e) => setForm({ ...form, cost: Number(e.target.value) })} />
          </Field>
          <Field label="Vendor / workshop">
            <input className="input" placeholder="e.g. Agrabad Auto Care" value={form.vendor}
              onChange={(e) => setForm({ ...form, vendor: e.target.value })} />
          </Field>
          <Field label="Odometer at service (km)">
            <input className="input" type="number" min="0" value={form.odometerAtService}
              onChange={(e) => setForm({ ...form, odometerAtService: e.target.value })} />
          </Field>
          <Field label="Next service at (km)">
            <input className="input" type="number" min="0" value={form.nextServiceKm}
              onChange={(e) => setForm({ ...form, nextServiceKm: e.target.value })} />
          </Field>
          <Field label="Next service date">
            <input className="input" type="date" value={form.nextServiceDate}
              onChange={(e) => setForm({ ...form, nextServiceDate: e.target.value })} />
          </Field>
          <div className="flex items-end justify-end gap-2">
            <button className="btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={() => void create()}>
              <Wrench className="h-4 w-4" /> {busy ? "Saving…" : "Save maintenance"}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
