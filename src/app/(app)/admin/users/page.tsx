"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Search, ShieldCheck, UserX } from "lucide-react";
import type { PageDTO } from "@/lib/types";
import { patchJson, postJson } from "@/components/api";
import {
  EmptyState, ErrorState, Field, LoadingCards, Modal, PageHeader, Pagination, useFetch,
} from "@/components/ui";
import { fmtDate } from "@/lib/utils";

interface UserDTO {
  id: string; name: string; email: string; phone: string | null;
  role: string; isActive: boolean; createdAt: string;
  driverProfile: { id: string; status: string } | null;
  _count: { shipmentsAsCustomer: number };
}

const ROLES = ["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER", "CUSTOMER"];

export default function AdminUsersPage() {
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", role: "DISPATCHER" });

  const query = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (q.trim()) query.set("q", q.trim());
  if (role) query.set("role", role);
  const { data, error, loading, reload } = useFetch<PageDTO<UserDTO>>(`/api/users?${query}`);

  const update = async (user: UserDTO, patch: Record<string, unknown>, success: string) => {
    setBusy(true);
    try {
      await patchJson(`/api/users/${user.id}`, patch);
      toast.success(success);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!form.name || !form.email || form.password.length < 8)
      return toast.error("Name, email and a password of at least 8 characters are required.");
    setBusy(true);
    try {
      await postJson("/api/users", form);
      toast.success(`${form.role.replaceAll("_", " ")} account created for ${form.email}`);
      setCreating(false);
      setForm({ name: "", email: "", phone: "", password: "", role: "DISPATCHER" });
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create user", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumb="Admin"
        title="Users & Roles"
        subtitle="Staff accounts are created here. Self-registration always creates a Customer. Deactivated users cannot sign in."
        actions={
          <button className="btn-primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Create staff account
          </button>
        }
      />
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
          <input className="input pl-9" placeholder="Search name or email…" value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search users" />
        </div>
        <select className="input" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} aria-label="Filter role">
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{r.replaceAll("_", " ")}</option>)}
        </select>
      </div>

      {loading && !data && <LoadingCards count={3} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? <EmptyState title="No users match" /> : (
            <div className="table-wrap">
              <table className="w-full min-w-[900px]">
                <thead><tr className="border-b border-graphite-200 dark:border-graphite-800">
                  <th className="th">User</th><th className="th">Role</th><th className="th">Shipments</th>
                  <th className="th">Joined</th><th className="th">Account</th><th className="th text-right">Actions</th>
                </tr></thead>
                <tbody>
                  {data.items.map((u) => (
                    <tr key={u.id} className="border-b border-graphite-100 last:border-0 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50">
                      <td className="td">
                        <p className="font-bold">{u.name}</p>
                        <p className="text-xs text-graphite-500">{u.email}{u.phone ? ` · ${u.phone}` : ""}</p>
                      </td>
                      <td className="td">
                        <select
                          className="input w-44 py-1.5"
                          value={u.role}
                          disabled={busy}
                          aria-label={`Role for ${u.name}`}
                          onChange={(e) => void update(u, { role: e.target.value }, `${u.name} is now ${e.target.value.replaceAll("_", " ")}`)}
                        >
                          {ROLES.map((r) => <option key={r} value={r}>{r.replaceAll("_", " ")}</option>)}
                        </select>
                        {u.role === "DRIVER" && !u.driverProfile && (
                          <p className="mt-1 text-xs font-medium text-amber-600">
                            No driver profile yet — add license details in Fleet → Drivers.
                          </p>
                        )}
                      </td>
                      <td className="td">{u._count.shipmentsAsCustomer}</td>
                      <td className="td text-graphite-500">{fmtDate(u.createdAt)}</td>
                      <td className="td">
                        {u.isActive
                          ? <span className="badge bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">Active</span>
                          : <span className="badge bg-red-600 text-white">Deactivated</span>}
                      </td>
                      <td className="td">
                        <div className="flex justify-end">
                          {u.isActive ? (
                            <button className="btn-ghost btn-sm text-red-600" disabled={busy}
                              onClick={() => void update(u, { isActive: false }, `${u.name} deactivated — sessions revoked, login blocked`)}>
                              <UserX className="h-3.5 w-3.5" /> Deactivate
                            </button>
                          ) : (
                            <button className="btn-ghost btn-sm text-emerald-600" disabled={busy}
                              onClick={() => void update(u, { isActive: true }, `${u.name} reactivated`)}>
                              <ShieldCheck className="h-3.5 w-3.5" /> Reactivate
                            </button>
                          )}
                        </div>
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

      <Modal open={creating} onClose={() => setCreating(false)} title="Create staff account">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Email (login)">
            <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Phone">
            <input className="input" placeholder="01XXXXXXXXX" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Role">
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{r.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <Field label="Temporary password" className="sm:col-span-2">
            <input className="input" type="text" placeholder="At least 8 characters" value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          {form.role === "DRIVER" && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300 sm:col-span-2">
              Tip: creating drivers from Fleet → Drivers also captures the license in one step.
            </p>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button className="btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn-primary" disabled={busy} onClick={() => void create()}>
              {busy ? "Creating…" : "Create account"}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
