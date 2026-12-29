import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { countsTowardLoad, sumLoad } from "@/lib/capacity";

export const dynamic = "force-dynamic";

/**
 * Reports & analytics aggregates for a date range (default: last 30 days).
 * Computed from real shipment/trip/maintenance rows; the reports page
 * renders Recharts from this payload and exports CSV/PDF client-side.
 */
export const GET = handle(async (req: NextRequest) => {
  await requireUser(["ADMIN", "DISPATCHER", "FLEET_MANAGER"]);
  const url = new URL(req.url);
  const to = url.searchParams.get("to") ? new Date(url.searchParams.get("to")!) : new Date();
  const from = url.searchParams.get("from")
    ? new Date(url.searchParams.get("from")!)
    : new Date(to.getTime() - 30 * 86400000);

  const [shipments, trips, maintenance, vehicles, drivers] = await Promise.all([
    prisma.shipment.findMany({
      where: { createdAt: { gte: from, lte: to } },
      include: {
        customer: { select: { id: true, name: true } },
        tripShipment: {
          select: { trip: { select: { driverId: true, vehicleId: true } } },
        },
      },
      take: 5000,
    }),
    prisma.trip.findMany({
      where: { plannedStartAt: { gte: from, lte: to } },
      include: {
        vehicle: { select: { id: true, plateNumber: true, maxLoadKg: true } },
        driver: { select: { id: true, rating: true, user: { select: { name: true } } } },
        shipments: {
          include: {
            shipment: {
              select: {
                weightKg: true, volumeM3: true, status: true,
                deliveredAt: true, expectedDeliveryAt: true,
              },
            },
          },
        },
      },
      take: 2000,
    }),
    prisma.maintenanceRecord.findMany({
      where: { scheduledDate: { gte: from, lte: to } },
      include: { vehicle: { select: { plateNumber: true } } },
      take: 2000,
    }),
    prisma.vehicle.findMany({ where: { isArchived: false }, select: { id: true, status: true } }),
    prisma.driverProfile.findMany({
      where: { isArchived: false },
      select: { id: true, rating: true, user: { select: { name: true } } },
    }),
  ]);

  const delivered = shipments.filter((s) => s.status === "DELIVERED" && s.deliveredAt);
  const withExpected = delivered.filter((s) => s.expectedDeliveryAt);
  const onTime = withExpected.filter((s) => s.deliveredAt! <= s.expectedDeliveryAt!);
  const avgDeliveryHours =
    delivered.length === 0
      ? 0
      : delivered.reduce(
          (a, s) => a + (s.deliveredAt!.getTime() - s.createdAt.getTime()) / 3600000,
          0,
        ) / delivered.length;

  // deliveries per day (range capped at 62 buckets for chart readability)
  const perDay = new Map<string, number>();
  for (const s of delivered) {
    const key = s.deliveredAt!.toISOString().slice(0, 10);
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const deliveriesPerDay = [...perDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-62)
    .map(([date, count]) => ({ date, delivered: count }));

  const byStatus = countBy(shipments, (s) => s.status);
  const byPriority = countBy(shipments, (s) => s.priority);

  const failedReasons = countBy(
    shipments.filter((s) => s.failureReason),
    (s) => s.failureReason!,
  );

  const topCustomers = [...countBy(shipments, (s) => s.customer.name).entries()]
    .map(([name, count]) => ({ name, shipments: count }))
    .sort((a, b) => b.shipments - a.shipments)
    .slice(0, 8);

  // capacity utilization: avg load vs max across trips in range
  const utilizations = trips
    .filter((t) => t.status !== "CANCELLED")
    .map((t) => {
      const load = sumLoad(
        t.shipments.map((s) => s.shipment).filter((s) => countsTowardLoad(s.status) || s.status === "DELIVERED"),
      );
      return t.vehicle.maxLoadKg > 0 ? (load.weightKg / t.vehicle.maxLoadKg) * 100 : 0;
    });
  const avgCapacityUtilization =
    utilizations.length === 0
      ? 0
      : utilizations.reduce((a, b) => a + b, 0) / utilizations.length;

  const fleetUtilization =
    vehicles.length === 0
      ? 0
      : (vehicles.filter((v) => v.status === "ON_TRIP").length / vehicles.length) * 100;

  const driverPerformance = drivers
    .map((d) => {
      const dTrips = trips.filter((t) => t.driver.id === d.id && t.status !== "CANCELLED");
      const dShipments = dTrips.flatMap((t) => t.shipments.map((s) => s.shipment));
      const dDelivered = dShipments.filter((s) => s.status === "DELIVERED" && s.deliveredAt);
      const dExpected = dDelivered.filter((s) => s.expectedDeliveryAt);
      const dOnTime = dExpected.filter((s) => s.deliveredAt! <= s.expectedDeliveryAt!);
      return {
        driver: d.user.name,
        trips: dTrips.length,
        delivered: dDelivered.length,
        onTimePct: dExpected.length ? Math.round((dOnTime.length / dExpected.length) * 100) : null,
        rating: d.rating,
      };
    })
    .sort((a, b) => b.delivered - a.delivered);

  const maintenanceByVehicle = [...countBy(maintenance, (m) => m.vehicle.plateNumber).entries()].map(
    ([plateNumber]) => ({
      plateNumber,
      records: maintenance.filter((m) => m.vehicle.plateNumber === plateNumber).length,
      cost: maintenance
        .filter((m) => m.vehicle.plateNumber === plateNumber)
        .reduce((a, m) => a + m.cost, 0),
    }),
  ).sort((a, b) => b.cost - a.cost);

  const maintenanceByMonth = new Map<string, number>();
  for (const m of maintenance) {
    const key = m.scheduledDate.toISOString().slice(0, 7);
    maintenanceByMonth.set(key, (maintenanceByMonth.get(key) ?? 0) + m.cost);
  }

  return NextResponse.json({
    range: { from, to },
    summary: {
      totalShipments: shipments.length,
      delivered: delivered.length,
      onTimeRate: withExpected.length
        ? Math.round((onTime.length / withExpected.length) * 1000) / 10
        : null,
      avgDeliveryHours: Math.round(avgDeliveryHours * 10) / 10,
      failed: shipments.filter((s) => s.status === "FAILED_DELIVERY").length,
      cancelled: shipments.filter((s) => s.status === "CANCELLED").length,
      fleetUtilization: Math.round(fleetUtilization * 10) / 10,
      avgCapacityUtilization: Math.round(avgCapacityUtilization * 10) / 10,
      maintenanceCost: maintenance.reduce((a, m) => a + m.cost, 0),
      tripsInRange: trips.filter((t) => t.status !== "CANCELLED").length,
    },
    deliveriesPerDay,
    byStatus: [...byStatus.entries()].map(([status, count]) => ({ status, count })),
    byPriority: [...byPriority.entries()].map(([priority, count]) => ({ priority, count })),
    failedReasons: [...failedReasons.entries()].map(([reason, count]) => ({ reason, count })),
    topCustomers,
    driverPerformance,
    maintenanceByVehicle,
    maintenanceByMonth: [...maintenanceByMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, cost]) => ({ month, cost })),
  });
});

function countBy<T>(rows: T[], key: (row: T) => string): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) map.set(key(row), (map.get(key(row)) ?? 0) + 1);
  return map;
}
