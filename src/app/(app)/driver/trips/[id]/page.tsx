"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, CheckCircle2, MapPin, Navigation, PackageCheck, Phone, Play, Square,
} from "lucide-react";
import type { ShipmentDTO, TripDTO } from "@/lib/types";
import { postJson } from "@/components/api";
import PodDialog from "@/components/PodDialog";
import {
  CapacityBar, ConfirmDialog, ErrorState, LoadingCards, PageHeader, StatusBadge, useFetch,
} from "@/components/ui";
import { fmtKg } from "@/lib/utils";

const FleetMap = dynamic(() => import("@/components/Map"), { ssr: false });

const NEXT_ACTION: Record<string, { to: string; label: string } | undefined> = {
  ASSIGNED: { to: "PICKED_UP", label: "Picked up" },
  PICKED_UP: { to: "IN_TRANSIT", label: "Start transit" },
  IN_TRANSIT: { to: "OUT_FOR_DELIVERY", label: "Out for delivery" },
};

/**
 * Driver trip screen — mobile-first, big buttons:
 * Start Trip → Picked Up → In Transit → Out for Delivery → Delivered (POD)
 * or Failed with a reason. GPS sharing is throttled (15 s / 50 m) and
 * offline-queued in localStorage, flushed when the network returns.
 */
export default function DriverTripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, loading, reload } = useFetch<{ trip: TripDTO }>(`/api/trips/${id}`, 12000);
  const [busy, setBusy] = useState(false);
  const [podShipment, setPodShipment] = useState<ShipmentDTO | null>(null);
  const [failing, setFailing] = useState<ShipmentDTO | null>(null);
  const [failReason, setFailReason] = useState("");
  const [sharing, setSharing] = useState(false);
  const [lastPing, setLastPing] = useState<string | null>(null);
  const watchRef = useRef<number | null>(null);
  const lastSentRef = useRef<{ at: number; lat: number; lng: number } | null>(null);

  const queueKey = `fo-gps-queue-${id}`;

  const sendPing = useCallback(
    async (lat: number, lng: number, speed: number | null, heading: number | null) => {
      try {
        await postJson(`/api/trips/${id}/location`, { lat, lng, speed, heading });
        setLastPing(new Date().toLocaleTimeString());
        // Flush anything queued while offline.
        const queued = JSON.parse(localStorage.getItem(queueKey) ?? "[]") as {
          lat: number; lng: number; speed: number | null; heading: number | null; recordedAt: string;
        }[];
        if (queued.length > 0) {
          localStorage.removeItem(queueKey);
          for (const q of queued.slice(-20)) {
            await postJson(`/api/trips/${id}/location`, q).catch(() => undefined);
          }
          toast.success(`Sent ${queued.length} queued GPS point${queued.length === 1 ? "" : "s"}`);
        }
      } catch {
        const queued = JSON.parse(localStorage.getItem(queueKey) ?? "[]") as unknown[];
        queued.push({ lat, lng, speed, heading, recordedAt: new Date().toISOString() });
        localStorage.setItem(queueKey, JSON.stringify(queued.slice(-100)));
        setLastPing("offline — queued");
      }
    },
    [id, queueKey],
  );

  const stopSharing = useCallback(() => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    setSharing(false);
  }, []);

  useEffect(() => stopSharing, [stopSharing]);

  const startSharing = () => {
    if (!navigator.geolocation) return toast.error("Geolocation is not available in this browser.");
    setSharing(true);
    toast.success("Sharing GPS — dispatch and the customer can see the vehicle move.");
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, speed, heading } = pos.coords;
        const last = lastSentRef.current;
        const now = Date.now();
        // Throttle: at most one ping per 15 s, and only after moving ~50 m
        // (or every 60 s even when stopped, so "last updated" stays fresh).
        const movedEnough =
          !last ||
          Math.abs(lat - last.lat) > 0.00045 ||
          Math.abs(lng - last.lng) > 0.00045;
        if (last && now - last.at < 15000) return;
        if (last && !movedEnough && now - last.at < 60000) return;
        lastSentRef.current = { at: now, lat, lng };
        void sendPing(
          lat,
          lng,
          speed != null ? Math.round(speed * 3.6) : null,
          heading != null && !Number.isNaN(heading) ? Math.round(heading) : null,
        );
      },
      () => {
        toast.error("GPS permission denied. Enable location for this site to share your position.");
        stopSharing();
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
  };

  if (loading && !data) return (<><PageHeader title="My Trip" /><LoadingCards count={2} /></>);
  if (error && !data) return (<><PageHeader title="My Trip" /><ErrorState message={error} onRetry={reload} /></>);
  if (!data) return null;
  const t = data.trip;
  const latest = t.locationPings?.[0];
  const allDone = t.shipments.every((l) =>
    ["DELIVERED", "CANCELLED", "RETURNED", "FAILED_DELIVERY"].includes(l.shipment.status),
  );

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed", { duration: 8000 });
    } finally {
      setBusy(false);
    }
  };

  const advance = (s: ShipmentDTO) => {
    const next = NEXT_ACTION[s.status];
    if (!next) return;
    void act(async () => {
      const coords = await new Promise<{ lat?: number; lng?: number }>((resolve) => {
        if (!navigator.geolocation) return resolve({});
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
          () => resolve({}),
          { timeout: 4000 },
        );
      });
      await postJson(`/api/shipments/${s.id}/status`, { to: next.to, ...coords });
    }, `${s.trackingCode}: ${next.label}`);
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        breadcrumb="Driver / My Trip"
        title={t.tripCode}
        subtitle={`${t.vehicle.plateNumber} (${t.vehicle.type.replaceAll("_", " ")}) · ${t.shipments.length} stop${t.shipments.length === 1 ? "" : "s"}`}
        actions={<StatusBadge status={t.status} />}
      />

      <section className="card mb-4 p-5">
        <CapacityBar maxKg={t.vehicle.maxLoadKg} usedKg={t.loadKg ?? 0} plateNumber={t.vehicle.plateNumber} />
        {t.status === "PLANNED" && (
          <button
            className="btn-primary mt-5 w-full py-4 text-lg"
            disabled={busy}
            onClick={() => act(() => postJson(`/api/trips/${t.id}/start`, {}), "Trip started. Drive safe!").then(() => startSharing())}
          >
            <Play className="h-6 w-6" /> Start Trip
          </button>
        )}
        {t.status === "STARTED" && (
          <div className="mt-5 space-y-3">
            <button
              className={sharing ? "btn-danger w-full py-3.5 text-base" : "btn-dark w-full py-3.5 text-base"}
              onClick={sharing ? stopSharing : startSharing}
            >
              {sharing ? <Square className="h-5 w-5" /> : <Navigation className="h-5 w-5" />}
              {sharing ? `Sharing GPS${lastPing ? ` · last ${lastPing}` : ""} — tap to stop` : "Share my GPS location"}
            </button>
            {allDone && (
              <button
                className="btn-primary w-full py-4 text-lg"
                disabled={busy}
                onClick={() => act(() => postJson(`/api/trips/${t.id}/complete`, {}), "Trip completed. Vehicle and driver are free.").then(stopSharing)}
              >
                <CheckCircle2 className="h-6 w-6" /> Complete Trip
              </button>
            )}
          </div>
        )}
        {t.status === "COMPLETED" && (
          <p className="mt-4 flex items-center gap-2 font-bold text-emerald-600">
            <CheckCircle2 className="h-5 w-5" /> Trip completed{t.distanceKm != null ? ` · ${t.distanceKm} km` : ""}
          </p>
        )}
      </section>

      <div className="space-y-4">
        {t.shipments.map((link) => {
          const s = link.shipment;
          const next = NEXT_ACTION[s.status];
          return (
            <article key={link.id} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-graphite-400">Stop {link.stopOrder}</p>
                  <Link href={`/shipments/${s.id}`} className="font-mono text-lg font-extrabold text-signal-600 hover:underline">
                    {s.trackingCode}
                  </Link>
                  <p className="font-semibold">{s.description} · {fmtKg(s.weightKg)}</p>
                </div>
                <StatusBadge status={s.status} />
              </div>

              <div className="mt-4 space-y-3 text-sm">
                <p>
                  <span className="badge mr-2 bg-blue-100 text-blue-800">Pickup</span>
                  <strong>{s.pickupAddress}</strong>
                  <span className="block text-graphite-500">
                    {s.pickupContactName} ·{" "}
                    <a className="font-semibold text-signal-600" href={`tel:${s.pickupContactPhone}`}>
                      <Phone className="mr-0.5 inline h-3.5 w-3.5" />{s.pickupContactPhone}
                    </a>
                  </span>
                </p>
                <p>
                  <span className="badge mr-2 bg-emerald-100 text-emerald-800">Drop-off</span>
                  <strong>{s.dropoffAddress}</strong>
                  <span className="block text-graphite-500">
                    {s.dropoffContactName} ·{" "}
                    <a className="font-semibold text-signal-600" href={`tel:${s.dropoffContactPhone}`}>
                      <Phone className="mr-0.5 inline h-3.5 w-3.5" />{s.dropoffContactPhone}
                    </a>
                  </span>
                </p>
                {s.notes && <p className="rounded-xl bg-graphite-100 p-3 dark:bg-graphite-800">Note: {s.notes}</p>}
                <a
                  className="btn-ghost btn-sm"
                  target="_blank"
                  rel="noreferrer"
                  href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${s.pickupLat},${s.pickupLng};${s.dropoffLat},${s.dropoffLng}`}
                >
                  <MapPin className="h-3.5 w-3.5" /> Open route in OpenStreetMap
                </a>
              </div>

              {t.status === "STARTED" && (
                <div className="mt-5 space-y-2">
                  {next && (
                    <button className="btn-primary w-full py-4 text-lg" disabled={busy} onClick={() => advance(s)}>
                      {next.label}
                    </button>
                  )}
                  {s.status === "OUT_FOR_DELIVERY" && (
                    <button className="btn-primary w-full py-4 text-lg" disabled={busy} onClick={() => setPodShipment(s)}>
                      <PackageCheck className="h-6 w-6" /> Delivered — collect proof
                    </button>
                  )}
                  {["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(s.status) && (
                    <button className="btn-ghost w-full py-3 text-red-600" disabled={busy} onClick={() => setFailing(s)}>
                      <AlertTriangle className="h-5 w-5" /> Report failed delivery / issue
                    </button>
                  )}
                  {s.status === "DELIVERED" && (
                    <p className="flex items-center justify-center gap-2 py-2 font-bold text-emerald-600">
                      <CheckCircle2 className="h-5 w-5" /> Delivered with proof
                    </p>
                  )}
                  {s.status === "FAILED_DELIVERY" && (
                    <p className="py-2 text-center text-sm font-semibold text-red-600">
                      Failed: {s.failureReason} — dispatch will reschedule or return it.
                    </p>
                  )}
                </div>
              )}
              {t.status === "PLANNED" && (
                <p className="mt-4 text-center text-sm text-graphite-500">
                  Start the trip above to unlock pickup / delivery buttons.
                </p>
              )}
            </article>
          );
        })}
      </div>

      <section className="card mt-4 p-3">
        <FleetMap
          height={340}
          markers={[
            ...t.shipments.flatMap((link) => [
              { lat: link.shipment.pickupLat, lng: link.shipment.pickupLng, label: `Pickup ${link.shipment.trackingCode}`, kind: "pickup" as const },
              { lat: link.shipment.dropoffLat, lng: link.shipment.dropoffLng, label: `Drop-off ${link.shipment.trackingCode}`, kind: "dropoff" as const },
            ]),
            ...(latest ? [{ lat: latest.lat, lng: latest.lng, label: "You (last GPS)", kind: "vehicle" as const }] : []),
          ]}
          route={t.shipments.flatMap((l) => [
            { lat: l.shipment.pickupLat, lng: l.shipment.pickupLng },
            { lat: l.shipment.dropoffLat, lng: l.shipment.dropoffLng },
          ])}
        />
      </section>

      <PodDialog
        shipment={podShipment}
        open={podShipment !== null}
        onClose={() => setPodShipment(null)}
        onDone={reload}
      />
      <ConfirmDialog
        open={failing !== null}
        title={`Failed delivery — ${failing?.trackingCode ?? ""}`}
        body="Tell dispatch why. They can reschedule it to another trip or mark it returned. The customer is notified."
        confirmLabel="Report failed"
        danger
        busy={busy}
        onClose={() => { setFailing(null); setFailReason(""); }}
        onConfirm={() => {
          if (!failing) return;
          if (!failReason.trim()) return toast.error("Give a reason, e.g. receiver unavailable / wrong address / refused.");
          void act(
            () => postJson(`/api/shipments/${failing.id}/status`, { to: "FAILED_DELIVERY", note: failReason.trim() }),
            "Failed delivery reported to dispatch",
          ).then(() => { setFailing(null); setFailReason(""); });
        }}
      >
        <div className="mt-4 flex flex-wrap gap-2">
          {["Receiver unavailable", "Wrong address", "Receiver refused", "Vehicle issue", "Road blocked"].map((r) => (
            <button key={r} className="btn-ghost btn-sm" onClick={() => setFailReason(r)}>{r}</button>
          ))}
        </div>
        <textarea
          className="input mt-3"
          rows={3}
          placeholder="Reason for failed delivery…"
          value={failReason}
          onChange={(e) => setFailReason(e.target.value)}
        />
      </ConfirmDialog>
    </div>
  );
}
