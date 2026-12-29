import type { ShipmentStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { canTransition, STATUS_LABELS } from "./lifecycle";
import { recordStatusChange, writeAudit, notify } from "./events";
import { forbidden, notFound, unprocessable } from "./errors";
import { distanceKm } from "./utils";
import type { Actor } from "./assignment";

const TERMINAL: ShipmentStatus[] = ["DELIVERED", "CANCELLED", "RETURNED"];

/**
 * Server-validated shipment status changes (everything except DELIVERED,
 * which must go through proof of delivery, and ASSIGNED, which must go
 * through the capacity-checked assignment service).
 */
export async function changeShipmentStatus(args: {
  actor: Actor;
  shipmentId: string;
  to: Exclude<ShipmentStatus, "DELIVERED" | "ASSIGNED" | "REQUESTED">;
  note?: string;
  lat?: number;
  lng?: number;
  reschedulePickupAt?: Date;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${args.shipmentId} FOR UPDATE`;
    const shipment = await tx.shipment.findUnique({
      where: { id: args.shipmentId },
      include: {
        tripShipment: {
          include: { trip: { include: { driver: { select: { userId: true } } } } },
        },
      },
    });
    if (!shipment) throw notFound("Shipment");
    const from = shipment.status;
    const { actor, to } = args;
    const isStaff = actor.role === "ADMIN" || actor.role === "DISPATCHER";
    const isOwner = actor.id === shipment.customerId;
    const isAssignedDriver =
      actor.role === "DRIVER" && shipment.tripShipment?.trip.driver.userId === actor.id;

    if (!canTransition(from, to)) {
      throw unprocessable(
        `Shipment ${shipment.trackingCode} cannot move from ${STATUS_LABELS[from]} to ${STATUS_LABELS[to]}. Statuses cannot be skipped.`,
      );
    }

    // ---- who may do what -------------------------------------------------
    if (to === "CONFIRMED" && from === "REQUESTED" && !isStaff)
      throw forbidden("Only a dispatcher or admin can confirm a customer request.");
    if (to === "CONFIRMED" && from === "FAILED_DELIVERY" && !isStaff)
      throw forbidden("Only a dispatcher or admin can reschedule a failed delivery.");
    if (to === "CONFIRMED" && from === "ASSIGNED")
      throw unprocessable("Use unassign on the trip to send this shipment back to Confirmed.");
    if (to === "CANCELLED" && !isStaff && !isOwner)
      throw forbidden("You can only cancel your own shipment.");
    if (to === "CANCELLED" && actor.role === "CUSTOMER" && !["REQUESTED", "CONFIRMED", "ASSIGNED"].includes(from))
      throw unprocessable("This shipment has already been picked up and can no longer be cancelled.");
    if (["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "FAILED_DELIVERY"].includes(to) && !isAssignedDriver)
      throw forbidden("Only the assigned driver can update this shipment's delivery status.");
    if (to === "RETURNED" && !isStaff)
      throw forbidden("Only a dispatcher or admin can mark a shipment returned.");
    if (to === "FAILED_DELIVERY" && !args.note?.trim())
      throw unprocessable("Give a reason for the failed delivery (e.g. receiver unavailable).");
    if (to === "PICKED_UP" && shipment.tripShipment?.trip.status !== "STARTED")
      throw unprocessable("Start the trip first, then mark the shipment picked up.");

    // ---- side effects ----------------------------------------------------
    const data: Record<string, unknown> = { status: to };
    if (to === "CANCELLED") {
      data.cancelledAt = new Date();
      if (from === "REQUESTED" && isStaff) data.rejectReason = args.note ?? "Rejected by dispatcher";
      // Free the trip slot when cancelling before pickup.
      if (shipment.tripShipment && from === "ASSIGNED") {
        const tripId = shipment.tripShipment.tripId;
        await tx.tripShipment.delete({ where: { shipmentId: shipment.id } });
        const remaining = await tx.tripShipment.count({ where: { tripId } });
        const trip = await tx.trip.findUnique({ where: { id: tripId } });
        if (remaining === 0 && trip?.status === "PLANNED")
          await tx.trip.update({ where: { id: tripId }, data: { status: "CANCELLED" } });
      }
    }
    if (to === "FAILED_DELIVERY") data.failureReason = args.note;
    if (to === "CONFIRMED" && from === "FAILED_DELIVERY") {
      data.failureReason = null;
      if (args.reschedulePickupAt) data.scheduledPickupAt = args.reschedulePickupAt;
      // Reschedule = back to the pool; dispatcher assigns a fresh trip.
      if (shipment.tripShipment) {
        const tripId = shipment.tripShipment.tripId;
        await tx.tripShipment.delete({ where: { shipmentId: shipment.id } });
        const remaining = await tx.tripShipment.count({ where: { tripId } });
        const trip = await tx.trip.findUnique({ where: { id: tripId } });
        if (remaining === 0 && trip?.status === "STARTED")
          await completeTripInternal(tx, tripId, actor.id);
        else if (remaining === 0 && trip?.status === "PLANNED")
          await tx.trip.update({ where: { id: tripId }, data: { status: "CANCELLED" } });
      }
    }

    const updated = await tx.shipment.update({ where: { id: shipment.id }, data });
    await recordStatusChange(tx, {
      shipmentId: shipment.id,
      trackingCode: shipment.trackingCode,
      customerId: shipment.customerId,
      from,
      to,
      changedById: actor.id,
      note: args.note,
      lat: args.lat,
      lng: args.lng,
    });
    // Tell dispatchers about failures so they can reschedule/return.
    if (to === "FAILED_DELIVERY") {
      const dispatchers = await tx.user.findMany({
        where: { role: { in: ["DISPATCHER", "ADMIN"] }, isActive: true },
        select: { id: true },
      });
      for (const d of dispatchers) {
        await notify(
          tx,
          d.id,
          `Failed delivery: ${shipment.trackingCode}`,
          args.note ?? "Driver reported a failed delivery.",
          `/shipments/${shipment.id}`,
        );
      }
    }
    return updated;
  });
}

/** Proof of delivery — the only path to DELIVERED. */
export async function submitProofOfDelivery(args: {
  actor: Actor;
  shipmentId: string;
  recipientName: string;
  signatureUrl?: string | null;
  photoUrl?: string | null;
  pin?: string;
  note?: string | null;
  lat?: number | null;
  lng?: number | null;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${args.shipmentId} FOR UPDATE`;
    const shipment = await tx.shipment.findUnique({
      where: { id: args.shipmentId },
      include: {
        tripShipment: { include: { trip: { include: { driver: { select: { userId: true } } } } } },
        proofOfDelivery: true,
      },
    });
    if (!shipment) throw notFound("Shipment");
    if (shipment.proofOfDelivery)
      throw unprocessable(`Shipment ${shipment.trackingCode} already has a proof of delivery.`);
    const isAssignedDriver =
      args.actor.role === "DRIVER" &&
      shipment.tripShipment?.trip.driver.userId === args.actor.id;
    if (!isAssignedDriver && args.actor.role !== "ADMIN")
      throw forbidden("Only the assigned driver can submit proof of delivery.");
    if (shipment.status !== "OUT_FOR_DELIVERY") {
      throw unprocessable(
        `Shipment ${shipment.trackingCode} is ${STATUS_LABELS[shipment.status]}; it must be Out for delivery before proof of delivery. Statuses cannot be skipped.`,
      );
    }
    if (!args.signatureUrl && !args.photoUrl && !args.pin) {
      throw unprocessable("Provide at least one proof: recipient signature, delivery photo, or the delivery PIN.");
    }
    let otpVerified = false;
    if (args.pin) {
      if (!shipment.deliveryPin || args.pin !== shipment.deliveryPin)
        throw unprocessable("The delivery PIN does not match. Ask the receiver for the 4-digit PIN from their tracking page.");
      otpVerified = true;
    }

    const pod = await tx.proofOfDelivery.create({
      data: {
        shipmentId: shipment.id,
        recipientName: args.recipientName,
        signatureUrl: args.signatureUrl ?? undefined,
        photoUrl: args.photoUrl ?? undefined,
        otpVerified,
        note: args.note ?? undefined,
        lat: args.lat ?? undefined,
        lng: args.lng ?? undefined,
      },
    });
    await tx.shipment.update({
      where: { id: shipment.id },
      data: { status: "DELIVERED", deliveredAt: pod.deliveredAt },
    });
    await recordStatusChange(tx, {
      shipmentId: shipment.id,
      trackingCode: shipment.trackingCode,
      customerId: shipment.customerId,
      from: "OUT_FOR_DELIVERY",
      to: "DELIVERED",
      changedById: args.actor.id,
      note: `Delivered to ${args.recipientName}${otpVerified ? " (PIN verified)" : ""}.`,
      lat: args.lat,
      lng: args.lng,
    });

    // Auto-complete the trip when every shipment on it is terminal.
    const tripId = shipment.tripShipment?.tripId;
    if (tripId) {
      const siblings = await tx.tripShipment.findMany({
        where: { tripId },
        include: { shipment: { select: { status: true } } },
      });
      const allDone = siblings.every(
        (s) => TERMINAL.includes(s.shipment.status) || s.shipmentId === shipment.id,
      );
      const trip = await tx.trip.findUnique({ where: { id: tripId } });
      if (allDone && trip?.status === "STARTED") {
        await completeTripInternal(tx, tripId, args.actor.id);
      }
    }
    return pod;
  });
}

async function tripDistanceFromPings(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  tripId: string,
): Promise<number> {
  const pings = await tx.locationPing.findMany({
    where: { tripId },
    orderBy: { recordedAt: "asc" },
    select: { lat: true, lng: true },
  });
  let km = 0;
  for (let i = 1; i < pings.length; i++) km += distanceKm(pings[i - 1], pings[i]);
  return Math.round(km * 10) / 10;
}

async function completeTripInternal(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  tripId: string,
  actorId: string,
  endOdometer?: number,
) {
  const trip = await tx.trip.findUnique({
    where: { id: tripId },
    include: { vehicle: true, driver: true },
  });
  if (!trip || trip.status === "COMPLETED") return trip;
  const distance = await tripDistanceFromPings(tx, tripId);
  const finalOdometer =
    endOdometer ??
    (trip.startOdometer != null && distance > 0
      ? Math.round((trip.startOdometer + distance) * 10) / 10
      : trip.vehicle.odometerKm);
  const updated = await tx.trip.update({
    where: { id: tripId },
    data: {
      status: "COMPLETED",
      endedAt: new Date(),
      endOdometer: finalOdometer,
      distanceKm:
        trip.startOdometer != null
          ? Math.max(0, Math.round((finalOdometer - trip.startOdometer) * 10) / 10)
          : distance || null,
    },
  });
  // Free driver + vehicle (unless they were suspended / sent to maintenance).
  if (trip.driver.status === "ON_TRIP")
    await tx.driverProfile.update({ where: { id: trip.driverId }, data: { status: "AVAILABLE" } });
  await tx.vehicle.update({
    where: { id: trip.vehicleId },
    data: {
      odometerKm: Math.max(trip.vehicle.odometerKm, finalOdometer),
      ...(trip.vehicle.status === "ON_TRIP" ? { status: "AVAILABLE" as const } : {}),
    },
  });
  await writeAudit(tx, actorId, "trip.completed", "Trip", tripId, {
    tripCode: trip.tripCode,
    distanceKm: updated.distanceKm,
  });
  return updated;
}

export async function startTrip(args: { actor: Actor; tripId: string; startOdometer?: number }) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Trip" WHERE id = ${args.tripId} FOR UPDATE`;
    const trip = await tx.trip.findUnique({
      where: { id: args.tripId },
      include: { vehicle: true, driver: true, shipments: true },
    });
    if (!trip) throw notFound("Trip");
    const isDriver = args.actor.role === "DRIVER" && trip.driver.userId === args.actor.id;
    if (!isDriver && !["ADMIN", "DISPATCHER"].includes(args.actor.role))
      throw forbidden("Only the assigned driver (or a dispatcher) can start this trip.");
    if (trip.status !== "PLANNED")
      throw unprocessable(`Trip ${trip.tripCode} is ${trip.status}; only a planned trip can be started.`);
    if (trip.shipments.length === 0)
      throw unprocessable(`Trip ${trip.tripCode} has no shipments. Assign one before starting.`);
    if (trip.vehicle.status === "IN_MAINTENANCE" || trip.vehicle.status === "OUT_OF_SERVICE")
      throw unprocessable(`Vehicle ${trip.vehicle.plateNumber} is ${trip.vehicle.status.replaceAll("_", " ").toLowerCase()} and cannot start a trip.`);

    const updated = await tx.trip.update({
      where: { id: trip.id },
      data: {
        status: "STARTED",
        startedAt: new Date(),
        startOdometer: args.startOdometer ?? trip.vehicle.odometerKm,
      },
    });
    await tx.driverProfile.update({ where: { id: trip.driverId }, data: { status: "ON_TRIP" } });
    await tx.vehicle.update({ where: { id: trip.vehicleId }, data: { status: "ON_TRIP" } });
    await writeAudit(tx, args.actor.id, "trip.started", "Trip", trip.id, { tripCode: trip.tripCode });
    return updated;
  });
}

export async function completeTrip(args: { actor: Actor; tripId: string; endOdometer?: number }) {
  return prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: args.tripId },
      include: {
        driver: { select: { userId: true } },
        shipments: { include: { shipment: { select: { status: true, trackingCode: true } } } },
      },
    });
    if (!trip) throw notFound("Trip");
    const isDriver = args.actor.role === "DRIVER" && trip.driver.userId === args.actor.id;
    if (!isDriver && !["ADMIN", "DISPATCHER"].includes(args.actor.role))
      throw forbidden("Only the assigned driver (or a dispatcher) can complete this trip.");
    if (trip.status !== "STARTED")
      throw unprocessable(`Trip ${trip.tripCode} is ${trip.status}; only a started trip can be completed.`);
    const open = trip.shipments.filter(
      (s) => !TERMINAL.includes(s.shipment.status) && s.shipment.status !== "FAILED_DELIVERY",
    );
    if (open.length > 0) {
      throw unprocessable(
        `Trip ${trip.tripCode} still has open shipments: ${open.map((s) => s.shipment.trackingCode).join(", ")}. Deliver or fail them first.`,
      );
    }
    return completeTripInternal(tx, trip.id, args.actor.id, args.endOdometer);
  });
}

export async function cancelTrip(args: { actor: Actor; tripId: string; reason?: string }) {
  return prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: args.tripId },
      include: { shipments: { include: { shipment: true } } },
    });
    if (!trip) throw notFound("Trip");
    if (!["PLANNED", "STARTED"].includes(trip.status))
      throw unprocessable(`Trip ${trip.tripCode} is ${trip.status} and cannot be cancelled.`);
    const pickedUp = trip.shipments.filter((s) =>
      ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(s.shipment.status),
    );
    if (pickedUp.length > 0)
      throw unprocessable(
        `Trip ${trip.tripCode} has picked-up shipments (${pickedUp.map((s) => s.shipment.trackingCode).join(", ")}); it cannot be cancelled now.`,
      );
    for (const link of trip.shipments) {
      if (link.shipment.status === "ASSIGNED") {
        await tx.shipment.update({ where: { id: link.shipmentId }, data: { status: "CONFIRMED" } });
        await recordStatusChange(tx, {
          shipmentId: link.shipmentId,
          trackingCode: link.shipment.trackingCode,
          customerId: link.shipment.customerId,
          from: "ASSIGNED",
          to: "CONFIRMED",
          changedById: args.actor.id,
          note: `Trip ${trip.tripCode} cancelled${args.reason ? `: ${args.reason}` : ""}. Waiting for a new assignment.`,
        });
      }
    }
    await tx.tripShipment.deleteMany({ where: { tripId: trip.id } });
    const updated = await tx.trip.update({ where: { id: trip.id }, data: { status: "CANCELLED" } });
    await tx.driverProfile.updateMany({
      where: { id: trip.driverId, status: "ON_TRIP" },
      data: { status: "AVAILABLE" },
    });
    await tx.vehicle.updateMany({
      where: { id: trip.vehicleId, status: "ON_TRIP" },
      data: { status: "AVAILABLE" },
    });
    await writeAudit(tx, args.actor.id, "trip.cancelled", "Trip", trip.id, {
      tripCode: trip.tripCode,
      reason: args.reason ?? null,
    });
    return updated;
  });
}

export async function reorderStops(args: {
  actor: Actor;
  tripId: string;
  order: { shipmentId: string; stopOrder: number }[];
}) {
  return prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({ where: { id: args.tripId } });
    if (!trip) throw notFound("Trip");
    for (const item of args.order) {
      await tx.tripShipment.updateMany({
        where: { tripId: args.tripId, shipmentId: item.shipmentId },
        data: { stopOrder: item.stopOrder },
      });
    }
    await writeAudit(tx, args.actor.id, "trip.stops.reordered", "Trip", trip.id, {
      tripCode: trip.tripCode,
    });
    return { ok: true };
  });
}
