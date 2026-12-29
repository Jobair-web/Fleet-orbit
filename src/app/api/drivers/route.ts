import { NextResponse, type NextRequest } from "next/server";
import type { DriverStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handle, conflict } from "@/lib/errors";
import { requireUser, FLEET_ROLES } from "@/lib/session";
import { driverCreateSchema } from "@/lib/validation";
import { pageResult, paginationParams } from "@/lib/utils";
import { driverBlockReason } from "@/lib/capacity";
import { createUserWithPassword } from "@/lib/accounts";
import { writeAudit } from "@/lib/events";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  await requireUser(["ADMIN", "DISPATCHER", "FLEET_MANAGER"]);
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url, 50);
  const where: Prisma.DriverProfileWhereInput = {};
  if (url.searchParams.get("includeArchived") !== "1") where.isArchived = false;
  const status = url.searchParams.get("status");
  if (status && ["AVAILABLE", "ON_TRIP", "OFF_DUTY", "SUSPENDED"].includes(status))
    where.status = status as DriverStatus;
  const q = url.searchParams.get("q")?.trim();
  if (q) {
    where.OR = [
      { licenseNumber: { contains: q, mode: "insensitive" } },
      { user: { name: { contains: q, mode: "insensitive" } } },
      { user: { email: { contains: q, mode: "insensitive" } } },
    ];
  }
  const [drivers, total] = await Promise.all([
    prisma.driverProfile.findMany({
      where,
      orderBy: { user: { name: "asc" } },
      skip,
      take,
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, isActive: true } },
        trips: {
          where: { status: { in: ["PLANNED", "STARTED"] } },
          select: { id: true, tripCode: true, status: true },
        },
        _count: { select: { trips: true } },
      },
    }),
    prisma.driverProfile.count({ where }),
  ]);
  const items = drivers.map((d) => ({
    ...d,
    activeTrip: d.trips[0] ?? null,
    totalTrips: d._count.trips,
    blockReason: driverBlockReason({
      name: d.user.name,
      status: d.status,
      isArchived: d.isArchived,
      licenseExpiry: d.licenseExpiry,
      userIsActive: d.user.isActive,
    }),
    licenseDaysLeft: Math.ceil((d.licenseExpiry.getTime() - Date.now()) / 86400000),
  }));
  return NextResponse.json(pageResult(items, total, page, pageSize));
});

/** Create a driver account + profile (Fleet Manager / Admin). */
export const POST = handle(async (req: NextRequest) => {
  const actor = await requireUser(FLEET_ROLES);
  const body = driverCreateSchema.parse(await req.json());
  const clash = await prisma.driverProfile.findUnique({
    where: { licenseNumber: body.licenseNumber },
  });
  if (clash) throw conflict(`License ${body.licenseNumber} is already registered to another driver.`);
  const driver = await prisma.$transaction(async (tx) => {
    const user = await createUserWithPassword(tx, {
      name: body.name,
      email: body.email,
      phone: body.phone || null,
      password: body.password,
      role: "DRIVER",
    });
    const profile = await tx.driverProfile.create({
      data: {
        userId: user.id,
        licenseNumber: body.licenseNumber,
        licenseType: body.licenseType,
        licenseExpiry: body.licenseExpiry,
        status: body.status,
      },
      include: { user: { select: { id: true, name: true, email: true, phone: true, isActive: true } } },
    });
    await writeAudit(tx, actor.id, "driver.created", "DriverProfile", profile.id, {
      name: body.name,
      licenseNumber: body.licenseNumber,
    });
    return profile;
  });
  return NextResponse.json({ driver }, { status: 201 });
});
