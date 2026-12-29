"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Truck } from "lucide-react";
import type { DriverDTO, PageDTO, ShipmentDTO, TripDTO, VehicleDTO } from "@/lib/types";
import { postJson } from "./api";
import { CapacityBar, Field, Modal, StatusBadge, useFetch } from "./ui";
import { DispatchFitPanel, type FitCandidateDTO } from "./AgentCards";
import { fmtKg } from "@/lib/utils";

/**
 * Assign a shipment to driver + vehicle (new trip) or add it to an existing
 * trip. The capacity bar is live, vehicles that cannot fit the shipment are
 * flagged and disabled, and fitting vehicles are suggested first — but the
 * real check runs on the server inside a locked transaction (422 on breach).
 */
export default function AssignDialog({
  shipment,
  open,
  onClose,
  onDone,
}: {
  shipment: ShipmentDTO | null;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [tripId, setTripId] = useState("");
  const [busy, setBusy] = useState(false);

  const vehiclesQ = useFetch<PageDTO<VehicleDTO>>(open ? "/api/vehicles?pageSize=100" : null);
  const driversQ = useFetch<PageDTO<DriverDTO>>(open ? "/api/drivers?pageSize=100" : null);
  const tripsQ = useFetch<PageDTO<TripDTO>>(open ? "/api/trips?pageSize=100" : null);

  const vehicles = useMemo(() => {
    const list = vehiclesQ.data?.items ?? [];
    if (!shipment) return list;
    // Suggest vehicles that fit first (smallest sufficient capacity on top).
    return [...list].sort((a, b) => {
      const aFits = !a.blockReason && !a.hasActiveTrip && a.maxLoadKg >= shipment.weightKg;
      const bFits = !b.blockReason && !b.hasActiveTrip && b.maxLoadKg >= shipment.weightKg;
      if (aFits !== bFits) return aFits ? -1 : 1;
      return a.maxLoadKg - b.maxLoadKg;
    });
  }, [vehiclesQ.data, shipment]);

  const drivers = driversQ.data?.items ?? [];
  const activeTrips = (tripsQ.data?.items ?? []).filter((t) =>
    ["PLANNED", "STARTED"].includes(t.status),
  );
  const selectedVehicle = vehicles.find((v) => v.id === vehicleId);
  const selectedTrip = activeTrips.find((t) => t.id === tripId);

  if (!shipment) return null;

  const submit = async () => {
    setBusy(true);
    try {
      if (mode === "existing") {
        if (!tripId) throw new Error("Choose a trip to add this shipment to.");
        await postJson("/api/trips", {
          shipmentId: shipment.id,
          tripId,
          // driver/vehicle come from the trip; schema still requires ids
          driverId: selectedTrip?.driverId ?? "trip",
          vehicleId: selectedTrip?.vehicleId ?? "trip",
        });
        toast.success(`${shipment.trackingCode} added to trip ${selectedTrip?.tripCode}`);
      } else {
        if (!vehicleId || !driverId) throw new Error("Choose both a driver and a vehicle.");
        const res = await postJson<{ trip: TripDTO }>("/api/trips", {
          shipmentId: shipment.id,
          driverId,
          vehicleId,
        });
        toast.success(
          `${shipment.trackingCode} assigned — trip ${res.trip.tripCode}, ${res.trip.vehicle.plateNumber}, ${res.trip.driver.user.name}`,
        );
      }
      onDone();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Assignment failed", { duration: 8000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Assign ${shipment.trackingCode}`} wide>
      <div className="mb-4 rounded-2xl bg-graphite-100 p-4 text-sm dark:bg-graphite-800">
        <p className="font-bold">{shipment.description}</p>
        <p className="text-graphite-500 dark:text-graphite-400">
          {shipment.pickupAddress} → {shipment.dropoffAddress}
        </p>
        <p className="mt-1 font-semibold">
          Weight {fmtKg(shipment.weightKg)}
          {shipment.volumeM3 ? ` · Volume ${shipment.volumeM3} m³` : ""} ·{" "}
          <StatusBadge status={shipment.priority} />
        </p>
      </div>

      <DispatchFitPanel
        shipment={shipment}
        onPick={(candidate: FitCandidateDTO) => {
          if (candidate.mode === "existing-trip" && candidate.tripId) {
            setMode("existing");
            setTripId(candidate.tripId);
          } else {
            setMode("new");
            setVehicleId(candidate.vehicleId);
            if (candidate.driverId) setDriverId(candidate.driverId);
          }
          toast.success(
            `${candidate.plateNumber} selected — review below, then confirm. Capacity is re-checked on the server.`,
          );
        }}
      />

      <div className="mb-4 grid grid-cols-2 gap-2" role="tablist" aria-label="Assignment mode">
        {(
          [
            ["new", "New trip (driver + vehicle)"],
            ["existing", "Add to existing trip"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={mode === value}
            className={mode === value ? "btn-primary" : "btn-ghost"}
            onClick={() => setMode(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "new" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <p className="label">Vehicle — fitting vehicles suggested first</p>
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {vehicles.map((v) => {
                const fits = v.maxLoadKg >= shipment.weightKg;
                const disabled = Boolean(v.blockReason) || Boolean(v.hasActiveTrip) || !fits;
                const reason = v.blockReason
                  ? v.blockReason
                  : v.hasActiveTrip
                    ? `Already on trip ${v.activeTripCode} — use “Add to existing trip”`
                    : !fits
                      ? `Too small: ${fmtKg(v.maxLoadKg)} capacity < ${fmtKg(shipment.weightKg)} shipment`
                      : null;
                return (
                  <button
                    key={v.id}
                    disabled={disabled}
                    onClick={() => setVehicleId(v.id)}
                    className={`w-full rounded-2xl border p-3 text-left transition ${
                      vehicleId === v.id
                        ? "border-signal-500 bg-signal-50 ring-2 ring-signal-500/30 dark:bg-signal-500/10"
                        : "border-graphite-200 hover:border-graphite-400 dark:border-graphite-700"
                    } ${disabled ? "cursor-not-allowed opacity-55" : ""}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-bold">
                        <Truck className="h-4 w-4 text-signal-500" /> {v.plateNumber}
                        <span className="text-xs font-medium text-graphite-500">
                          {v.type.replaceAll("_", " ")} · {v.make} {v.model}
                        </span>
                      </span>
                      {vehicleId === v.id && <CheckCircle2 className="h-5 w-5 text-signal-500" />}
                    </span>
                    <span className="mt-2 block">
                      <CapacityBar maxKg={v.maxLoadKg} usedKg={0} addingKg={shipment.weightKg} />
                    </span>
                    {reason && <span className="mt-1 block text-xs font-medium text-red-600">{reason}</span>}
                  </button>
                );
              })}
              {vehicles.length === 0 && <p className="text-sm text-graphite-500">Loading vehicles…</p>}
            </div>
          </div>

          <div>
            <Field label="Driver">
              <select className="input" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                <option value="">Select an available driver…</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id} disabled={Boolean(d.blockReason) || Boolean(d.activeTrip)}>
                    {d.user.name} — {d.status.replaceAll("_", " ")} · ★ {d.rating.toFixed(1)}
                    {d.activeTrip ? ` · on ${d.activeTrip.tripCode}` : ""}
                    {d.blockReason ? ` · ${d.blockReason}` : ""}
                  </option>
                ))}
              </select>
            </Field>
            {selectedVehicle && (
              <div className="mt-4 rounded-2xl border border-graphite-200 p-4 dark:border-graphite-700">
                <p className="mb-2 text-sm font-bold">Capacity check (server re-checks in a locked transaction)</p>
                <CapacityBar
                  maxKg={selectedVehicle.maxLoadKg}
                  usedKg={0}
                  addingKg={shipment.weightKg}
                  plateNumber={selectedVehicle.plateNumber}
                />
              </div>
            )}
            <p className="mt-3 text-xs text-graphite-500">
              Blocked automatically: vehicle in maintenance / out of service, expired insurance or
              registration, driver suspended / off duty / expired license, or an overlapping active trip.
            </p>
          </div>
        </div>
      ) : (
        <div>
          <Field label="Existing trip">
            <select className="input" value={tripId} onChange={(e) => setTripId(e.target.value)}>
              <option value="">Select a planned / started trip…</option>
              {activeTrips.map((t) => {
                const load = t.loadKg ?? 0;
                const fits = load + shipment.weightKg <= t.vehicle.maxLoadKg;
                return (
                  <option key={t.id} value={t.id} disabled={!fits}>
                    {t.tripCode} · {t.vehicle.plateNumber} · {t.driver.user.name} · load {load.toLocaleString()}/
                    {t.vehicle.maxLoadKg.toLocaleString()} kg
                    {fits ? "" : ` · cannot fit +${shipment.weightKg} kg`}
                  </option>
                );
              })}
            </select>
          </Field>
          {selectedTrip && (
            <div className="mt-4 rounded-2xl border border-graphite-200 p-4 dark:border-graphite-700">
              <CapacityBar
                maxKg={selectedTrip.vehicle.maxLoadKg}
                usedKg={selectedTrip.loadKg ?? 0}
                addingKg={shipment.weightKg}
                plateNumber={selectedTrip.vehicle.plateNumber}
              />
            </div>
          )}
          {activeTrips.length === 0 && (
            <p className="mt-2 text-sm text-graphite-500">No active trips right now — create a new trip instead.</p>
          )}
        </div>
      )}

      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary" onClick={submit} disabled={busy}>
          {busy ? "Assigning…" : mode === "new" ? "Create trip & assign" : "Add to trip"}
        </button>
      </div>
    </Modal>
  );
}
