import { NextResponse, type NextRequest } from "next/server";
import type { Prisma, TripStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser, DISPATCH_ROLES } from "@/lib/session";
import { assignTripSchema } from "@/lib/validation";
import { addShipmentToTrip, createTripAndAssign } from "@/lib/assignment";
import { tripInclude, withLoad } from "@/lib/trip-include";
import { pageResult, paginationParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url);
  const where: Prisma.TripWhereInput = {};
  if (user.role === "DRIVER") {
    const profile = await prisma.driverProfile.findUnique({ where: { userId: user.id } });
    where.driverId = profile?.id ?? "__none__";
  } else if (user.role === "CUSTOMER") {
    where.shipments = { some: { shipment: { customerId: user.id } } };
  }
  const status = url.searchParams.get("status");
  if (status && ["PLANNED", "STARTED", "COMPLETED", "CANCELLED"].includes(status))
    where.status = status as TripStatus;
  const q = url.searchParams.get("q")?.trim();
  if (q) where.tripCode = { contains: q, mode: "insensitive" };

  const [items, total] = await Promise.all([
    prisma.trip.findMany({
      where,
      orderBy: { plannedStartAt: "desc" },
      skip,
      take,
      include: tripInclude,
    }),
    prisma.trip.count({ where }),
  ]);
  return NextResponse.json(pageResult(items.map(withLoad), total, page, pageSize));
});

/**
 * Assign a shipment: creates a new trip with driver+vehicle, or adds to an
 * existing trip when tripId is given. Capacity rule enforced in the service
 * (transaction + row locks); breaches return HTTP 422 with the exact reason.
 */
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(DISPATCH_ROLES);
  const body = assignTripSchema.parse(await req.json());
  if (body.tripId) {
    const result = await addShipmentToTrip({
      actor: user,
      tripId: body.tripId,
      shipmentId: body.shipmentId,
    });
    const trip = await prisma.trip.findUnique({ where: { id: result.tripId }, include: tripInclude });
    return NextResponse.json({ trip: trip ? withLoad(trip) : null, capacity: result.capacity }, { status: 201 });
  }
  const trip = await createTripAndAssign({
    actor: user,
    shipmentId: body.shipmentId,
    driverId: body.driverId,
    vehicleId: body.vehicleId,
    plannedStartAt: body.plannedStartAt,
  });
  const full = await prisma.trip.findUnique({ where: { id: trip.id }, include: tripInclude });
  return NextResponse.json({ trip: full ? withLoad(full) : trip }, { status: 201 });
});
