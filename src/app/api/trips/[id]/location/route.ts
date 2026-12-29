import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, forbidden, notFound, unprocessable } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { locationPingSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function loadTrip(id: string) {
  const trip = await prisma.trip.findUnique({
    where: { id },
    include: {
      driver: { select: { id: true, userId: true } },
      shipments: { select: { shipment: { select: { customerId: true } } } },
    },
  });
  if (!trip) throw notFound("Trip");
  return trip;
}

/** Driver posts a GPS ping (throttled + offline-queued on the client). */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(["DRIVER", "ADMIN"]);
  const { id } = await ctx.params;
  const body = locationPingSchema.parse(await req.json());
  const trip = await loadTrip(id);
  if (user.role === "DRIVER" && trip.driver.userId !== user.id)
    throw forbidden("You can only share location for your own trip.");
  if (trip.status !== "STARTED")
    throw unprocessable(`Trip is ${trip.status}; location sharing runs while the trip is started.`);
  const ping = await prisma.locationPing.create({
    data: {
      tripId: id,
      driverId: trip.driver.id,
      lat: body.lat,
      lng: body.lng,
      speed: body.speed ?? undefined,
      heading: body.heading ?? undefined,
      recordedAt: body.recordedAt ?? new Date(),
    },
  });
  return NextResponse.json({ ping }, { status: 201 });
});

export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const trip = await loadTrip(id);
  const isStaff = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(user.role);
  const allowed =
    isStaff ||
    trip.driver.userId === user.id ||
    trip.shipments.some((s) => s.shipment.customerId === user.id);
  if (!allowed) throw forbidden("This trip's location is not yours to view.");
  const pings = await prisma.locationPing.findMany({
    where: { tripId: id },
    orderBy: { recordedAt: "asc" },
    take: 500,
  });
  return NextResponse.json({ pings, latest: pings[pings.length - 1] ?? null });
});
