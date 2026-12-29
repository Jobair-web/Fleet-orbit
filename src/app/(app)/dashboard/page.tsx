"use client";

import Link from "next/link";
import {
  AlertTriangle, Bell, CheckCircle2, ClipboardList, Package, PackagePlus,
  Route, Truck, Users, Wrench,
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { ShipmentDTO } from "@/lib/types";
import { EmptyState, ErrorState, LoadingCards, PageHeader, StatusBadge, useFetch } from "@/components/ui";
import { MaintenanceBriefCard } from "@/components/AgentCards";
import { fmtDate, fmtDateTime } from "@/lib/utils";

interface DashboardData {
  role: string;
  kpis: {
    totalShipments: number; requested: number; confirmedUnassigned: number;
    inTransit: number; assigned: number; deliveredToday: number;
    deliveredTotal: number; failed: number; activeTrips: number; unreadNotifications: number;
  };
  statusCounts: Record<string, number>;
  vehicleCounts: Record<string, number>;
  driverCounts: Record<string, number>;
  alerts: {
    expiringVehicles: { id: string; plateNumber: string; insuranceExpiry: string; registrationExpiry: string }[];
    expiringLicenses: { id: string; name: string; licenseExpiry: string }[];
    maintenanceDue: { id: string; plateNumber: string; type: string; description: string; scheduledDate: string; status: string; overdue: boolean }[];
  };
  chart: { day: string; delivered: number }[];
  recentShipments: ShipmentDTO[];
}

const PIE_COLORS = ["#f95d16", "#2563eb", "#16a34a", "#9333ea", "#eab308", "#dc2626", "#0891b2", "#64748b"];

function Kpi({ label, value, icon: Icon, href, tone }: {
  label: string; value: number; icon: typeof Package; href?: string; tone?: string;
}) {
  const body = (
    <div className="card flex items-center gap-4 p-5 transition hover:-translate-y-0.5">
      <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${tone ?? "bg-signal-100 text-signal-600 dark:bg-signal-500/15"}`}>
        <Icon className="h-6 w-6" />
      </span>
      <span>
        <span className="block text-2xl font-extrabold leading-none">{value}</span>
        <span className="mt-1 block text-xs font-semibold uppercase tracking-wide text-graphite-500">{label}</span>
      </span>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default function DashboardPage() {
  const { data, error, loading, reload } = useFetch<DashboardData>("/api/dashboard", 30000);
  if (loading && !data) return (<><PageHeader title="Dashboard" /><LoadingCards /></>);
  if (error && !data) return (<><PageHeader title="Dashboard" /><ErrorState message={error} onRetry={reload} /></>);
  if (!data) return null;

  const { kpis, role } = data;
  const isStaff = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(role);
  const pie = Object.entries(data.statusCounts)
    .filter(([, n]) => n > 0)
    .map(([status, count]) => ({ name: status.replaceAll("_", " "), value: count }));
  const alertCount =
    data.alerts.expiringVehicles.length + data.alerts.expiringLicenses.length + data.alerts.maintenanceDue.length;

  const subtitle =
    role === "CUSTOMER"
      ? "Your delivery requests, live shipments and delivery history."
      : role === "DRIVER"
        ? "Your assigned work for today. Open My Trips to start driving."
        : role === "DISPATCHER"
          ? "Today's board at a glance — requests to confirm and shipments to assign."
          : role === "FLEET_MANAGER"
            ? "Fleet health, expiring documents and maintenance due."
            : "Whole-operation KPIs, alerts and recent activity.";

  return (
    <>
      <PageHeader
        title={`${role.replaceAll("_", " ")} Dashboard`}
        subtitle={subtitle}
        actions={
          <>
            {(role === "CUSTOMER" || role === "DISPATCHER" || role === "ADMIN") && (
              <Link href="/shipments/new" className="btn-primary">
                <PackagePlus className="h-4 w-4" /> {role === "CUSTOMER" ? "New delivery request" : "Create shipment"}
              </Link>
            )}
            {(role === "DISPATCHER" || role === "ADMIN") && (
              <Link href="/dispatch" className="btn-dark"><ClipboardList className="h-4 w-4" /> Dispatch board</Link>
            )}
            {role === "DRIVER" && (
              <Link href="/driver" className="btn-primary"><Truck className="h-4 w-4" /> My trips</Link>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {role === "CUSTOMER" ? (
          <>
            <Kpi label="My shipments" value={kpis.totalShipments} icon={Package} href="/shipments" />
            <Kpi label="Waiting confirmation" value={kpis.requested} icon={ClipboardList} href="/shipments?status=REQUESTED" tone="bg-amber-100 text-amber-700 dark:bg-amber-500/15" />
            <Kpi label="On the way" value={kpis.assigned + kpis.inTransit} icon={Truck} href="/shipments" tone="bg-blue-100 text-blue-700 dark:bg-blue-500/15" />
            <Kpi label="Delivered" value={kpis.deliveredTotal} icon={CheckCircle2} href="/shipments?status=DELIVERED" tone="bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15" />
          </>
        ) : role === "DRIVER" ? (
          <>
            <Kpi label="Active trips" value={kpis.activeTrips} icon={Route} href="/driver" />
            <Kpi label="Shipments to deliver" value={kpis.assigned + kpis.inTransit} icon={Package} href="/driver" tone="bg-blue-100 text-blue-700 dark:bg-blue-500/15" />
            <Kpi label="Delivered today" value={kpis.deliveredToday} icon={CheckCircle2} tone="bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15" />
            <Kpi label="Unread notifications" value={kpis.unreadNotifications} icon={Bell} href="/notifications" tone="bg-violet-100 text-violet-700 dark:bg-violet-500/15" />
          </>
        ) : (
          <>
            <Kpi label="Requests to confirm" value={kpis.requested} icon={ClipboardList} href="/dispatch" tone="bg-amber-100 text-amber-700 dark:bg-amber-500/15" />
            <Kpi label="Confirmed, unassigned" value={kpis.confirmedUnassigned} icon={Package} href="/dispatch" />
            <Kpi label="In transit now" value={kpis.inTransit} icon={Truck} href="/live-map" tone="bg-blue-100 text-blue-700 dark:bg-blue-500/15" />
            <Kpi label="Delivered today" value={kpis.deliveredToday} icon={CheckCircle2} href="/reports" tone="bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15" />
          </>
        )}
      </div>

      {isStaff && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Active trips" value={kpis.activeTrips} icon={Route} href="/trips" />
          <Kpi label="Vehicles available" value={data.vehicleCounts.AVAILABLE ?? 0} icon={Truck} href="/fleet/vehicles" tone="bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15" />
          <Kpi label="Drivers available" value={data.driverCounts.AVAILABLE ?? 0} icon={Users} href="/fleet/drivers" tone="bg-sky-100 text-sky-700 dark:bg-sky-500/15" />
          <Kpi label="Failed deliveries" value={kpis.failed} icon={AlertTriangle} href="/shipments?status=FAILED_DELIVERY" tone="bg-red-100 text-red-700 dark:bg-red-500/15" />
        </div>
      )}

      {(role === "FLEET_MANAGER" || role === "ADMIN") && (
        <div className="mt-6">
          <MaintenanceBriefCard />
        </div>
      )}

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <section className="card p-5 xl:col-span-2">
          <h2 className="mb-4 font-extrabold">Deliveries — last 7 days</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.chart}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="day" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="delivered" fill="#f95d16" radius={[6, 6, 0, 0]} name="Delivered" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="mb-2 font-extrabold">Shipments by status</h2>
          {pie.length === 0 ? (
            <EmptyState title="No shipments yet" hint="Create the first shipment to see the breakdown." />
          ) : (
            <>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pie} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2}>
                      {pie.map((entry, i) => (
                        <Cell key={entry.name} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-1 text-sm">
                {pie.map((entry, i) => (
                  <li key={entry.name} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="flex-1">{entry.name}</span>
                    <strong>{entry.value}</strong>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <section className="card xl:col-span-2">
          <div className="flex items-center justify-between p-5 pb-2">
            <h2 className="font-extrabold">Recent shipments</h2>
            {role !== "DRIVER" && (
              <Link href="/shipments" className="text-sm font-semibold text-signal-600 hover:underline">View all</Link>
            )}
          </div>
          {data.recentShipments.length === 0 ? (
            <EmptyState title="Nothing here yet" hint="Shipments will appear as soon as they are created." />
          ) : (
            <div className="table-wrap">
              <table className="w-full min-w-[560px]">
                <thead><tr className="border-y border-graphite-200 dark:border-graphite-800">
                  <th className="th">Tracking</th><th className="th">Route</th><th className="th">Weight</th><th className="th">Status</th><th className="th">Created</th>
                </tr></thead>
                <tbody>
                  {data.recentShipments.map((s) => (
                    <tr key={s.id} className="border-b border-graphite-100 last:border-0 hover:bg-graphite-50 dark:border-graphite-800 dark:hover:bg-graphite-800/50">
                      <td className="td">
                        <Link href={`/shipments/${s.id}`} className="font-mono font-bold text-signal-600 hover:underline">{s.trackingCode}</Link>
                        <p className="text-xs text-graphite-500">{s.description}</p>
                      </td>
                      <td className="td text-graphite-600 dark:text-graphite-300">{s.pickupAddress} → {s.dropoffAddress}</td>
                      <td className="td">{s.weightKg.toLocaleString()} kg</td>
                      <td className="td"><StatusBadge status={s.status} /></td>
                      <td className="td text-graphite-500">{fmtDateTime(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 flex items-center gap-2 font-extrabold">
            <AlertTriangle className="h-5 w-5 text-amber-500" /> Alerts
            {alertCount > 0 && <span className="badge bg-amber-100 text-amber-800">{alertCount}</span>}
          </h2>
          {!isStaff ? (
            <p className="text-sm text-graphite-500">
              {kpis.unreadNotifications > 0
                ? `You have ${kpis.unreadNotifications} unread notification${kpis.unreadNotifications === 1 ? "" : "s"}.`
                : "All quiet. Status changes on your shipments will notify you here and in the bell."}
            </p>
          ) : alertCount === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-600">
              <CheckCircle2 className="h-4 w-4" /> No expiring documents or maintenance due in the next 30 days.
            </p>
          ) : (
            <ul className="space-y-3 text-sm">
              {data.alerts.expiringVehicles.map((v) => (
                <li key={v.id} className="rounded-xl bg-amber-50 p-3 dark:bg-amber-500/10">
                  <Link href="/fleet/vehicles" className="font-bold hover:underline">{v.plateNumber}</Link>
                  <p className="text-graphite-600 dark:text-graphite-300">
                    Insurance {fmtDate(v.insuranceExpiry)} · Registration {fmtDate(v.registrationExpiry)}
                  </p>
                </li>
              ))}
              {data.alerts.expiringLicenses.map((d) => (
                <li key={d.id} className="rounded-xl bg-amber-50 p-3 dark:bg-amber-500/10">
                  <Link href="/fleet/drivers" className="font-bold hover:underline">{d.name}</Link>
                  <p className="text-graphite-600 dark:text-graphite-300">License expires {fmtDate(d.licenseExpiry)}</p>
                </li>
              ))}
              {data.alerts.maintenanceDue.map((m) => (
                <li key={m.id} className={`rounded-xl p-3 ${m.overdue ? "bg-red-50 dark:bg-red-500/10" : "bg-graphite-100 dark:bg-graphite-800"}`}>
                  <Link href="/maintenance" className="flex items-center gap-1.5 font-bold hover:underline">
                    <Wrench className="h-4 w-4" /> {m.plateNumber} — {m.type}
                  </Link>
                  <p className="text-graphite-600 dark:text-graphite-300">
                    {m.description} · {fmtDate(m.scheduledDate)}{m.overdue ? " · OVERDUE" : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
