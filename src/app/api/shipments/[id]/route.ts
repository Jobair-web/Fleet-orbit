import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, forbidden, notFound, unprocessable } from "@/lib/errors";
import { requireUser, type CurrentUser } from "@/lib/session";
import { shipmentEditSchema } from "@/lib/validation";
import { serializeShipment } from "@/lib/serialize";
import { assertWeightEditFits } from "@/lib/assignment";
import { writeAudit } from "@/lib/events";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function loadVisible(id: string, user: CurrentUser) {
  const shipment = await prisma.shipment.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, name: true, email: true, phone: true } },
      createdBy: { select: { id: true, name: true, role: true } },
      tripShipment: {
        include: {
          trip: {
            include: {
              vehicle: true,
              driver: { include: { user: { select: { id: true, name: true, phone: true } } } },
              locationPings: { orderBy: { recordedAt: "desc" }, take: 1 },
            },
          },
        },
      },
      statusHistory: {
        orderBy: { createdAt: "asc" },
        include: { changedBy: { select: { name: true, role: true } } },
      },
      proofOfDelivery: true,
    },
  });
  if (!shipment) throw notFound("Shipment");
  const isStaff = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(user.role);
  const isOwner = user.id === shipment.customerId;
  const isDriver = shipment.tripShipment?.trip.driver.userId === user.id;
  if (!isStaff && !isOwner && !isDriver) throw forbidden("This shipment is not yours to view.");
  return shipment;
}

export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const shipment = await loadVisible(id, user);
  return NextResponse.json({ shipment: serializeShipment(shipment, user) });
});

/**
 * Edit a shipment. Dispatcher/Admin may edit until pickup; a customer may
 * edit their own while it is still REQUESTED. Weight/volume edits after
 * assignment re-run the capacity rule against the trip's vehicle.
 */
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(["ADMIN", "DISPATCHER", "CUSTOMER"]);
  const { id } = await ctx.params;
  const body = shipmentEditSchema.parse(await req.json());
  const existing = await prisma.shipment.findUnique({ where: { id } });
  if (!existing) throw notFound("Shipment");

  if (user.role === "CUSTOMER") {
    if (existing.customerId !== user.id) throw forbidden("This shipment is not yours.");
    if (existing.status !== "REQUESTED")
      throw unprocessable("You can only edit a shipment while it is still a pending request. Contact dispatch for changes.");
  } else if (["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "RETURNED"].includes(existing.status)) {
    throw unprocessable(`Shipment is ${existing.status}; its details can no longer be edited.`);
  }

  const newWeight = body.weightKg ?? existing.weightKg;
  const newVolume = body.volumeM3 !== undefined ? body.volumeM3 : existing.volumeM3;

  const updated = await prisma.$transaction(async (tx) => {
    // Capacity rule on weight edit after assignment (locked, 422 on breach).
    if (body.weightKg !== undefined || body.volumeM3 !== undefined) {
      await assertWeightEditFits(tx, id, newWeight, newVolume ?? null);
    }
    const shipment = await tx.shipment.update({
      where: { id },
      data: {
        pickupAddress: body.pickupAddress,
        pickupLat: body.pickupLat,
        pickupLng: body.pickupLng,
        pickupContactName: body.pickupContactName,
        pickupContactPhone: body.pickupContactPhone,
        dropoffAddress: body.dropoffAddress,
        dropoffLat: body.dropoffLat,
        dropoffLng: body.dropoffLng,
        dropoffContactName: body.dropoffContactName,
        dropoffContactPhone: body.dropoffContactPhone,
        description: body.description,
        weightKg: body.weightKg,
        volumeM3: body.volumeM3 === undefined ? undefined : body.volumeM3,
        priority: body.priority,
        scheduledPickupAt: body.scheduledPickupAt,
        expectedDeliveryAt: body.expectedDeliveryAt === undefined ? undefined : body.expectedDeliveryAt,
        notes: body.notes === undefined ? undefined : body.notes,
      },
    });
    await writeAudit(tx, user.id, "shipment.updated", "Shipment", id, {
      trackingCode: existing.trackingCode,
      weightKg: { from: existing.weightKg, to: shipment.weightKg },
    });
    return shipment;
  });
  return NextResponse.json({ shipment: serializeShipment(updated, user) });
});
