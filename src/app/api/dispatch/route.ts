import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser, DISPATCH_ROLES } from "@/lib/session";
import { countsTowardLoad, driverBlockReason, sumLoad, vehicleBlockReason } from "@/lib/capacity";

export const dynamic = "force-dynamic";

/**
 * Dispatcher board in one poll-friendly payload: shipment columns by status,
 * assignable drivers/vehicles with live load, and active trips with their
 * latest GPS ping for the fleet map. The board page polls this every 8s.
 */
export const GET = handle(async () => {
  await requireUser(DISPATCH_ROLES);

  const [shipments, vehicles, drivers, trips] = await Promise.all([
    prisma.shipment.findMany({
      where: {
        status: {
          in: ["REQUESTED", "CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "FAILED_DELIVERY"],
        },
      },
      orderBy: [{ priority: "desc" }, { scheduledPickupAt: "asc" }],
      take: 300,
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        tripShipment: {
          include: {
            trip: {
              select: {
                id: true, tripCode: true, status: true,
                vehicle: { select: { plateNumber: true } },
                driver: { select: { user: { select: { name: true } } } },
              },
            },
          },
        },
      },
    }),
    prisma.vehicle.findMany({ where: { isArchived: false }, orderBy: { plateNumber: "asc" } }),
    prisma.driverProfile.findMany({
      where: { isArchived: false },
      orderBy: { user: { name: "asc" } },
      include: { user: { select: { id: true, name: true, phone: true, isActive: true } } },
    }),
    prisma.trip.findMany({
      where: { status: { in: ["PLANNED", "STARTED"] } },
      orderBy: { plannedStartAt: "asc" },
      include: {
        vehicle: true,
        driver: { include: { user: { select: { name: true, phone: true } } } },
        shipments: {
          orderBy: { stopOrder: "asc" },
          include: { shipment: { include: { customer: { select: { name: true } } } } },
        },
        locationPings: { orderBy: { recordedAt: "desc" }, take: 1 },
      },
    }),
  ]);

  const loadByVehicle = new Map<string, number>();
  const tripByDriver = new Map<string, string>();
  for (const t of trips) {
    const load = sumLoad(
      t.shipments.map((s) => s.shipment).filter((s) => countsTowardLoad(s.status)),
    );
    loadByVehicle.set(t.vehicleId, load.weightKg);
    tripByDriver.set(t.driverId, t.tripCode);
  }

  const deliveredToday = await prisma.shipment.count({
    where: {
      status: "DELIVERED",
      deliveredAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
    },
  });

  return NextResponse.json({
    shipments: shipments.map(({ deliveryPin: _pin, ...s }) => s),
    deliveredToday,
    vehicles: vehicles.map((v) => ({
      ...v,
      currentLoadKg: loadByVehicle.get(v.id) ?? 0,
      remainingKg: v.maxLoadKg - (loadByVehicle.get(v.id) ?? 0),
      blockReason: vehicleBlockReason(v),
      hasActiveTrip: trips.some((t) => t.vehicleId === v.id),
    })),
    drivers: drivers.map((d) => ({
      id: d.id,
      name: d.user.name,
      phone: d.user.phone,
      status: d.status,
      rating: d.rating,
      licenseExpiry: d.licenseExpiry,
      activeTripCode: tripByDriver.get(d.id) ?? null,
      blockReason: driverBlockReason({
        name: d.user.name,
        status: d.status,
        isArchived: d.isArchived,
        licenseExpiry: d.licenseExpiry,
        userIsActive: d.user.isActive,
      }),
    })),
    trips: trips.map((t) => {
      const load = sumLoad(
        t.shipments.map((s) => s.shipment).filter((s) => countsTowardLoad(s.status)),
      );
      return {
        ...t,
        shipments: t.shipments.map((s) => ({
          ...s,
          shipment: { ...s.shipment, deliveryPin: null },
        })),
        loadKg: load.weightKg,
        loadVolumeM3: load.volumeM3,
        latestPing: t.locationPings[0] ?? null,
      };
    }),
  });
});
