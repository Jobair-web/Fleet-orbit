import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser, DISPATCH_ROLES } from "@/lib/session";
import { distanceKm } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * Demo GPS simulator: moves every STARTED trip's vehicle a step along the
 * line from its last ping (or the pickup point) toward the next undelivered
 * drop-off, writing a real LocationPing. The dispatch board / tracking page
 * toggle calls this every few seconds so the live map moves during a
 * presentation without real driving. Dispatcher/Admin only.
 */
export const POST = handle(async () => {
  await requireUser(DISPATCH_ROLES);
  const trips = await prisma.trip.findMany({
    where: { status: "STARTED" },
    include: {
      shipments: {
        orderBy: { stopOrder: "asc" },
        include: { shipment: true },
      },
      locationPings: { orderBy: { recordedAt: "desc" }, take: 1 },
    },
  });

  let moved = 0;
  const details: { tripCode: string; lat: number; lng: number; remainingKm: number }[] = [];
  for (const trip of trips) {
    const target = trip.shipments
      .map((s) => s.shipment)
      .find((s) => !["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status));
    if (!target) continue;
    const from = trip.locationPings[0] ?? { lat: target.pickupLat, lng: target.pickupLng };
    const dest = { lat: target.dropoffLat, lng: target.dropoffLng };
    const remaining = distanceKm(from, dest);
    if (remaining < 0.05) continue;
    // Move ~18% of the remaining distance (min 250 m) with a little jitter
    // so the path looks like a road, not a ruler line.
    const fraction = Math.min(0.9, Math.max(0.18, 0.25 / remaining));
    const jitter = () => (Math.random() - 0.5) * 0.0012;
    const lat = from.lat + (dest.lat - from.lat) * fraction + jitter();
    const lng = from.lng + (dest.lng - from.lng) * fraction + jitter();
    await prisma.locationPing.create({
      data: {
        tripId: trip.id,
        driverId: trip.driverId,
        lat,
        lng,
        speed: 24 + Math.random() * 18,
        heading: Math.round(
          ((Math.atan2(dest.lng - from.lng, dest.lat - from.lat) * 180) / Math.PI + 360) % 360,
        ),
      },
    });
    moved++;
    details.push({
      tripCode: trip.tripCode,
      lat,
      lng,
      remainingKm: Math.round(distanceKm({ lat, lng }, dest) * 10) / 10,
    });
  }
  return NextResponse.json({
    moved,
    details,
    message:
      moved === 0
        ? "No started trips to move. Start a trip first, then run the simulator."
        : `Moved ${moved} vehicle${moved === 1 ? "" : "s"} along their routes.`,
  });
});
