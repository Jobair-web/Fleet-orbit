import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, notFound } from "@/lib/errors";
import { distanceKm, etaMinutes } from "@/lib/utils";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

/**
 * Public tracking by code — no login. Deliberately limited, safe info:
 * status, timeline, route endpoints, latest vehicle position and ETA.
 * No customer contacts, no delivery PIN, no prices, no driver phone.
 */
export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const { code } = await ctx.params;
  const shipment = await prisma.shipment.findFirst({
    where: { trackingCode: { equals: decodeURIComponent(code), mode: "insensitive" } },
    include: {
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: { status: true, note: true, createdAt: true },
      },
      tripShipment: {
        include: {
          trip: {
            select: {
              tripCode: true,
              status: true,
              vehicle: { select: { plateNumber: true, type: true } },
              driver: { select: { user: { select: { name: true } } } },
              locationPings: {
                orderBy: { recordedAt: "desc" },
                take: 30,
                select: { lat: true, lng: true, recordedAt: true, speed: true },
              },
            },
          },
        },
      },
      proofOfDelivery: {
        select: { recipientName: true, deliveredAt: true, otpVerified: true },
      },
    },
  });
  if (!shipment) throw notFound("Tracking code");

  const pings = shipment.tripShipment?.trip.locationPings ?? [];
  const latest = pings[0] ?? null;
  const eta =
    latest && !["DELIVERED", "CANCELLED", "RETURNED"].includes(shipment.status)
      ? etaMinutes(distanceKm(latest, { lat: shipment.dropoffLat, lng: shipment.dropoffLng }))
      : null;

  return NextResponse.json({
    tracking: {
      trackingCode: shipment.trackingCode,
      status: shipment.status,
      description: shipment.description,
      priority: shipment.priority,
      pickup: { address: shipment.pickupAddress, lat: shipment.pickupLat, lng: shipment.pickupLng },
      dropoff: { address: shipment.dropoffAddress, lat: shipment.dropoffLat, lng: shipment.dropoffLng },
      scheduledPickupAt: shipment.scheduledPickupAt,
      expectedDeliveryAt: shipment.expectedDeliveryAt,
      deliveredAt: shipment.deliveredAt,
      vehicle: shipment.tripShipment?.trip.vehicle ?? null,
      driverFirstName: shipment.tripShipment?.trip.driver.user.name.split(" ")[0] ?? null,
      latestLocation: latest,
      routePings: [...pings].reverse(),
      etaMinutes: eta,
      timeline: shipment.statusHistory,
      proofOfDelivery: shipment.proofOfDelivery,
    },
  });
});
