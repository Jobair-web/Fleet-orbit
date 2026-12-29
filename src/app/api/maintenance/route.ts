import { NextResponse, type NextRequest } from "next/server";
import type { MaintenanceStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handle, notFound } from "@/lib/errors";
import { requireUser, FLEET_ROLES } from "@/lib/session";
import { maintenanceSchema } from "@/lib/validation";
import { pageResult, paginationParams } from "@/lib/utils";
import { writeAudit, notify } from "@/lib/events";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  await requireUser(["ADMIN", "FLEET_MANAGER", "DISPATCHER"]);
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url, 50);
  const where: Prisma.MaintenanceRecordWhereInput = {};
  const status = url.searchParams.get("status");
  if (status && ["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(status))
    where.status = status as MaintenanceStatus;
  const vehicleId = url.searchParams.get("vehicleId");
  if (vehicleId) where.vehicleId = vehicleId;
  const [items, total] = await Promise.all([
    prisma.maintenanceRecord.findMany({
      where,
      orderBy: { scheduledDate: "asc" },
      skip,
      take,
      include: {
        vehicle: { select: { id: true, plateNumber: true, type: true, status: true, odometerKm: true } },
        createdBy: { select: { name: true } },
      },
    }),
    prisma.maintenanceRecord.count({ where }),
  ]);
  const now = Date.now();
  const enriched = items.map((m) => ({
    ...m,
    overdue:
      (m.status === "SCHEDULED" || m.status === "IN_PROGRESS") &&
      (m.scheduledDate.getTime() < now ||
        (m.nextServiceKm != null && m.vehicle.odometerKm >= m.nextServiceKm)),
    dueSoon:
      m.status === "SCHEDULED" &&
      m.scheduledDate.getTime() >= now &&
      m.scheduledDate.getTime() < now + 7 * 86400000,
  }));
  return NextResponse.json(pageResult(enriched, total, page, pageSize));
});

/** Schedule maintenance. IN_PROGRESS immediately blocks the vehicle from
 *  assignment (vehicle status → IN_MAINTENANCE). */
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(FLEET_ROLES);
  const body = maintenanceSchema.parse(await req.json());
  const vehicle = await prisma.vehicle.findUnique({ where: { id: body.vehicleId } });
  if (!vehicle) throw notFound("Vehicle");
  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.maintenanceRecord.create({
      data: {
        vehicleId: body.vehicleId,
        type: body.type,
        description: body.description,
        scheduledDate: body.scheduledDate,
        status: body.status,
        cost: body.cost,
        odometerAtService: body.odometerAtService ?? undefined,
        nextServiceKm: body.nextServiceKm ?? undefined,
        nextServiceDate: body.nextServiceDate ?? undefined,
        vendor: body.vendor ?? undefined,
        createdById: user.id,
        completedDate: body.status === "COMPLETED" ? new Date() : undefined,
      },
      include: { vehicle: { select: { plateNumber: true } } },
    });
    if (body.status === "IN_PROGRESS" && vehicle.status !== "ON_TRIP") {
      await tx.vehicle.update({ where: { id: vehicle.id }, data: { status: "IN_MAINTENANCE" } });
    }
    await writeAudit(tx, user.id, "maintenance.created", "MaintenanceRecord", created.id, {
      vehicle: vehicle.plateNumber,
      type: body.type,
      status: body.status,
    });
    const fleetManagers = await tx.user.findMany({
      where: { role: { in: ["FLEET_MANAGER", "ADMIN"] }, isActive: true, id: { not: user.id } },
      select: { id: true },
    });
    for (const fm of fleetManagers) {
      await notify(
        tx,
        fm.id,
        `Maintenance ${body.status === "IN_PROGRESS" ? "started" : "scheduled"}: ${vehicle.plateNumber}`,
        body.description,
        "/maintenance",
      );
    }
    return created;
  });
  return NextResponse.json({ record }, { status: 201 });
});
