import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handle, conflict, notFound, unprocessable } from "@/lib/errors";
import { requireUser, FLEET_ROLES } from "@/lib/session";
import { vehicleSchema } from "@/lib/validation";
import { writeAudit } from "@/lib/events";
import { countsTowardLoad, sumLoad } from "@/lib/capacity";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  await requireUser(["ADMIN", "DISPATCHER", "FLEET_MANAGER"]);
  const { id } = await ctx.params;
  const vehicle = await prisma.vehicle.findUnique({
    where: { id },
    include: {
      maintenanceRecords: { orderBy: { scheduledDate: "desc" }, take: 20 },
      trips: {
        orderBy: { plannedStartAt: "desc" },
        take: 10,
        include: { driver: { include: { user: { select: { name: true } } } }, _count: { select: { shipments: true } } },
      },
    },
  });
  if (!vehicle) throw notFound("Vehicle");
  return NextResponse.json({ vehicle });
});

export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(FLEET_ROLES);
  const { id } = await ctx.params;
  const body = vehicleSchema.partial().extend({ isArchived: z.boolean().optional() }).parse(await req.json());
  const existing = await prisma.vehicle.findUnique({ where: { id } });
  if (!existing) throw notFound("Vehicle");
  if (body.plateNumber && body.plateNumber !== existing.plateNumber) {
    const clash = await prisma.vehicle.findUnique({ where: { plateNumber: body.plateNumber } });
    if (clash) throw conflict(`Vehicle ${body.plateNumber} already exists.`);
  }
  // Shrinking capacity below the load already on an active trip is the same
  // capacity violation as overloading — block it.
  if (body.maxLoadKg !== undefined && body.maxLoadKg < existing.maxLoadKg) {
    const activeTrip = await prisma.trip.findFirst({
      where: { vehicleId: id, status: { in: ["PLANNED", "STARTED"] } },
      include: { shipments: { include: { shipment: { select: { weightKg: true, volumeM3: true, status: true } } } } },
    });
    if (activeTrip) {
      const load = sumLoad(
        activeTrip.shipments.map((s) => s.shipment).filter((s) => countsTowardLoad(s.status)),
      );
      if (load.weightKg > body.maxLoadKg) {
        throw unprocessable(
          `Vehicle ${existing.plateNumber} is carrying ${load.weightKg} kg on trip ${activeTrip.tripCode}; capacity cannot be reduced to ${body.maxLoadKg} kg. Over by ${load.weightKg - body.maxLoadKg} kg.`,
        );
      }
    }
  }
  const vehicle = await prisma.$transaction(async (tx) => {
    const updated = await tx.vehicle.update({
      where: { id },
      data: {
        plateNumber: body.plateNumber,
        type: body.type,
        make: body.make,
        model: body.model,
        year: body.year,
        maxLoadKg: body.maxLoadKg,
        maxVolumeM3: body.maxVolumeM3 === undefined ? undefined : body.maxVolumeM3,
        fuelType: body.fuelType,
        odometerKm: body.odometerKm,
        status: body.status,
        insuranceExpiry: body.insuranceExpiry,
        registrationExpiry: body.registrationExpiry,
        isArchived: body.isArchived,
      },
    });
    await writeAudit(tx, user.id, "vehicle.updated", "Vehicle", id, {
      plateNumber: updated.plateNumber,
      status: updated.status,
      isArchived: updated.isArchived,
    });
    return updated;
  });
  return NextResponse.json({ vehicle });
});

/** Soft-delete: archive (history is preserved). */
export const DELETE = handle(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(FLEET_ROLES);
  const { id } = await ctx.params;
  const existing = await prisma.vehicle.findUnique({ where: { id } });
  if (!existing) throw notFound("Vehicle");
  const active = await prisma.trip.count({
    where: { vehicleId: id, status: { in: ["PLANNED", "STARTED"] } },
  });
  if (active > 0)
    throw unprocessable(`Vehicle ${existing.plateNumber} has an active trip and cannot be archived yet.`);
  const vehicle = await prisma.vehicle.update({ where: { id }, data: { isArchived: true } });
  await writeAudit(prisma, user.id, "vehicle.archived", "Vehicle", id, {
    plateNumber: existing.plateNumber,
  });
  return NextResponse.json({ vehicle });
});
