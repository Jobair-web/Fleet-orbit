import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, conflict, notFound, unprocessable } from "@/lib/errors";
import { requireUser, FLEET_ROLES } from "@/lib/session";
import { driverEditSchema } from "@/lib/validation";
import { writeAudit } from "@/lib/events";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER"]);
  const { id } = await ctx.params;
  const driver = await prisma.driverProfile.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, isActive: true, createdAt: true } },
      trips: {
        orderBy: { plannedStartAt: "desc" },
        take: 15,
        include: {
          vehicle: { select: { plateNumber: true, type: true } },
          _count: { select: { shipments: true } },
        },
      },
    },
  });
  if (!driver) throw notFound("Driver");
  if (user.role === "DRIVER" && driver.userId !== user.id)
    throw unprocessable("Drivers can only view their own profile.");
  return NextResponse.json({ driver });
});

export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const actor = await requireUser(FLEET_ROLES);
  const { id } = await ctx.params;
  const body = driverEditSchema.parse(await req.json());
  const existing = await prisma.driverProfile.findUnique({ where: { id } });
  if (!existing) throw notFound("Driver");
  if (body.licenseNumber && body.licenseNumber !== existing.licenseNumber) {
    const clash = await prisma.driverProfile.findUnique({
      where: { licenseNumber: body.licenseNumber },
    });
    if (clash) throw conflict(`License ${body.licenseNumber} is already registered.`);
  }
  if (body.isArchived) {
    const active = await prisma.trip.count({
      where: { driverId: id, status: { in: ["PLANNED", "STARTED"] } },
    });
    if (active > 0) throw unprocessable("This driver has an active trip and cannot be archived yet.");
  }
  const driver = await prisma.$transaction(async (tx) => {
    if (body.name !== undefined || body.phone !== undefined) {
      await tx.user.update({
        where: { id: existing.userId },
        data: { name: body.name, phone: body.phone === undefined ? undefined : body.phone },
      });
    }
    const updated = await tx.driverProfile.update({
      where: { id },
      data: {
        licenseNumber: body.licenseNumber,
        licenseType: body.licenseType,
        licenseExpiry: body.licenseExpiry,
        status: body.status,
        rating: body.rating,
        isArchived: body.isArchived,
      },
      include: { user: { select: { id: true, name: true, email: true, phone: true, isActive: true } } },
    });
    await writeAudit(tx, actor.id, "driver.updated", "DriverProfile", id, {
      status: updated.status,
      isArchived: updated.isArchived,
    });
    return updated;
  });
  return NextResponse.json({ driver });
});
