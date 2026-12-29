"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Archive, Pencil, Plus, Search } from "lucide-react";
import { vehicleSchema, type VehicleInput } from "@/lib/validation";
import type { z } from "zod";
import type { MeUser, PageDTO, VehicleDTO } from "@/lib/types";
import { api, patchJson, postJson } from "@/components/api";
import {
  CapacityBar, ConfirmDialog, EmptyState, ErrorState, ExpiryBadge, Field, LoadingCards,
  Modal, PageHeader, Pagination, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtDate, fmtKg } from "@/lib/utils";

const TYPES = ["VAN", "TRUCK", "PICKUP", "BIKE", "COVERED_VAN"];
const STATUSES = ["AVAILABLE", "ON_TRIP", "IN_MAINTENANCE", "OUT_OF_SERVICE"];
const dateInput = (iso?: string) => (iso ? iso.slice(0, 10) : "");

export default function VehiclesPage() {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<VehicleDTO | "new" | null>(null);
  const [archiving, setArchiving] = useState<VehicleDTO | null>(null);
  const [busy, setBusy] = useState(false);

  const meQ = useFetch<{ user: MeUser }>("/api/me");
  const canEdit = meQ.data?.user.role === "ADMIN" || meQ.data?.user.role === "FLEET_MANAGER";

  const query = new URLSearchParams({ page: String(page), pageSize: "15" });
  if (q.trim()) query.set("q", q.trim());
  if (type) query.set("type", type);
  if (status) query.set("status", status);
  const { data, error, loading, reload } = useFetch<PageDTO<VehicleDTO>>(`/api/vehicles?${query}`);

  const form = useForm<z.input<typeof vehicleSchema>, unknown, VehicleInput>({
    resolver: zodResolver(vehicleSchema),
    defaultValues: {
      plateNumber: "", type: "VAN", make: "", model: "", year: new Date().getFullYear(),
      maxLoadKg: 1000, fuelType: "DIESEL", odometerKm: 0, status: "AVAILABLE",
      insuranceExpiry: new Date(Date.now() + 365 * 86400000),
      registrationExpiry: new Date(Date.now() + 365 * 86400000),
    },
  });

  const openForm = (vehicle: VehicleDTO | "new") => {
    setEditing(vehicle);
    if (vehicle !== "new") {
      form.reset({
        plateNumber: vehicle.plateNumber,
        type: vehicle.type as VehicleInput["type"],
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        maxLoadKg: vehicle.maxLoadKg,
        maxVolumeM3: vehicle.maxVolumeM3 ?? undefined,
        fuelType: vehicle.fuelType as VehicleInput["fuelType"],
        odometerKm: vehicle.odometerKm,
        status: vehicle.status as VehicleInput["status"],
        insuranceExpiry: new Date(vehicle.insuranceExpiry),
        registrationExpiry: new Date(vehicle.registrationExpiry),
      });
    } else {
      form.reset();
    }
  };

  const onSubmit = async (values: VehicleInput) => {
    const payload = {
      ...values,
      maxVolumeM3: values.maxVolumeM3 ? Number(values.maxVolumeM3) : undefined,
      insuranceExpiry: new Date(values.insuranceExpiry).toISOString(),
      registrationExpiry: new Date(values.registrationExpiry).toISOString(),
    };
    try {
      if (editing === "new") {
        await postJson("/api/vehicles", payload);
        toast.success(`Vehicle ${values.plateNumber} added`);
      } else if (editing) {
        await patchJson(`/api/vehicles/${editing.id}`, payload);
        toast.success(`Vehicle ${values.plateNumber} updated`);
      }
      setEditing(null);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save vehicle", { duration: 7000 });
    }
  };

  const errors = form.formState.errors;

  return (
    <>
      <PageHeader
        breadcrumb="Fleet"
        title="Vehicles"
        subtitle="Capacity, status and document expiry for every vehicle. Expired or in-maintenance vehicles are blocked from assignment."
        actions={canEdit && (
          <button className="btn-primary" onClick={() => openForm("new")}>
            <Plus className="h-4 w-4" /> Add vehicle
          </button>
        )}
      />

      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_180px_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
          <input className="input pl-9" placeholder="Search plate, make, model…" value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search vehicles" />
        </div>
        <select className="input" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} aria-label="Vehicle type">
          <option value="">All types</option>
          {TYPES.map((t) => <option key={t} value={t}>{t.replaceAll("_", " ")}</option>)}
        </select>
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Vehicle status">
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
        </select>
      </div>

      {loading && !data && <LoadingCards count={3} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? (
            <EmptyState title="No vehicles match" hint="Add a vehicle or clear the filters." />
          ) : (
            <div className="table-wrap">
              <table className="w-full min-w-[980px]">
                <thead><tr className="border-b border-graphite-200 dark:border-graphite-800">
                  <th className="th">Vehicle</th><th className="th">Capacity / current load</th>
                  <th className="th">Odometer</th><th className="th">Documents</th><th className="th">Status</th>
                  {canEdit && <th className="th text-right">Actions</th>}
                </tr></thead>
                <tbody>
                  {data.items.map((v) => (
                    <tr key={v.id} className="border-b border-graphite-100 last:border-0 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50">
                      <td className="td">
                        <p className="font-bold">{v.plateNumber}</p>
                        <p className="text-xs text-graphite-500">
                          {v.type.replaceAll("_", " ")} · {v.make} {v.model} ({v.year}) · {v.fuelType}
                        </p>
                        {v.activeTripCode && <p className="text-xs font-semibold text-blue-600">On trip {v.activeTripCode}</p>}
                        {v.blockReason && <p className="max-w-[300px] text-xs font-medium text-red-600">{v.blockReason}</p>}
                      </td>
                      <td className="td min-w-[240px]">
                        <CapacityBar maxKg={v.maxLoadKg} usedKg={v.currentLoadKg ?? 0} />
                        <p className="mt-0.5 text-xs text-graphite-400">
                          Max {fmtKg(v.maxLoadKg)}{v.maxVolumeM3 ? ` · ${v.maxVolumeM3} m³` : ""}
                        </p>
                      </td>
                      <td className="td">{v.odometerKm.toLocaleString()} km</td>
                      <td className="td">
                        <div className="flex flex-col items-start gap-1">
                          <ExpiryBadge date={v.insuranceExpiry} label="Insurance" />
                          <span className="text-xs text-graphite-400">{fmtDate(v.insuranceExpiry)}</span>
                          <ExpiryBadge date={v.registrationExpiry} label="Registration" />
                          <span className="text-xs text-graphite-400">{fmtDate(v.registrationExpiry)}</span>
                        </div>
                      </td>
                      <td className="td"><StatusBadge status={v.status} /></td>
                      {canEdit && (
                        <td className="td">
                          <div className="flex justify-end gap-1.5">
                            <button className="btn-ghost btn-sm" onClick={() => openForm(v)}>
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                            <button className="btn-ghost btn-sm text-red-600" onClick={() => setArchiving(v)}>
                              <Archive className="h-3.5 w-3.5" /> Archive
                            </button>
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

      <Modal open={editing !== null} onClose={() => setEditing(null)}
        title={editing === "new" ? "Add vehicle" : `Edit ${editing?.plateNumber ?? ""}`} wide>
        <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2">
          <Field label="Plate number" error={errors.plateNumber?.message}>
            <input className="input" placeholder="DHAKA-METRO-TA-4521" {...form.register("plateNumber")} />
          </Field>
          <Field label="Type" error={errors.type?.message}>
            <select className="input" {...form.register("type")}>
              {TYPES.map((t) => <option key={t} value={t}>{t.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <Field label="Make" error={errors.make?.message}>
            <input className="input" placeholder="Toyota" {...form.register("make")} />
          </Field>
          <Field label="Model" error={errors.model?.message}>
            <input className="input" placeholder="Hiace" {...form.register("model")} />
          </Field>
          <Field label="Year" error={errors.year?.message}>
            <input className="input" type="number" {...form.register("year", { valueAsNumber: true })} />
          </Field>
          <Field label="Fuel" error={errors.fuelType?.message}>
            <select className="input" {...form.register("fuelType")}>
              {["DIESEL", "PETROL", "CNG", "ELECTRIC", "HYBRID"].map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </Field>
          <Field label="Max load (kg) — capacity rule" error={errors.maxLoadKg?.message}>
            <input className="input" type="number" step="any" {...form.register("maxLoadKg", { valueAsNumber: true })} />
          </Field>
          <Field label="Max volume (m³, optional)" error={errors.maxVolumeM3?.message}>
            <input className="input" type="number" step="any" {...form.register("maxVolumeM3", { valueAsNumber: true })} />
          </Field>
          <Field label="Odometer (km)" error={errors.odometerKm?.message}>
            <input className="input" type="number" step="any" {...form.register("odometerKm", { valueAsNumber: true })} />
          </Field>
          <Field label="Status" error={errors.status?.message}>
            <select className="input" {...form.register("status")}>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <Field label="Insurance expiry" error={errors.insuranceExpiry?.message}>
            <input className="input" type="date"
              defaultValue={dateInput(editing && editing !== "new" ? editing.insuranceExpiry : new Date(Date.now() + 365 * 86400000).toISOString())}
              onChange={(e) => form.setValue("insuranceExpiry", new Date(e.target.value))} />
          </Field>
          <Field label="Registration expiry" error={errors.registrationExpiry?.message}>
            <input className="input" type="date"
              defaultValue={dateInput(editing && editing !== "new" ? editing.registrationExpiry : new Date(Date.now() + 365 * 86400000).toISOString())}
              onChange={(e) => form.setValue("registrationExpiry", new Date(e.target.value))} />
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn-primary" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Saving…" : editing === "new" ? "Add vehicle" : "Save changes"}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={archiving !== null}
        title={`Archive ${archiving?.plateNumber ?? ""}?`}
        body="The vehicle disappears from assignment lists but its trip and maintenance history is kept. Vehicles on an active trip cannot be archived."
        confirmLabel="Archive vehicle"
        danger
        busy={busy}
        onClose={() => setArchiving(null)}
        onConfirm={async () => {
          if (!archiving) return;
          setBusy(true);
          try {
            await api(`/api/vehicles/${archiving.id}`, { method: "DELETE" });
            toast.success(`${archiving.plateNumber} archived`);
            setArchiving(null);
            reload();
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Archive failed", { duration: 7000 });
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}
