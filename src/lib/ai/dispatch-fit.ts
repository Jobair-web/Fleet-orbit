/**
 * Dispatch & Load Fit — deterministic candidate evaluation (pure, tested).
 *
 * All capacity math reuses src/lib/capacity.ts (the same functions the
 * transactional assignment service enforces), so the agent can never
 * recommend a vehicle the real assign flow would reject for capacity or
 * eligibility. The model only explains this ranking; the dispatcher still
 * assigns through the existing dialog, which re-checks inside a locked
 * transaction.
 */
import {
  countsTowardLoad,
  driverBlockReason,
  evaluateCapacity,
  sumLoad,
  vehicleBlockReason,
} from "@/lib/capacity";
import type { DeterministicFallback, EvidenceFact } from "./agent";

export interface FitShipment {
  weightKg: number;
  volumeM3: number | null;
  priority: string;
}

export interface FitVehicle {
  id: string;
  plateNumber: string;
  type: string;
  make: string;
  model: string;
  maxLoadKg: number;
  maxVolumeM3: number | null;
  status: string;
  isArchived: boolean;
  insuranceExpiry: Date;
  registrationExpiry: Date;
}

export interface FitDriver {
  id: string;
  name: string;
  status: string;
  isArchived: boolean;
  licenseExpiry: Date;
  userIsActive: boolean;
  rating: number;
  hasActiveTrip: boolean;
}

export interface FitTrip {
  id: string;
  tripCode: string;
  vehicleId: string;
  driverId: string;
  status: string; // PLANNED | STARTED
  shipments: { weightKg: number; volumeM3: number | null; status: string }[];
}

export interface FitCandidate {
  vehicleId: string;
  plateNumber: string;
  type: string;
  make: string;
  model: string;
  mode: "new-trip" | "existing-trip";
  tripId: string | null;
  tripCode: string | null;
  /** Suggested driver for a new trip (or the trip's driver for existing). */
  driverId: string | null;
  driverName: string | null;
  maxLoadKg: number;
  currentLoadKg: number;
  remainingAfterKg: number;
  utilizationAfterPct: number;
  /** Explainable 0-100 score: fit tightness + document health + availability. */
  score: number;
  eligible: boolean;
  reasons: string[];
}

const DAY_MS = 86400000;

function daysUntil(date: Date, now: Date): number {
  return Math.floor((date.getTime() - now.getTime()) / DAY_MS);
}

/** Eligible drivers with no active trip, best first (rating, then license runway). */
export function rankAvailableDrivers(drivers: FitDriver[], now: Date): FitDriver[] {
  return drivers
    .filter(
      (d) =>
        !d.hasActiveTrip &&
        driverBlockReason(
          {
            name: d.name,
            status: d.status,
            isArchived: d.isArchived,
            licenseExpiry: d.licenseExpiry,
            userIsActive: d.userIsActive,
          },
          now,
        ) === null,
    )
    .sort(
      (a, b) =>
        b.rating - a.rating ||
        b.licenseExpiry.getTime() - a.licenseExpiry.getTime(),
    );
}

export function evaluateCandidates(args: {
  shipment: FitShipment;
  vehicles: FitVehicle[];
  drivers: FitDriver[];
  activeTrips: FitTrip[];
  now?: Date;
}): { candidates: FitCandidate[]; availableDriverCount: number } {
  const now = args.now ?? new Date();
  const { shipment } = args;
  const availableDrivers = rankAvailableDrivers(args.drivers, now);
  const tripByVehicle = new Map(args.activeTrips.map((t) => [t.vehicleId, t]));
  const driverById = new Map(args.drivers.map((d) => [d.id, d]));

  const candidates: FitCandidate[] = args.vehicles.map((vehicle) => {
    const trip = tripByVehicle.get(vehicle.id) ?? null;
    const mode: FitCandidate["mode"] = trip ? "existing-trip" : "new-trip";
    const current = trip
      ? sumLoad(trip.shipments.filter((s) => countsTowardLoad(s.status)))
      : { weightKg: 0, volumeM3: 0 };
    const capacity = evaluateCapacity(vehicle, current, {
      weightKg: shipment.weightKg,
      volumeM3: shipment.volumeM3 ?? 0,
    });

    const reasons: string[] = [];
    const vehicleReason = vehicleBlockReason(vehicle, now);
    if (vehicleReason) reasons.push(vehicleReason);
    if (!capacity.ok) reasons.push(capacity.message);

    let driver: FitDriver | null = null;
    if (trip) {
      driver = driverById.get(trip.driverId) ?? null;
      if (driver) {
        const reason = driverBlockReason(
          {
            name: driver.name,
            status: driver.status,
            isArchived: driver.isArchived,
            licenseExpiry: driver.licenseExpiry,
            userIsActive: driver.userIsActive,
          },
          now,
          { allowOnTrip: true },
        );
        if (reason) reasons.push(reason);
      }
    } else if (availableDrivers.length > 0) {
      driver = availableDrivers[0];
    } else {
      reasons.push("No eligible driver is available for a new trip right now.");
    }

    const eligible = reasons.length === 0;
    const utilization =
      vehicle.maxLoadKg > 0
        ? Math.min(1, (current.weightKg + shipment.weightKg) / vehicle.maxLoadKg)
        : 0;
    const docDays = Math.min(
      daysUntil(vehicle.insuranceExpiry, now),
      daysUntil(vehicle.registrationExpiry, now),
    );
    const docFactor = Math.max(0, Math.min(1, docDays / 90));
    const availabilityFactor = mode === "new-trip" ? 1 : 0.7;
    const score = eligible
      ? Math.round(70 * utilization + 20 * docFactor + 10 * availabilityFactor)
      : 0;

    return {
      vehicleId: vehicle.id,
      plateNumber: vehicle.plateNumber,
      type: vehicle.type,
      make: vehicle.make,
      model: vehicle.model,
      mode,
      tripId: trip?.id ?? null,
      tripCode: trip?.tripCode ?? null,
      driverId: driver?.id ?? null,
      driverName: driver?.name ?? null,
      maxLoadKg: vehicle.maxLoadKg,
      currentLoadKg: current.weightKg,
      remainingAfterKg: capacity.remainingKg,
      utilizationAfterPct: Math.round(utilization * 100),
      score,
      eligible,
      reasons,
    };
  });

  candidates.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (a.eligible) {
      return b.score - a.score || a.remainingAfterKg - b.remainingAfterKg;
    }
    return a.maxLoadKg - b.maxLoadKg;
  });

  return { candidates, availableDriverCount: availableDrivers.length };
}

const fmt = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/**
 * Sanitized evidence for the model: "Vehicle A" labels only — no plates,
 * driver names, addresses or contacts ever leave the server.
 */
export function dispatchFitEvidence(args: {
  shipment: FitShipment;
  candidates: FitCandidate[];
  availableDriverCount: number;
  now?: Date;
}): { facts: EvidenceFact[]; labelByVehicleId: Map<string, string> } {
  const now = args.now ?? new Date();
  void now;
  const eligible = args.candidates.filter((c) => c.eligible).slice(0, 5);
  const excluded = args.candidates.filter((c) => !c.eligible);
  const labelByVehicleId = new Map<string, string>();
  const facts: EvidenceFact[] = [
    {
      id: "E1",
      text:
        `Shipment to assign: ${fmt(args.shipment.weightKg)} kg` +
        (args.shipment.volumeM3 ? `, ${fmt(args.shipment.volumeM3)} m3` : "") +
        `, priority ${args.shipment.priority}. ` +
        `${eligible.length} vehicle(s) can carry it within capacity and eligibility rules; ` +
        `${excluded.length} vehicle(s) are excluded; ` +
        `${args.availableDriverCount} eligible driver(s) are available for a new trip.`,
    },
  ];
  eligible.forEach((c, i) => {
    const label = `Vehicle ${String.fromCharCode(65 + i)}`;
    labelByVehicleId.set(c.vehicleId, label);
    facts.push({
      id: `E${i + 2}`,
      text:
        `${label}: ${c.type.replaceAll("_", " ")}, capacity ${fmt(c.maxLoadKg)} kg, ` +
        `already booked ${fmt(c.currentLoadKg)} kg, remaining after this shipment ` +
        `${fmt(c.remainingAfterKg)} kg (${c.utilizationAfterPct}% full), ` +
        (c.mode === "existing-trip"
          ? "already on an active trip, shipment would be added to that trip"
          : "free for a new trip") +
        `, fit score ${c.score}/100.`,
    });
  });
  return { facts, labelByVehicleId };
}

export function dispatchFitFallback(args: {
  shipment: FitShipment;
  candidates: FitCandidate[];
  labelByVehicleId: Map<string, string>;
}): DeterministicFallback {
  const eligible = args.candidates.filter((c) => c.eligible).slice(0, 5);
  if (eligible.length === 0) {
    return {
      summary:
        `AI unavailable — verified data: no vehicle can currently carry this ` +
        `${fmt(args.shipment.weightKg)} kg shipment within capacity and eligibility rules. ` +
        `Excluded vehicles and their reasons are listed below.`,
      suggestions: [
        {
          text: "Wait for a vehicle to finish its trip or return from maintenance, or split the shipment.",
          evidenceIds: ["E1"],
        },
      ],
    };
  }
  const best = eligible[0];
  const bestLabel = args.labelByVehicleId.get(best.vehicleId) ?? "the top vehicle";
  return {
    summary:
      `AI unavailable — verified data: ${eligible.length} vehicle(s) fit this ` +
      `${fmt(args.shipment.weightKg)} kg shipment. Best fit is ${bestLabel} ` +
      `(${best.type.replaceAll("_", " ")}, score ${best.score}/100) with ` +
      `${fmt(best.remainingAfterKg)} kg remaining after loading.`,
    suggestions: eligible.slice(0, 3).map((c, i) => ({
      text:
        `Consider ${args.labelByVehicleId.get(c.vehicleId) ?? "this vehicle"}: ` +
        `${fmt(c.remainingAfterKg)} kg remaining after loading (${c.utilizationAfterPct}% full)` +
        (c.mode === "existing-trip" ? ", added to its active trip." : ", free for a new trip."),
      evidenceIds: [`E${i + 2}`],
    })),
  };
}
