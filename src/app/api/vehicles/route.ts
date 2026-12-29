import { NextResponse, type NextRequest } from "next/server";
import type { Prisma, VehicleStatus, VehicleType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handle, conflict } from "@/lib/errors";
import { requireUser, FLEET_ROLES } from "@/lib/session";
import { vehicleSchema } from "@/lib/validation";
import { pageResult, paginationParams } from "@/lib/utils";
import { countsTowardLoad, sumLoad, vehicleBlockReason } from "@/lib/capacity";
import { writeAudit } from "@/lib/events";

export const dynamic = "force-dynamic";

/** Vehicles with their current trip load — powers the capacity bar in the
 *  assignment UI (used / remaining, vehicles that cannot fit are flagged). */
export const GET = handle(async (req: NextRequest) => {
  await requireUser(["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER"]);
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url, 50);
  const where: Prisma.VehicleWhereInput = {};
  if (url.searchParams.get("includeArchived") !== "1") where.isArchived = false;
  const type = url.searchParams.get("type");
  if (type && ["VAN", "TRUCK", "PICKUP", "BIKE", "COVERED_VAN"].includes(type))
    where.type = type as VehicleType;
  const status = url.searchParams.get("status");
  if (status && ["AVAILABLE", "ON_TRIP", "IN_MAINTENANCE", "OUT_OF_SERVICE"].includes(status))
    where.status = status as VehicleStatus;
  const q = url.searchParams.get("q")?.trim();
  if (q) {
    where.OR = [
      { plateNumber: { contains: q, mode: "insensitive" } },
      { make: { contains: q, mode: "insensitive" } },
      { model: { contains: q, mode: "insensitive" } },
    ];
  }

  const [vehicles, total] = await Promise.all([
    prisma.vehicle.findMany({ where, orderBy: { plateNumber: "asc" }, skip, take }),
    prisma.vehicle.count({ where }),
  ]);

  const activeTrips = await prisma.trip.findMany({
    where: { status: { in: ["PLANNED", "STARTED"] }, vehicleId: { in: vehicles.map((v) => v.id) } },
    include: {
      shipments: { include: { shipment: { select: { weightKg: true, volumeM3: true, status: true } } } },
    },
  });
  const loadByVehicle = new Map<string, { loadKg: number; loadVolumeM3: number; activeTripCode: string }>();
  for (const t of activeTrips) {
    const load = sumLoad(
      t.shipments.map((s) => s.shipment).filter((s) => countsTowardLoad(s.status)),
    );
    loadByVehicle.set(t.vehicleId, {
      loadKg: load.weightKg,
      loadVolumeM3: load.volumeM3,
      activeTripCode: t.tripCode,
    });
  }

  const items = vehicles.map((v) => {
    const load = loadByVehicle.get(v.id);
    return {
      ...v,
      currentLoadKg: load?.loadKg ?? 0,
      currentLoadVolumeM3: load?.loadVolumeM3 ?? 0,
      remainingKg: v.maxLoadKg - (load?.loadKg ?? 0),
      activeTripCode: load?.activeTripCode ?? null,
      blockReason: vehicleBlockReason(v),
    };
  });
  return NextResponse.json(pageResult(items, total, page, pageSize));
});

export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(FLEET_ROLES);
  const body = vehicleSchema.parse(await req.json());
  const existing = await prisma.vehicle.findUnique({ where: { plateNumber: body.plateNumber } });
  if (existing) throw conflict(`Vehicle ${body.plateNumber} already exists.`);
  const vehicle = await prisma.$transaction(async (tx) => {
    const created = await tx.vehicle.create({
      data: { ...body, maxVolumeM3: body.maxVolumeM3 ?? undefined },
    });
    await writeAudit(tx, user.id, "vehicle.created", "Vehicle", created.id, {
      plateNumber: created.plateNumber,
      maxLoadKg: created.maxLoadKg,
    });
    return created;
  });
  return NextResponse.json({ vehicle }, { status: 201 });
});
