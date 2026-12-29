"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Archive, Pencil, Plus, Search, Star } from "lucide-react";
import { driverCreateSchema } from "@/lib/validation";
import type { DriverDTO, MeUser, PageDTO } from "@/lib/types";
import { patchJson, postJson } from "@/components/api";
import {
  ConfirmDialog, EmptyState, ErrorState, ExpiryBadge, Field, LoadingCards,
  Modal, PageHeader, Pagination, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import type { z } from "zod";

type DriverCreate = z.infer<typeof driverCreateSchema>;
const STATUSES = ["AVAILABLE", "ON_TRIP", "OFF_DUTY", "SUSPENDED"];

export default function DriversPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<DriverDTO | null>(null);
  const [archiving, setArchiving] = useState<DriverDTO | null>(null);
  const [busy, setBusy] = useState(false);

  const meQ = useFetch<{ user: MeUser }>("/api/me");
  const canEdit = meQ.data?.user.role === "ADMIN" || meQ.data?.user.role === "FLEET_MANAGER";

  const query = new URLSearchParams({ page: String(page), pageSize: "15" });
  if (q.trim()) query.set("q", q.trim());
  if (status) query.set("status", status);
  const { data, error, loading, reload } = useFetch<PageDTO<DriverDTO>>(`/api/drivers?${query}`);

  const form = useForm<z.input<typeof driverCreateSchema>, unknown, DriverCreate>({
    resolver: zodResolver(driverCreateSchema),
    defaultValues: {
      name: "", email: "", phone: "", password: "", licenseNumber: "",
      licenseType: "Light", licenseExpiry: new Date(Date.now() + 2 * 365 * 86400000), status: "AVAILABLE",
    },
  });

  const [editForm, setEditForm] = useState({
    name: "", phone: "", licenseNumber: "", licenseType: "Light",
    licenseExpiry: "", status: "AVAILABLE", rating: 5,
  });

  const onCreate = async (values: DriverCreate) => {
    try {
      await postJson("/api/drivers", {
        ...values,
        licenseExpiry: new Date(values.licenseExpiry).toISOString(),
      });
      toast.success(`Driver ${values.name} created — they can sign in with ${values.email}`);
      setCreating(false);
      form.reset();
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create driver", { duration: 7000 });
    }
  };

  const onEdit = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await patchJson(`/api/drivers/${editing.id}`, {
        name: editForm.name,
        phone: editForm.phone || null,
        licenseNumber: editForm.licenseNumber,
        licenseType: editForm.licenseType,
        licenseExpiry: new Date(editForm.licenseExpiry).toISOString(),
        status: editForm.status,
        rating: Number(editForm.rating),
      });
      toast.success(`Driver ${editForm.name} updated`);
      setEditing(null);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update driver", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  const errors = form.formState.errors;

  return (
    <>
      <PageHeader
        breadcrumb="Fleet"
        title="Drivers"
        subtitle="Driver accounts, license expiry and availability. Suspended, off-duty or expired-license drivers are blocked from assignment."
        actions={canEdit && (
          <button className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Add driver
          </button>
        )}
      />

      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
          <input className="input pl-9" placeholder="Search name, email, license…" value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search drivers" />
        </div>
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Driver status">
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
        </select>
      </div>

      {loading && !data && <LoadingCards count={3} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? (
            <EmptyState title="No drivers match" hint="Add a driver account or clear the filters." />
          ) : (
            <div className="table-wrap">
              <table className="w-full min-w-[940px]">
                <thead><tr className="border-b border-graphite-200 dark:border-graphite-800">
                  <th className="th">Driver</th><th className="th">License</th><th className="th">Rating</th>
                  <th className="th">Trips</th><th className="th">Availability</th>
                  {canEdit && <th className="th text-right">Actions</th>}
                </tr></thead>
                <tbody>
                  {data.items.map((d) => (
                    <tr key={d.id} className="border-b border-graphite-100 last:border-0 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50">
                      <td className="td">
                        <p className="font-bold">{d.user.name}</p>
                        <p className="text-xs text-graphite-500">{d.user.email}{d.user.phone ? ` · ${d.user.phone}` : ""}</p>
                        {!d.user.isActive && <span className="badge bg-red-600 text-white">Account deactivated</span>}
                        {d.blockReason && <p className="max-w-[320px] text-xs font-medium text-red-600">{d.blockReason}</p>}
                      </td>
                      <td className="td">
                        <p className="font-mono text-sm">{d.licenseNumber}</p>
                        <p className="text-xs text-graphite-500">{d.licenseType} · expires {fmtDate(d.licenseExpiry)}</p>
                        <ExpiryBadge date={d.licenseExpiry} label="License" />
                      </td>
                      <td className="td">
                        <span className="inline-flex items-center gap-1 font-bold">
                          <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> {d.rating.toFixed(1)}
                        </span>
                      </td>
                      <td className="td">
                        {d.totalTrips ?? 0} total
                        {d.activeTrip && (
                          <p className="text-xs font-semibold text-blue-600">
                            Active: <Link href={`/trips/${d.activeTrip.id}`} className="hover:underline">{d.activeTrip.tripCode}</Link>
                          </p>
                        )}
                      </td>
                      <td className="td"><StatusBadge status={d.status} /></td>
                      {canEdit && (
                        <td className="td">
                          <div className="flex justify-end gap-1.5">
                            <button
                              className="btn-ghost btn-sm"
                              onClick={() => {
                                setEditing(d);
                                setEditForm({
                                  name: d.user.name,
                                  phone: d.user.phone ?? "",
                                  licenseNumber: d.licenseNumber,
                                  licenseType: d.licenseType,
                                  licenseExpiry: d.licenseExpiry.slice(0, 10),
                                  status: d.status,
                                  rating: d.rating,
                                });
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                            <button className="btn-ghost btn-sm text-red-600" onClick={() => setArchiving(d)}>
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

      <Modal open={creating} onClose={() => setCreating(false)} title="Add driver (creates login account)" wide>
        <form onSubmit={form.handleSubmit(onCreate)} className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" error={errors.name?.message}>
            <input className="input" {...form.register("name")} />
          </Field>
          <Field label="Email (login)" error={errors.email?.message}>
            <input className="input" type="email" {...form.register("email")} />
          </Field>
          <Field label="Phone" error={errors.phone?.message}>
            <input className="input" placeholder="01XXXXXXXXX" {...form.register("phone")} />
          </Field>
          <Field label="Temporary password" error={errors.password?.message}>
            <input className="input" type="text" placeholder="Driver@123" {...form.register("password")} />
          </Field>
          <Field label="License number" error={errors.licenseNumber?.message}>
            <input className="input" placeholder="CTG-DL-102938" {...form.register("licenseNumber")} />
          </Field>
          <Field label="License type" error={errors.licenseType?.message}>
            <select className="input" {...form.register("licenseType")}>
              {["Light", "Medium", "Heavy", "Motorcycle"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="License expiry" error={errors.licenseExpiry?.message}>
            <input className="input" type="date"
              defaultValue={new Date(Date.now() + 2 * 365 * 86400000).toISOString().slice(0, 10)}
              onChange={(e) => form.setValue("licenseExpiry", new Date(e.target.value))} />
          </Field>
          <Field label="Status" error={errors.status?.message}>
            <select className="input" {...form.register("status")}>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" className="btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn-primary" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Creating…" : "Create driver"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={`Edit ${editing?.user.name ?? "driver"}`} wide>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <input className="input" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
          </Field>
          <Field label="Phone">
            <input className="input" value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} />
          </Field>
          <Field label="License number">
            <input className="input" value={editForm.licenseNumber} onChange={(e) => setEditForm({ ...editForm, licenseNumber: e.target.value })} />
          </Field>
          <Field label="License type">
            <select className="input" value={editForm.licenseType} onChange={(e) => setEditForm({ ...editForm, licenseType: e.target.value })}>
              {["Light", "Medium", "Heavy", "Motorcycle"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="License expiry">
            <input className="input" type="date" value={editForm.licenseExpiry}
              onChange={(e) => setEditForm({ ...editForm, licenseExpiry: e.target.value })} />
          </Field>
          <Field label="Status">
            <select className="input" value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <Field label="Rating (0–5)">
            <input className="input" type="number" step="0.1" min="0" max="5" value={editForm.rating}
              onChange={(e) => setEditForm({ ...editForm, rating: Number(e.target.value) })} />
          </Field>
          <div className="flex items-end justify-end gap-2">
            <button className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={() => void onEdit()}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
        {editing?.trips && editing.trips.length > 0 && (
          <p className="mt-4 text-xs text-graphite-500">Trip history is on the Trips page, filtered by driver.</p>
        )}
      </Modal>

      <ConfirmDialog
        open={archiving !== null}
        title={`Archive ${archiving?.user.name ?? ""}?`}
        body="The driver disappears from assignment lists; trip history is kept. Drivers on an active trip cannot be archived."
        confirmLabel="Archive driver"
        danger
        busy={busy}
        onClose={() => setArchiving(null)}
        onConfirm={async () => {
          if (!archiving) return;
          setBusy(true);
          try {
            await patchJson(`/api/drivers/${archiving.id}`, { isArchived: true });
            toast.success(`${archiving.user.name} archived`);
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
