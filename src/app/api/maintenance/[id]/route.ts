import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, notFound } from "@/lib/errors";
import { requireUser, FLEET_ROLES } from "@/lib/session";
import { maintenanceEditSchema } from "@/lib/validation";
import { writeAudit } from "@/lib/events";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/**
 * Update a maintenance record. Starting work puts the vehicle
 * IN_MAINTENANCE (blocked from assignment); completing it returns the
 * vehicle to AVAILABLE when no other in-progress work remains.
 */
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(FLEET_ROLES);
  const { id } = await ctx.params;
  const body = maintenanceEditSchema.parse(await req.json());
  const existing = await prisma.maintenanceRecord.findUnique({
    where: { id },
    include: { vehicle: true },
  });
  if (!existing) throw notFound("Maintenance record");

  const record = await prisma.$transaction(async (tx) => {
    const updated = await tx.maintenanceRecord.update({
      where: { id },
      data: {
        type: body.type,
        description: body.description,
        scheduledDate: body.scheduledDate,
        status: body.status,
        cost: body.cost,
        odometerAtService: body.odometerAtService === undefined ? undefined : body.odometerAtService,
        nextServiceKm: body.nextServiceKm === undefined ? undefined : body.nextServiceKm,
        nextServiceDate: body.nextServiceDate === undefined ? undefined : body.nextServiceDate,
        vendor: body.vendor === undefined ? undefined : body.vendor,
        completedDate:
          body.completedDate !== undefined
            ? body.completedDate
            : body.status === "COMPLETED" && existing.status !== "COMPLETED"
              ? new Date()
              : undefined,
      },
      include: { vehicle: { select: { id: true, plateNumber: true, status: true, odometerKm: true } } },
    });

    if (body.status === "IN_PROGRESS" && existing.vehicle.status === "AVAILABLE") {
      await tx.vehicle.update({
        where: { id: existing.vehicleId },
        data: { status: "IN_MAINTENANCE" },
      });
    }
    if (
      (body.status === "COMPLETED" || body.status === "CANCELLED") &&
      existing.vehicle.status === "IN_MAINTENANCE"
    ) {
      const otherOpen = await tx.maintenanceRecord.count({
        where: { vehicleId: existing.vehicleId, status: "IN_PROGRESS", id: { not: id } },
      });
      if (otherOpen === 0) {
        await tx.vehicle.update({
          where: { id: existing.vehicleId },
          data: { status: "AVAILABLE" },
        });
      }
    }
    await writeAudit(tx, user.id, "maintenance.updated", "MaintenanceRecord", id, {
      vehicle: existing.vehicle.plateNumber,
      status: { from: existing.status, to: updated.status },
      cost: updated.cost,
    });
    return updated;
  });
  return NextResponse.json({ record });
});
