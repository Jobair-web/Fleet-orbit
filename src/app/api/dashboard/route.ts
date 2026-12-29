import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Role-aware dashboard payload: KPIs, alerts, 7-day delivery chart,
 *  recent shipments. Customer/driver numbers are scoped to themselves. */
export const GET = handle(async () => {
  const user = await requireUser();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const in30Days = new Date(now.getTime() + 30 * 86400000);
  const isStaff = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(user.role);

  const shipmentScope =
    user.role === "CUSTOMER"
      ? { customerId: user.id }
      : user.role === "DRIVER"
        ? { tripShipment: { trip: { driver: { userId: user.id } } } }
        : {};

  const [
    byStatus,
    deliveredToday,
    activeTrips,
    vehicleCounts,
    driverCounts,
    expiringVehicles,
    expiringLicenses,
    maintenanceDue,
    recentShipments,
    deliveredLast7,
    unreadNotifications,
  ] = await Promise.all([
    prisma.shipment.groupBy({ by: ["status"], where: shipmentScope, _count: true }),
    prisma.shipment.count({
      where: { ...shipmentScope, status: "DELIVERED", deliveredAt: { gte: startOfToday } },
    }),
    prisma.trip.count({
      where: {
        status: { in: ["PLANNED", "STARTED"] },
        ...(user.role === "DRIVER" ? { driver: { userId: user.id } } : {}),
      },
    }),
    isStaff
      ? prisma.vehicle.groupBy({ by: ["status"], where: { isArchived: false }, _count: true })
      : Promise.resolve([]),
    isStaff
      ? prisma.driverProfile.groupBy({ by: ["status"], where: { isArchived: false }, _count: true })
      : Promise.resolve([]),
    isStaff
      ? prisma.vehicle.findMany({
          where: {
            isArchived: false,
            OR: [{ insuranceExpiry: { lte: in30Days } }, { registrationExpiry: { lte: in30Days } }],
          },
          select: { id: true, plateNumber: true, insuranceExpiry: true, registrationExpiry: true },
          take: 10,
        })
      : Promise.resolve([]),
    isStaff
      ? prisma.driverProfile.findMany({
          where: { isArchived: false, licenseExpiry: { lte: in30Days } },
          select: { id: true, licenseExpiry: true, user: { select: { name: true } } },
          take: 10,
        })
      : Promise.resolve([]),
    isStaff
      ? prisma.maintenanceRecord.findMany({
          where: {
            status: { in: ["SCHEDULED", "IN_PROGRESS"] },
            scheduledDate: { lte: new Date(now.getTime() + 7 * 86400000) },
          },
          orderBy: { scheduledDate: "asc" },
          take: 10,
          include: { vehicle: { select: { plateNumber: true, odometerKm: true } } },
        })
      : Promise.resolve([]),
    prisma.shipment.findMany({
      where: shipmentScope,
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { customer: { select: { name: true } } },
    }),
    prisma.shipment.findMany({
      where: {
        ...shipmentScope,
        status: "DELIVERED",
        deliveredAt: { gte: new Date(startOfToday.getTime() - 6 * 86400000) },
      },
      select: { deliveredAt: true },
    }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);

  const statusCounts = Object.fromEntries(byStatus.map((r) => [r.status, r._count]));
  const chart: { day: string; delivered: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const day = new Date(startOfToday.getTime() - i * 86400000);
    const next = new Date(day.getTime() + 86400000);
    chart.push({
      day: day.toLocaleDateString("en-GB", { weekday: "short" }),
      delivered: deliveredLast7.filter(
        (s) => s.deliveredAt && s.deliveredAt >= day && s.deliveredAt < next,
      ).length,
    });
  }

  return NextResponse.json({
    role: user.role,
    kpis: {
      totalShipments: byStatus.reduce((a, r) => a + r._count, 0),
      requested: statusCounts.REQUESTED ?? 0,
      confirmedUnassigned: statusCounts.CONFIRMED ?? 0,
      inTransit:
        (statusCounts.PICKED_UP ?? 0) +
        (statusCounts.IN_TRANSIT ?? 0) +
        (statusCounts.OUT_FOR_DELIVERY ?? 0),
      assigned: statusCounts.ASSIGNED ?? 0,
      deliveredToday,
      deliveredTotal: statusCounts.DELIVERED ?? 0,
      failed: statusCounts.FAILED_DELIVERY ?? 0,
      activeTrips,
      unreadNotifications,
    },
    statusCounts,
    vehicleCounts: Object.fromEntries(vehicleCounts.map((r) => [r.status, r._count])),
    driverCounts: Object.fromEntries(driverCounts.map((r) => [r.status, r._count])),
    alerts: {
      expiringVehicles,
      expiringLicenses: expiringLicenses.map((d) => ({
        id: d.id,
        name: d.user.name,
        licenseExpiry: d.licenseExpiry,
      })),
      maintenanceDue: maintenanceDue.map((m) => ({
        id: m.id,
        plateNumber: m.vehicle.plateNumber,
        type: m.type,
        description: m.description,
        scheduledDate: m.scheduledDate,
        status: m.status,
        overdue: m.scheduledDate < now,
      })),
    },
    chart,
    recentShipments: recentShipments.map(({ deliveryPin: _pin, ...s }) => s),
  });
});
