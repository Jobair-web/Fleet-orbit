"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BarChart3, ClipboardCheck, MapPin, PackageCheck, Route, Scale, Search, Truck, Wrench,
} from "lucide-react";
import { Logo, ThemeToggle } from "@/components/Logo";

const FEATURES = [
  { icon: Scale, title: "Capacity rule, enforced", body: "A vehicle can never be loaded past its limit. Assignment checks weight + volume inside a locked database transaction — 1 kg over is rejected with the exact reason." },
  { icon: ClipboardCheck, title: "Dispatch board", body: "Requested → Confirmed → Assigned → In transit → Delivered. Dispatchers confirm requests, assign driver + vehicle, and watch the board update live." },
  { icon: MapPin, title: "Live tracking", body: "Drivers share GPS from the browser; dispatchers see the whole fleet on an OpenStreetMap view and customers track by code — no login needed." },
  { icon: PackageCheck, title: "Proof of delivery", body: "Recipient signature, photo, delivery PIN and GPS stamp. The customer sees the proof and can download a PDF receipt." },
  { icon: Wrench, title: "Maintenance & documents", body: "Service schedules, cost history, insurance / registration / license expiry alerts. A vehicle in maintenance is blocked from assignment automatically." },
  { icon: BarChart3, title: "Reports", body: "Deliveries per day, on-time rate, fleet and capacity utilization, driver performance, maintenance cost — with CSV and PDF export." },
];

export default function LandingPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/login" className="btn-ghost">Sign in</Link>
          <Link href="/register" className="btn-primary">Create customer account</Link>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pb-14 pt-8 sm:px-6 lg:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <span className="badge bg-signal-100 text-signal-700 dark:bg-signal-500/15 dark:text-signal-300">
              Vehicle &amp; Delivery Management
            </span>
            <h1 className="mt-4 text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              Every shipment assigned, tracked and delivered —{" "}
              <span className="text-signal-500">never overloaded.</span>
            </h1>
            <p className="mt-4 max-w-xl text-lg text-graphite-500 dark:text-graphite-400">
              Fleet Orbit runs the whole delivery operation for Admin, Dispatcher, Fleet Manager,
              Driver and Customer: shipment requests, capacity-safe trip assignment, live map
              tracking, proof of delivery, maintenance and reports.
            </p>
            <form
              className="card mt-8 flex flex-col gap-2 p-3 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim()) router.push(`/track/${encodeURIComponent(code.trim().toUpperCase())}`);
              }}
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
                <input
                  className="input border-0 pl-9 shadow-none focus:ring-0"
                  placeholder="Track a shipment — enter tracking code (FO-…)"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  aria-label="Tracking code"
                />
              </div>
              <button className="btn-primary px-6" type="submit">Track</button>
            </form>
            <p className="mt-3 text-sm text-graphite-400">
              No account needed for tracking. Staff and customers sign in for the full workspace.
            </p>
          </div>

          <div className="card overflow-hidden">
            <div className="bg-graphite-950 p-5 text-white">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-2 font-bold"><Route className="h-5 w-5 text-signal-400" /> Today on the road</p>
                <span className="badge bg-emerald-500/20 text-emerald-300">Live</span>
              </div>
              <div className="mt-5 space-y-3 text-sm">
                {[
                  ["FO-251224-7K2P", "Kalurghat → Tejgaon, Dhaka", "In transit", "800 / 1,000 kg"],
                  ["FO-251224-9M4D", "Agrabad → GEC Circle", "Out for delivery", "320 / 750 kg"],
                  ["FO-251224-3QX8", "Patenga Port → Halishahar", "Assigned", "2,400 / 5,000 kg"],
                ].map(([c, route, status, load]) => (
                  <div key={c} className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 px-4 py-3">
                    <div>
                      <p className="font-mono font-bold">{c}</p>
                      <p className="text-graphite-400">{route}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-signal-300">{status}</p>
                      <p className="text-graphite-400">{load}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-5 rounded-2xl border border-signal-500/40 bg-signal-500/10 p-4 text-sm">
                <p className="flex items-center gap-2 font-bold text-signal-300">
                  <Truck className="h-4 w-4" /> Capacity guard
                </p>
                <p className="mt-1 text-graphite-300">
                  Adding 300 kg to the 800 kg van load is rejected: “Over by 100 kg.” The dispatcher
                  is pointed to a bigger truck instead.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-4 pb-20 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <article key={f.title} className="card p-6">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-signal-100 text-signal-600 dark:bg-signal-500/15">
              <f.icon className="h-5 w-5" />
            </span>
            <h2 className="mt-4 font-extrabold">{f.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-graphite-500 dark:text-graphite-400">{f.body}</p>
          </article>
        ))}
      </section>

      <footer className="border-t border-graphite-200 py-8 text-center text-sm text-graphite-400 dark:border-graphite-800">
        Fleet Orbit · Next.js + PostgreSQL (Neon) + Prisma + BetterAuth · Maps © OpenStreetMap contributors
      </footer>
    </div>
  );
}
