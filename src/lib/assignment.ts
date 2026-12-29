import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import {
  countsTowardLoad,
  driverBlockReason,
  evaluateCapacity,
  sumLoad,
  vehicleBlockReason,
} from "./capacity";
import { recordStatusChange, writeAudit } from "./events";
import { conflict, notFound, unprocessable } from "./errors";
import { generateTripCode } from "./utils";

type Tx = Prisma.TransactionClient;

export interface Actor {
  id: string;
  role: string;
}

/**
 * Trip assignment service — where the capacity rule is enforced for real.
 *
 * Every entry point runs inside a Prisma transaction and first takes
 * SELECT ... FOR UPDATE row locks (vehicle, then trip, then driver, then
 * shipment — always in that order to avoid deadlocks). A second dispatcher
 * assigning to the same vehicle at the same moment blocks on the lock, then
 * re-reads the load *after* the first transaction commits, so the vehicle
 * can never be overfilled by a race. Violations throw HTTP 422 with the
 * precise spec message.
 */

async function lockRow(tx: Tx, table: "Vehicle" | "Trip" | "DriverProfile" | "Shipment", id: string) {
  // Table name is from a fixed union above, never user input; id is bound.
  await tx.$queryRawUnsafe(`SELECT id FROM "${table}" WHERE id = $1 FOR UPDATE`, id);
}

export async function currentTripLoad(tx: Tx, tripId: string, excludeShipmentId?: string) {
  const rows = await tx.tripShipment.findMany({
    where: { tripId },
    include: { shipment: { select: { id: true, weightKg: true, volumeM3: true, status: true } } },
  });
  const active = rows
    .map((r) => r.shipment)
    .filter((s) => s.id !== excludeShipmentId && countsTowardLoad(s.status));
  return sumLoad(active);
}

async function assertNoOverlap(
  tx: Tx,
  args: { driverId?: string; vehicleId?: string; excludeTripId?: string },
) {
  const active = await tx.trip.findFirst({
    where: {
      status: { in: ["PLANNED", "STARTED"] },
      ...(args.excludeTripId ? { id: { not: args.excludeTripId } } : {}),
      OR: [
        ...(args.driverId ? [{ driverId: args.driverId }] : []),
        ...(args.vehicleId ? [{ vehicleId: args.vehicleId }] : []),
      ],
    },
    include: {
      driver: { include: { user: { select: { name: true } } } },
      vehicle: { select: { plateNumber: true } },
    },
  });
  if (!active) return;
  if (args.driverId && active.driverId === args.driverId) {
    throw unprocessable(
      `Driver ${active.driver.user.name} already has an active trip (${active.tripCode}). Finish or cancel it before assigning another.`,
    );
  }
  throw unprocessable(
    `Vehicle ${active.vehicle.plateNumber} already has an active trip (${active.tripCode}). Finish or cancel it before assigning another.`,
  );
}

async function loadVehicleAndDriver(tx: Tx, vehicleId: string, driverId: string) {
  const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId } });
  if (!vehicle) throw notFound("Vehicle");
  const driver = await tx.driverProfile.findUnique({
    where: { id: driverId },
    include: { user: { select: { name: true, isActive: true } } },
  });
  if (!driver) throw notFound("Driver");
  return { vehicle, driver };
}

function assertEligible(
  vehicle: Awaited<ReturnType<typeof loadVehicleAndDriver>>["vehicle"],
  driver: Awaited<ReturnType<typeof loadVehicleAndDriver>>["driver"],
  opts: { allowDriverOnTrip?: boolean } = {},
) {
  const vReason = vehicleBlockReason(vehicle);
  if (vReason) throw unprocessable(vReason);
  const dReason = driverBlockReason(
    {
      name: driver.user.name,
      status: driver.status,
      isArchived: driver.isArchived,
      licenseExpiry: driver.licenseExpiry,
      userIsActive: driver.user.isActive,
    },
    new Date(),
    { allowOnTrip: opts.allowDriverOnTrip },
  );
  if (dReason) throw unprocessable(dReason);
}

async function markAssigned(
  tx: Tx,
  actor: Actor,
  shipment: { id: string; trackingCode: string; customerId: string; status: string },
  tripCode: string,
  vehiclePlate: string,
  driverName: string,
) {
  await tx.shipment.update({
    where: { id: shipment.id },
    data: { status: "ASSIGNED", failureReason: null },
  });
  await recordStatusChange(tx, {
    shipmentId: shipment.id,
    trackingCode: shipment.trackingCode,
    customerId: shipment.customerId,
    from: shipment.status as never,
    to: "ASSIGNED",
    changedById: actor.id,
    note: `Assigned to trip ${tripCode} · vehicle ${vehiclePlate} · driver ${driverName}`,
  });
}

/** Create a new trip for one shipment (capacity-checked, locked). */
export async function createTripAndAssign(args: {
  actor: Actor;
  shipmentId: string;
  driverId: string;
  vehicleId: string;
  plannedStartAt?: Date;
}) {
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, "Vehicle", args.vehicleId);
    await lockRow(tx, "DriverProfile", args.driverId);
    await lockRow(tx, "Shipment", args.shipmentId);

    const shipment = await tx.shipment.findUnique({
      where: { id: args.shipmentId },
      include: { tripShipment: true },
    });
    if (!shipment) throw notFound("Shipment");
    if (shipment.tripShipment)
      throw conflict(`Shipment ${shipment.trackingCode} is already on a trip. Unassign it first.`);
    if (!["CONFIRMED", "FAILED_DELIVERY"].includes(shipment.status)) {
      throw unprocessable(
        `Shipment ${shipment.trackingCode} is ${shipment.status}; only CONFIRMED shipments can be assigned. Confirm it first.`,
      );
    }

    const { vehicle, driver } = await loadVehicleAndDriver(tx, args.vehicleId, args.driverId);
    assertEligible(vehicle, driver);
    await assertNoOverlap(tx, { driverId: driver.id, vehicleId: vehicle.id });

    const capacity = evaluateCapacity(
      vehicle,
      { weightKg: 0, volumeM3: 0 },
      { weightKg: shipment.weightKg, volumeM3: shipment.volumeM3 ?? 0 },
    );
    if (!capacity.ok) throw unprocessable(capacity.message, capacity);

    const trip = await tx.trip.create({
      data: {
        tripCode: generateTripCode(),
        driverId: driver.id,
        vehicleId: vehicle.id,
        plannedStartAt: args.plannedStartAt ?? shipment.scheduledPickupAt,
        shipments: { create: { shipmentId: shipment.id, stopOrder: 1 } },
      },
      include: { vehicle: true, driver: { include: { user: true } }, shipments: { include: { shipment: true } } },
    });
    await markAssigned(tx, args.actor, shipment, trip.tripCode, vehicle.plateNumber, driver.user.name);
    await writeAudit(tx, args.actor.id, "trip.created", "Trip", trip.id, {
      tripCode: trip.tripCode,
      shipment: shipment.trackingCode,
      vehicle: vehicle.plateNumber,
      driver: driver.user.name,
      loadKg: shipment.weightKg,
      capacityKg: vehicle.maxLoadKg,
    });
    return trip;
  });
}

/** Add another shipment to an existing trip (capacity-checked, locked). */
export async function addShipmentToTrip(args: {
  actor: Actor;
  tripId: string;
  shipmentId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const tripRef = await tx.trip.findUnique({ where: { id: args.tripId }, select: { vehicleId: true, driverId: true } });
    if (!tripRef) throw notFound("Trip");
    await lockRow(tx, "Vehicle", tripRef.vehicleId);
    await lockRow(tx, "Trip", args.tripId);
    await lockRow(tx, "DriverProfile", tripRef.driverId);
    await lockRow(tx, "Shipment", args.shipmentId);

    const trip = await tx.trip.findUnique({
      where: { id: args.tripId },
      include: { shipments: true },
    });
    if (!trip) throw notFound("Trip");
    if (!["PLANNED", "STARTED"].includes(trip.status))
      throw unprocessable(`Trip ${trip.tripCode} is ${trip.status}; shipments can no longer be added.`);

    const shipment = await tx.shipment.findUnique({
      where: { id: args.shipmentId },
      include: { tripShipment: true },
    });
    if (!shipment) throw notFound("Shipment");
    if (shipment.tripShipment)
      throw conflict(`Shipment ${shipment.trackingCode} is already on a trip. Unassign it first.`);
    if (!["CONFIRMED", "FAILED_DELIVERY"].includes(shipment.status))
      throw unprocessable(
        `Shipment ${shipment.trackingCode} is ${shipment.status}; only CONFIRMED shipments can be assigned.`,
      );

    const { vehicle, driver } = await loadVehicleAndDriver(tx, trip.vehicleId, trip.driverId);
    assertEligible(vehicle, driver, { allowDriverOnTrip: trip.status === "STARTED" });

    const current = await currentTripLoad(tx, trip.id);
    const capacity = evaluateCapacity(vehicle, current, {
      weightKg: shipment.weightKg,
      volumeM3: shipment.volumeM3 ?? 0,
    });
    if (!capacity.ok) throw unprocessable(capacity.message, capacity);

    const stopOrder = Math.max(0, ...trip.shipments.map((s) => s.stopOrder)) + 1;
    await tx.tripShipment.create({
      data: { tripId: trip.id, shipmentId: shipment.id, stopOrder },
    });
    await markAssigned(tx, args.actor, shipment, trip.tripCode, vehicle.plateNumber, driver.user.name);
    await writeAudit(tx, args.actor.id, "trip.shipment.added", "Trip", trip.id, {
      tripCode: trip.tripCode,
      shipment: shipment.trackingCode,
      loadKg: capacity.totalWeightKg,
      capacityKg: vehicle.maxLoadKg,
    });
    return { tripId: trip.id, tripCode: trip.tripCode, capacity };
  });
}

/** Remove a not-yet-picked-up shipment from its trip (back to CONFIRMED). */
export async function removeShipmentFromTrip(args: {
  actor: Actor;
  tripId: string;
  shipmentId: string;
}) {
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, "Trip", args.tripId);
    await lockRow(tx, "Shipment", args.shipmentId);
    const link = await tx.tripShipment.findUnique({
      where: { shipmentId: args.shipmentId },
      include: { shipment: true, trip: true },
    });
    if (!link || link.tripId !== args.tripId) throw notFound("Trip shipment");
    if (link.shipment.status !== "ASSIGNED") {
      throw unprocessable(
        `Shipment ${link.shipment.trackingCode} is ${link.shipment.status}; only ASSIGNED (not picked up) shipments can be unassigned.`,
      );
    }
    await tx.tripShipment.delete({ where: { id: link.id } });
    await tx.shipment.update({ where: { id: link.shipmentId }, data: { status: "CONFIRMED" } });
    await recordStatusChange(tx, {
      shipmentId: link.shipmentId,
      trackingCode: link.shipment.trackingCode,
      customerId: link.shipment.customerId,
      from: "ASSIGNED",
      to: "CONFIRMED",
      changedById: args.actor.id,
      note: `Unassigned from trip ${link.trip.tripCode}; waiting for a new assignment.`,
    });
    // An empty planned trip is cancelled so driver/vehicle free up.
    const remaining = await tx.tripShipment.count({ where: { tripId: args.tripId } });
    if (remaining === 0 && link.trip.status === "PLANNED") {
      await tx.trip.update({ where: { id: args.tripId }, data: { status: "CANCELLED" } });
    }
    return { ok: true };
  });
}

/** Swap the vehicle on a trip — whole current load must fit the new vehicle. */
export async function swapTripVehicle(args: { actor: Actor; tripId: string; vehicleId: string }) {
  return prisma.$transaction(async (tx) => {
    const tripRef = await tx.trip.findUnique({ where: { id: args.tripId }, select: { vehicleId: true } });
    if (!tripRef) throw notFound("Trip");
    // Lock both vehicles in id order to avoid deadlocks between two swaps.
    for (const id of [tripRef.vehicleId, args.vehicleId].sort()) await lockRow(tx, "Vehicle", id);
    await lockRow(tx, "Trip", args.tripId);

    const trip = await tx.trip.findUnique({ where: { id: args.tripId } });
    if (!trip) throw notFound("Trip");
    if (!["PLANNED", "STARTED"].includes(trip.status))
      throw unprocessable(`Trip ${trip.tripCode} is ${trip.status}; its vehicle can no longer be changed.`);

    const vehicle = await tx.vehicle.findUnique({ where: { id: args.vehicleId } });
    if (!vehicle) throw notFound("Vehicle");
    const vReason = vehicleBlockReason(vehicle);
    if (vReason) throw unprocessable(vReason);
    await assertNoOverlap(tx, { vehicleId: vehicle.id, excludeTripId: trip.id });

    const load = await currentTripLoad(tx, trip.id);
    const capacity = evaluateCapacity(
      vehicle,
      { weightKg: 0, volumeM3: 0 },
      load,
      "this trip's load",
    );
    if (!capacity.ok) throw unprocessable(capacity.message, capacity);

    const oldVehicle = await tx.vehicle.findUnique({ where: { id: trip.vehicleId } });
    await tx.trip.update({ where: { id: trip.id }, data: { vehicleId: vehicle.id } });
    if (trip.status === "STARTED") {
      if (oldVehicle?.status === "ON_TRIP")
        await tx.vehicle.update({ where: { id: oldVehicle.id }, data: { status: "AVAILABLE" } });
      await tx.vehicle.update({ where: { id: vehicle.id }, data: { status: "ON_TRIP" } });
    }
    await writeAudit(tx, args.actor.id, "trip.vehicle.swapped", "Trip", trip.id, {
      tripCode: trip.tripCode,
      from: oldVehicle?.plateNumber,
      to: vehicle.plateNumber,
      loadKg: load.weightKg,
      capacityKg: vehicle.maxLoadKg,
    });
    return { ok: true, capacity };
  });
}

/** Swap the driver on a trip (eligibility + overlap checked). */
export async function swapTripDriver(args: { actor: Actor; tripId: string; driverId: string }) {
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, "Trip", args.tripId);
    await lockRow(tx, "DriverProfile", args.driverId);
    const trip = await tx.trip.findUnique({
      where: { id: args.tripId },
      include: { driver: { include: { user: true } } },
    });
    if (!trip) throw notFound("Trip");
    if (!["PLANNED", "STARTED"].includes(trip.status))
      throw unprocessable(`Trip ${trip.tripCode} is ${trip.status}; its driver can no longer be changed.`);

    const driver = await tx.driverProfile.findUnique({
      where: { id: args.driverId },
      include: { user: { select: { name: true, isActive: true } } },
    });
    if (!driver) throw notFound("Driver");
    const dReason = driverBlockReason({
      name: driver.user.name,
      status: driver.status,
      isArchived: driver.isArchived,
      licenseExpiry: driver.licenseExpiry,
      userIsActive: driver.user.isActive,
    });
    if (dReason) throw unprocessable(dReason);
    await assertNoOverlap(tx, { driverId: driver.id, excludeTripId: trip.id });

    await tx.trip.update({ where: { id: trip.id }, data: { driverId: driver.id } });
    if (trip.status === "STARTED") {
      await tx.driverProfile.update({ where: { id: trip.driverId }, data: { status: "AVAILABLE" } });
      await tx.driverProfile.update({ where: { id: driver.id }, data: { status: "ON_TRIP" } });
    }
    await writeAudit(tx, args.actor.id, "trip.driver.swapped", "Trip", trip.id, {
      tripCode: trip.tripCode,
      from: trip.driver.user.name,
      to: driver.user.name,
    });
    return { ok: true };
  });
}

/**
 * Guard for editing a shipment's weight/volume after assignment: the new
 * weight plus the rest of the trip load must still fit the vehicle.
 * Call inside the same transaction as the shipment update.
 */
export async function assertWeightEditFits(
  tx: Tx,
  shipmentId: string,
  newWeightKg: number,
  newVolumeM3: number | null,
) {
  const link = await tx.tripShipment.findUnique({
    where: { shipmentId },
    include: { trip: { select: { id: true, vehicleId: true, status: true } }, shipment: true },
  });
  if (!link || !["PLANNED", "STARTED"].includes(link.trip.status)) return;
  if (!countsTowardLoad(link.shipment.status)) return;
  await lockRow(tx, "Vehicle", link.trip.vehicleId);
  await lockRow(tx, "Trip", link.trip.id);
  const vehicle = await tx.vehicle.findUnique({ where: { id: link.trip.vehicleId } });
  if (!vehicle) return;
  const others = await currentTripLoad(tx, link.trip.id, shipmentId);
  const capacity = evaluateCapacity(vehicle, others, {
    weightKg: newWeightKg,
    volumeM3: newVolumeM3 ?? 0,
  });
  if (!capacity.ok) throw unprocessable(capacity.message, capacity);
}
