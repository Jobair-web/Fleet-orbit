/**
 * THE CRITICAL RULE — a vehicle must never be loaded beyond its capacity.
 *
 * This module is the pure, shared domain logic. The transactional service in
 * `assignment.ts` calls these functions inside a Prisma transaction after
 * taking SELECT ... FOR UPDATE row locks on the vehicle/trip rows, so two
 * dispatchers assigning at the same moment cannot both pass the check.
 * The UI imports the same functions for the live capacity bar, but the
 * server check is the one that counts.
 */

export interface VehicleCapacity {
  plateNumber: string;
  maxLoadKg: number;
  maxVolumeM3: number | null;
}

export interface LoadTotals {
  weightKg: number;
  volumeM3: number;
}

export interface CapacityResult {
  ok: boolean;
  /** Precise, user-facing rejection message (empty when ok). */
  message: string;
  currentWeightKg: number;
  addingWeightKg: number;
  totalWeightKg: number;
  maxLoadKg: number;
  remainingKg: number;
  overByKg: number;
  currentVolumeM3: number;
  addingVolumeM3: number;
  totalVolumeM3: number;
  maxVolumeM3: number | null;
  overByM3: number;
}

const fmt = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Sum the active load of a set of shipments (caller filters out Delivered/Cancelled/Returned). */
export function sumLoad(
  shipments: { weightKg: number; volumeM3: number | null }[],
): LoadTotals {
  return shipments.reduce<LoadTotals>(
    (acc, s) => ({
      weightKg: acc.weightKg + s.weightKg,
      volumeM3: acc.volumeM3 + (s.volumeM3 ?? 0),
    }),
    { weightKg: 0, volumeM3: 0 },
  );
}

/**
 * Can `adding` be loaded onto a vehicle that already carries `current`?
 * Exact fit (total == max) is allowed; 1 kg over is rejected.
 */
export function evaluateCapacity(
  vehicle: VehicleCapacity,
  current: LoadTotals,
  adding: LoadTotals,
  subjectLabel = "this shipment",
): CapacityResult {
  const totalWeightKg = current.weightKg + adding.weightKg;
  const totalVolumeM3 = current.volumeM3 + adding.volumeM3;
  const overByKg = Math.max(0, totalWeightKg - vehicle.maxLoadKg);
  const overByM3 =
    vehicle.maxVolumeM3 == null
      ? 0
      : Math.max(0, totalVolumeM3 - vehicle.maxVolumeM3);

  let message = "";
  if (overByKg > 0) {
    message =
      `Vehicle ${vehicle.plateNumber} can carry ${fmt(vehicle.maxLoadKg)} kg. ` +
      `Current load ${fmt(current.weightKg)} kg + ${subjectLabel} ${fmt(adding.weightKg)} kg ` +
      `= ${fmt(totalWeightKg)} kg. Over by ${fmt(overByKg)} kg.`;
  } else if (overByM3 > 0 && vehicle.maxVolumeM3 != null) {
    message =
      `Vehicle ${vehicle.plateNumber} can carry ${fmt(vehicle.maxVolumeM3)} m³. ` +
      `Current volume ${fmt(current.volumeM3)} m³ + ${subjectLabel} ${fmt(adding.volumeM3)} m³ ` +
      `= ${fmt(totalVolumeM3)} m³. Over by ${fmt(overByM3)} m³.`;
  }

  return {
    ok: overByKg === 0 && overByM3 === 0,
    message,
    currentWeightKg: current.weightKg,
    addingWeightKg: adding.weightKg,
    totalWeightKg,
    maxLoadKg: vehicle.maxLoadKg,
    remainingKg: vehicle.maxLoadKg - totalWeightKg,
    overByKg,
    currentVolumeM3: current.volumeM3,
    addingVolumeM3: adding.volumeM3,
    totalVolumeM3,
    maxVolumeM3: vehicle.maxVolumeM3,
    overByM3,
  };
}

// ---------------------------------------------------------------- eligibility

export interface VehicleEligibilityInput {
  plateNumber: string;
  status: string; // VehicleStatus
  isArchived: boolean;
  insuranceExpiry: Date;
  registrationExpiry: Date;
}

export interface DriverEligibilityInput {
  name: string;
  status: string; // DriverStatus
  isArchived: boolean;
  licenseExpiry: Date;
  userIsActive: boolean;
}

/** Returns a blocking reason, or null when the vehicle may be assigned. */
export function vehicleBlockReason(
  v: VehicleEligibilityInput,
  now: Date = new Date(),
): string | null {
  if (v.isArchived) return `Vehicle ${v.plateNumber} is archived and cannot be assigned.`;
  if (v.status === "IN_MAINTENANCE")
    return `Vehicle ${v.plateNumber} is in maintenance and cannot be assigned.`;
  if (v.status === "OUT_OF_SERVICE")
    return `Vehicle ${v.plateNumber} is out of service and cannot be assigned.`;
  if (v.insuranceExpiry.getTime() < now.getTime())
    return `Vehicle ${v.plateNumber} has expired insurance (${v.insuranceExpiry.toISOString().slice(0, 10)}) and cannot be assigned.`;
  if (v.registrationExpiry.getTime() < now.getTime())
    return `Vehicle ${v.plateNumber} has expired registration (${v.registrationExpiry.toISOString().slice(0, 10)}) and cannot be assigned.`;
  return null;
}

/**
 * Returns a blocking reason, or null when the driver may take a new trip.
 * `allowOnTrip` is used when adding a shipment to the driver's own active
 * trip (the driver is legitimately ON_TRIP for that same trip).
 */
export function driverBlockReason(
  d: DriverEligibilityInput,
  now: Date = new Date(),
  opts: { allowOnTrip?: boolean } = {},
): string | null {
  if (!d.userIsActive) return `Driver ${d.name}'s account is deactivated.`;
  if (d.isArchived) return `Driver ${d.name} is archived and cannot be assigned.`;
  if (d.status === "SUSPENDED") return `Driver ${d.name} is suspended and cannot be assigned.`;
  if (d.status === "OFF_DUTY") return `Driver ${d.name} is off duty and cannot be assigned.`;
  if (d.status === "ON_TRIP" && !opts.allowOnTrip)
    return `Driver ${d.name} is already on a trip.`;
  if (d.licenseExpiry.getTime() < now.getTime())
    return `Driver ${d.name}'s driving license expired on ${d.licenseExpiry.toISOString().slice(0, 10)}.`;
  return null;
}

/** Statuses whose weight no longer counts against the vehicle. */
export const LOAD_FREE_STATUSES = ["DELIVERED", "CANCELLED", "RETURNED"] as const;

export function countsTowardLoad(status: string): boolean {
  return !(LOAD_FREE_STATUSES as readonly string[]).includes(status);
}
