"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { EmptyState, ErrorState, Field, LoadingCards, PageHeader, useFetch } from "@/components/ui";
import { fmtMoney } from "@/lib/utils";

interface ReportsData {
  range: { from: string; to: string };
  summary: {
    totalShipments: number; delivered: number; onTimeRate: number | null;
    avgDeliveryHours: number; failed: number; cancelled: number;
    fleetUtilization: number; avgCapacityUtilization: number;
    maintenanceCost: number; tripsInRange: number;
  };
  deliveriesPerDay: { date: string; delivered: number }[];
  byStatus: { status: string; count: number }[];
  byPriority: { priority: string; count: number }[];
  failedReasons: { reason: string; count: number }[];
  topCustomers: { name: string; shipments: number }[];
  driverPerformance: { driver: string; trips: number; delivered: number; onTimePct: number | null; rating: number }[];
  maintenanceByVehicle: { plateNumber: string; records: number; cost: number }[];
  maintenanceByMonth: { month: string; cost: number }[];
}

const COLORS = ["#f95d16", "#2563eb", "#16a34a", "#9333ea", "#eab308", "#dc2626", "#0891b2", "#64748b", "#db2777", "#65a30d"];
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

function ChartCard({ title, children, empty }: { title: string; children: React.ReactNode; empty?: boolean }) {
  return (
    <section className="card p-5">
      <h2 className="mb-4 font-extrabold">{title}</h2>
      {empty ? <EmptyState title="No data in this range" /> : <div className="h-64">{children}</div>}
    </section>
  );
}

export default function ReportsPage() {
  const [from, setFrom] = useState(isoDate(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = useState(isoDate(new Date()));
  const { data, error, loading, reload } = useFetch<ReportsData>(
    `/api/reports?from=${from}T00:00:00&to=${to}T23:59:59`,
  );

  const exportCsv = async () => {
    if (!data) return;
    const Papa = (await import("papaparse")).default;
    const rows: Record<string, string | number>[] = [
      { section: "Summary", metric: "Total shipments", value: data.summary.totalShipments },
      { section: "Summary", metric: "Delivered", value: data.summary.delivered },
      { section: "Summary", metric: "On-time rate %", value: data.summary.onTimeRate ?? "" },
      { section: "Summary", metric: "Avg delivery hours", value: data.summary.avgDeliveryHours },
      { section: "Summary", metric: "Fleet utilization %", value: data.summary.fleetUtilization },
      { section: "Summary", metric: "Avg capacity utilization %", value: data.summary.avgCapacityUtilization },
      { section: "Summary", metric: "Maintenance cost BDT", value: data.summary.maintenanceCost },
      ...data.deliveriesPerDay.map((d) => ({ section: "Deliveries per day", metric: d.date, value: d.delivered })),
      ...data.byStatus.map((d) => ({ section: "By status", metric: d.status, value: d.count })),
      ...data.byPriority.map((d) => ({ section: "By priority", metric: d.priority, value: d.count })),
      ...data.failedReasons.map((d) => ({ section: "Failed reasons", metric: d.reason, value: d.count })),
      ...data.topCustomers.map((d) => ({ section: "Top customers", metric: d.name, value: d.shipments })),
      ...data.driverPerformance.map((d) => ({
        section: "Driver performance",
        metric: `${d.driver} (trips ${d.trips}, on-time ${d.onTimePct ?? "-"}%, rating ${d.rating})`,
        value: d.delivered,
      })),
      ...data.maintenanceByVehicle.map((d) => ({ section: "Maintenance cost by vehicle", metric: d.plateNumber, value: d.cost })),
      ...data.maintenanceByMonth.map((d) => ({ section: "Maintenance cost by month", metric: d.month, value: d.cost })),
    ];
    const csv = Papa.unparse(rows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `fleet-orbit-report-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV report downloaded");
  };

  const exportPdf = async () => {
    if (!data) return;
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    let y = 16;
    const line = (text: string, size = 11, bold = false, gap = 7) => {
      if (y > 280) { doc.addPage(); y = 16; }
      doc.setFont("helvetica", bold ? "bold" : "normal");
      doc.setFontSize(size);
      doc.text(text.slice(0, 110), 14, y);
      y += gap;
    };
    line("Fleet Orbit — Operations Report", 17, true, 9);
    line(`Range: ${from} to ${to}`, 11, false, 10);
    const s = data.summary;
    line("Summary", 13, true);
    line(`Total shipments: ${s.totalShipments}   Delivered: ${s.delivered}   Trips: ${s.tripsInRange}`);
    line(`On-time rate: ${s.onTimeRate ?? "-"}%   Avg delivery time: ${s.avgDeliveryHours} hours`);
    line(`Failed: ${s.failed}   Cancelled: ${s.cancelled}`);
    line(`Fleet utilization: ${s.fleetUtilization}%   Avg capacity utilization: ${s.avgCapacityUtilization}%`);
    line(`Maintenance cost: BDT ${s.maintenanceCost.toLocaleString()}`, 11, false, 11);
    line("Deliveries per day", 13, true);
    data.deliveriesPerDay.forEach((d) => line(`${d.date}: ${d.delivered}`));
    y += 4;
    line("Shipments by status", 13, true);
    data.byStatus.forEach((d) => line(`${d.status}: ${d.count}`));
    y += 4;
    line("Driver performance (delivered)", 13, true);
    data.driverPerformance.forEach((d) =>
      line(`${d.driver}: ${d.delivered} delivered, ${d.trips} trips, on-time ${d.onTimePct ?? "-"}%, rating ${d.rating}`),
    );
    y += 4;
    line("Maintenance cost by vehicle", 13, true);
    data.maintenanceByVehicle.forEach((d) => line(`${d.plateNumber}: BDT ${d.cost.toLocaleString()} (${d.records} records)`));
    y += 4;
    line("Top customers", 13, true);
    data.topCustomers.forEach((d) => line(`${d.name}: ${d.shipments} shipments`));
    doc.save(`fleet-orbit-report-${from}-to-${to}.pdf`);
    toast.success("PDF report downloaded");
  };

  if (loading && !data) return (<><PageHeader title="Reports" /><LoadingCards /></>);
  if (error && !data) return (<><PageHeader title="Reports" /><ErrorState message={error} onRetry={reload} /></>);
  if (!data) return null;
  const s = data.summary;

  const kpis: [string, string][] = [
    ["Shipments in range", String(s.totalShipments)],
    ["Delivered", String(s.delivered)],
    ["On-time rate", s.onTimeRate != null ? `${s.onTimeRate}%` : "—"],
    ["Avg delivery time", `${s.avgDeliveryHours} h`],
    ["Fleet utilization", `${s.fleetUtilization}%`],
    ["Avg capacity used", `${s.avgCapacityUtilization}%`],
    ["Failed / cancelled", `${s.failed} / ${s.cancelled}`],
    ["Maintenance cost", fmtMoney(s.maintenanceCost)],
  ];

  return (
    <>
      <PageHeader
        breadcrumb="Analytics"
        title="Reports"
        subtitle="Deliveries, on-time performance, utilization, driver performance and maintenance cost for the selected range."
        actions={
          <>
            <button className="btn-ghost" onClick={() => void exportCsv()}>
              <FileSpreadsheet className="h-4 w-4" /> Export CSV
            </button>
            <button className="btn-primary" onClick={() => void exportPdf()}>
              <Download className="h-4 w-4" /> Export PDF
            </button>
          </>
        }
      />

      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-[200px_200px_1fr]">
        <Field label="From">
          <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <div className="flex items-end gap-2">
          {[7, 30, 90].map((days) => (
            <button key={days} className="btn-ghost btn-sm"
              onClick={() => { setFrom(isoDate(new Date(Date.now() - days * 86400000))); setTo(isoDate(new Date())); }}>
              Last {days} days
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([label, value]) => (
          <div key={label} className="card p-5">
            <p className="label">{label}</p>
            <p className="text-2xl font-extrabold">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <ChartCard title="Deliveries per day" empty={data.deliveriesPerDay.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.deliveriesPerDay}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Line type="monotone" dataKey="delivered" stroke="#f95d16" strokeWidth={3} dot={{ r: 3 }} name="Delivered" />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Shipments by status" empty={data.byStatus.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data.byStatus} dataKey="count" nameKey="status" innerRadius={55} outerRadius={92} paddingAngle={2} label>
                {data.byStatus.map((entry, i) => <Cell key={entry.status} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Driver performance — delivered shipments" empty={data.driverPerformance.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.driverPerformance} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
              <YAxis type="category" dataKey="driver" width={130} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="delivered" fill="#2563eb" radius={[0, 6, 6, 0]} name="Delivered" />
              <Bar dataKey="trips" fill="#f95d16" radius={[0, 6, 6, 0]} name="Trips" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Maintenance cost by vehicle (৳)" empty={data.maintenanceByVehicle.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.maintenanceByVehicle}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="plateNumber" tick={{ fontSize: 10 }} angle={-18} textAnchor="end" height={60} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => [fmtMoney(Number(v)), "Cost"]} />
              <Bar dataKey="cost" fill="#9333ea" radius={[6, 6, 0, 0]} name="Cost" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Maintenance cost by month (৳)" empty={data.maintenanceByMonth.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.maintenanceByMonth}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="month" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => [fmtMoney(Number(v)), "Cost"]} />
              <Bar dataKey="cost" fill="#0891b2" radius={[6, 6, 0, 0]} name="Cost" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <section className="card p-5">
          <h2 className="mb-4 font-extrabold">Top customers · Failed reasons · Priority</h2>
          <div className="grid gap-5 sm:grid-cols-3 text-sm">
            <div>
              <p className="label">Top customers</p>
              {data.topCustomers.length === 0 ? <p className="text-graphite-500">No data</p> :
                data.topCustomers.map((c) => (
                  <p key={c.name} className="flex justify-between gap-2 py-1">
                    <span className="truncate">{c.name}</span><strong>{c.shipments}</strong>
                  </p>
                ))}
            </div>
            <div>
              <p className="label">Failed-delivery reasons</p>
              {data.failedReasons.length === 0 ? <p className="text-graphite-500">No failures recorded</p> :
                data.failedReasons.map((f) => (
                  <p key={f.reason} className="flex justify-between gap-2 py-1">
                    <span className="truncate">{f.reason}</span><strong>{f.count}</strong>
                  </p>
                ))}
            </div>
            <div>
              <p className="label">By priority</p>
              {data.byPriority.map((p) => (
                <p key={p.priority} className="flex justify-between gap-2 py-1">
                  <span>{p.priority}</span><strong>{p.count}</strong>
                </p>
              ))}
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="border-y border-graphite-200 dark:border-graphite-800">
                <th className="th">Driver</th><th className="th">Trips</th><th className="th">Delivered</th>
                <th className="th">On-time</th><th className="th">Rating</th>
              </tr></thead>
              <tbody>
                {data.driverPerformance.map((d) => (
                  <tr key={d.driver} className="border-b border-graphite-100 last:border-0 dark:border-graphite-800">
                    <td className="td font-semibold">{d.driver}</td>
                    <td className="td">{d.trips}</td>
                    <td className="td">{d.delivered}</td>
                    <td className="td">{d.onTimePct != null ? `${d.onTimePct}%` : "—"}</td>
                    <td className="td">★ {d.rating.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
