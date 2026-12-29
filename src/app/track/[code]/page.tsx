"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, MapPin, Package, Search, Truck } from "lucide-react";
import { Logo, ThemeToggle } from "@/components/Logo";
import { ErrorState, StatusBadge, useFetch } from "@/components/ui";
import { fmtAgo, fmtDateTime } from "@/lib/utils";

const FleetMap = dynamic(() => import("@/components/Map"), { ssr: false });

interface Tracking {
  trackingCode: string;
  status: string;
  description: string;
  priority: string;
  pickup: { address: string; lat: number; lng: number };
  dropoff: { address: string; lat: number; lng: number };
  scheduledPickupAt: string;
  expectedDeliveryAt: string | null;
  deliveredAt: string | null;
  vehicle: { plateNumber: string; type: string } | null;
  driverFirstName: string | null;
  latestLocation: { lat: number; lng: number; recordedAt: string; speed: number | null } | null;
  routePings: { lat: number; lng: number; recordedAt: string }[];
  etaMinutes: number | null;
  timeline: { status: string; note: string | null; createdAt: string }[];
  proofOfDelivery: { recipientName: string; deliveredAt: string; otpVerified: boolean } | null;
}

const STEPS = ["REQUESTED", "CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"];

export default function TrackPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const router = useRouter();
  const [input, setInput] = useState("");
  const { data, error, loading, reload } = useFetch<{ tracking: Tracking }>(
    `/api/track/${encodeURIComponent(code)}`,
    10000, // live refresh while the page is open
  );
  const t = data?.tracking;
  const stepIndex = t ? STEPS.indexOf(t.status) : -1;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-8 flex items-center justify-between">
        <Link href="/"><Logo /></Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/login" className="btn-ghost btn-sm">Sign in</Link>
        </div>
      </header>

      <form
        className="card mb-6 flex gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) router.push(`/track/${encodeURIComponent(input.trim().toUpperCase())}`);
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-graphite-400" />
          <input
            className="input border-0 pl-9 shadow-none focus:ring-0"
            placeholder="Enter another tracking code…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Tracking code"
          />
        </div>
        <button className="btn-primary" type="submit">Track</button>
      </form>

      {loading && !t && <div className="skeleton h-96" aria-busy="true" />}
      {error && !t && (
        <ErrorState
          message={`We could not find tracking code “${decodeURIComponent(code)}”. Check the code from your confirmation and try again.`}
          onRetry={reload}
        />
      )}

      {t && (
        <div className="space-y-5">
          <div className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-graphite-400">Tracking code</p>
                <h1 className="font-mono text-2xl font-extrabold">{t.trackingCode}</h1>
                <p className="mt-1 flex items-center gap-2 text-sm text-graphite-500">
                  <Package className="h-4 w-4" /> {t.description}
                </p>
              </div>
              <StatusBadge status={t.status} />
            </div>

            {stepIndex >= 0 && (
              <ol className="mt-6 grid grid-cols-7 gap-1" aria-label="Delivery progress">
                {STEPS.map((step, i) => (
                  <li key={step} className="text-center">
                    <div
                      className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                        i <= stepIndex ? "bg-signal-500 text-white" : "bg-graphite-200 text-graphite-500 dark:bg-graphite-800"
                      }`}
                    >
                      {i < stepIndex ? "✓" : i + 1}
                    </div>
                    <p className={`mt-1 hidden text-[10px] font-semibold uppercase tracking-wide sm:block ${i <= stepIndex ? "" : "text-graphite-400"}`}>
                      {step.replaceAll("_", " ")}
                    </p>
                  </li>
                ))}
              </ol>
            )}

            <div className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
              <div className="rounded-2xl bg-graphite-100 p-4 dark:bg-graphite-800">
                <p className="label">From</p>
                <p className="font-semibold">{t.pickup.address}</p>
                <p className="text-graphite-500">Pickup {fmtDateTime(t.scheduledPickupAt)}</p>
              </div>
              <div className="rounded-2xl bg-graphite-100 p-4 dark:bg-graphite-800">
                <p className="label">To</p>
                <p className="font-semibold">{t.dropoff.address}</p>
                <p className="text-graphite-500">
                  {t.expectedDeliveryAt ? `Expected ${fmtDateTime(t.expectedDeliveryAt)}` : "Delivery time to be confirmed"}
                </p>
              </div>
              <div className="rounded-2xl bg-graphite-950 p-4 text-white">
                <p className="text-xs font-semibold uppercase tracking-wide text-graphite-400">
                  {t.status === "DELIVERED" ? "Delivered" : "Live status"}
                </p>
                {t.status === "DELIVERED" && t.deliveredAt ? (
                  <p className="mt-1 flex items-center gap-2 font-bold text-emerald-300">
                    <CheckCircle2 className="h-5 w-5" /> {fmtDateTime(t.deliveredAt)}
                  </p>
                ) : t.latestLocation ? (
                  <>
                    <p className="mt-1 flex items-center gap-2 font-bold">
                      <Truck className="h-5 w-5 text-signal-400" />
                      {t.vehicle?.plateNumber ?? "Vehicle on the way"}
                      {t.driverFirstName ? ` · ${t.driverFirstName}` : ""}
                    </p>
                    <p className="text-graphite-400">
                      Updated {fmtAgo(t.latestLocation.recordedAt)}
                      {t.etaMinutes != null && ` · ETA about ${t.etaMinutes} min`}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 flex items-center gap-2 font-semibold text-graphite-300">
                    <Clock className="h-5 w-5 text-signal-400" />
                    {t.status === "REQUESTED"
                      ? "Waiting for dispatcher confirmation"
                      : "Vehicle location will appear once the trip starts"}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="card p-3">
            <FleetMap
              height={420}
              markers={[
                { lat: t.pickup.lat, lng: t.pickup.lng, label: `Pickup: ${t.pickup.address}`, kind: "pickup" },
                { lat: t.dropoff.lat, lng: t.dropoff.lng, label: `Drop-off: ${t.dropoff.address}`, kind: "dropoff" },
                ...(t.latestLocation
                  ? [{
                      lat: t.latestLocation.lat,
                      lng: t.latestLocation.lng,
                      label: `${t.vehicle?.plateNumber ?? "Vehicle"} · updated ${fmtAgo(t.latestLocation.recordedAt)}`,
                      kind: "vehicle" as const,
                    }]
                  : []),
              ]}
              route={
                t.routePings.length > 1
                  ? t.routePings
                  : [
                      { lat: t.pickup.lat, lng: t.pickup.lng },
                      ...(t.latestLocation ? [{ lat: t.latestLocation.lat, lng: t.latestLocation.lng }] : []),
                      { lat: t.dropoff.lat, lng: t.dropoff.lng },
                    ]
              }
            />
            <p className="flex items-center gap-1 px-2 py-2 text-xs text-graphite-400">
              <MapPin className="h-3.5 w-3.5" /> Map © OpenStreetMap contributors · refreshes every 10 seconds
            </p>
          </div>

          {t.proofOfDelivery && (
            <div className="card border-emerald-300 bg-emerald-50 p-5 dark:border-emerald-800 dark:bg-emerald-500/10">
              <p className="flex items-center gap-2 font-extrabold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-5 w-5" /> Proof of delivery
              </p>
              <p className="mt-1 text-sm">
                Received by <strong>{t.proofOfDelivery.recipientName}</strong> at{" "}
                {fmtDateTime(t.proofOfDelivery.deliveredAt)}
                {t.proofOfDelivery.otpVerified ? " · delivery PIN verified" : ""}.
              </p>
            </div>
          )}

          <div className="card p-5 sm:p-6">
            <h2 className="mb-4 font-extrabold">Timeline</h2>
            <ol className="space-y-4">
              {[...t.timeline].reverse().map((event, i) => (
                <li key={i} className="flex gap-3">
                  <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${i === 0 ? "bg-signal-500" : "bg-graphite-300 dark:bg-graphite-600"}`} />
                  <div>
                    <p className="font-semibold">
                      {event.status.replaceAll("_", " ")}{" "}
                      <span className="text-xs font-normal text-graphite-400">{fmtDateTime(event.createdAt)}</span>
                    </p>
                    {event.note && <p className="text-sm text-graphite-500">{event.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
