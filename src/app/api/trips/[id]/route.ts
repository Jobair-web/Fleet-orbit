import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, forbidden, notFound } from "@/lib/errors";
import { requireUser, DISPATCH_ROLES } from "@/lib/session";
import { tripActionSchema } from "@/lib/validation";
import {
  addShipmentToTrip,
  removeShipmentFromTrip,
  swapTripDriver,
  swapTripVehicle,
} from "@/lib/assignment";
import { cancelTrip, reorderStops } from "@/lib/shipment-service";
import { tripInclude, withLoad } from "@/lib/trip-include";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const trip = await prisma.trip.findUnique({ where: { id }, include: tripInclude });
  if (!trip) throw notFound("Trip");
  const isStaff = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(user.role);
  const isDriver = trip.driver.userId === user.id;
  const isCustomerOnTrip = trip.shipments.some((s) => s.shipment.customerId === user.id);
  if (!isStaff && !isDriver && !isCustomerOnTrip) throw forbidden("This trip is not yours to view.");
  // Customers only see their own shipments on a shared trip.
  const visible =
    user.role === "CUSTOMER"
      ? { ...trip, shipments: trip.shipments.filter((s) => s.shipment.customerId === user.id) }
      : trip;
  return NextResponse.json({ trip: withLoad(visible) });
});

/** Dispatcher trip actions: add/remove shipment, reorder stops,
 *  swap vehicle (capacity-checked), swap driver, cancel trip. */
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(DISPATCH_ROLES);
  const { id } = await ctx.params;
  const body = tripActionSchema.parse(await req.json());

  switch (body.action) {
    case "add-shipment":
      await addShipmentToTrip({ actor: user, tripId: id, shipmentId: body.shipmentId });
      break;
    case "remove-shipment":
      await removeShipmentFromTrip({ actor: user, tripId: id, shipmentId: body.shipmentId });
      break;
    case "reorder":
      await reorderStops({ actor: user, tripId: id, order: body.order });
      break;
    case "swap-vehicle":
      await swapTripVehicle({ actor: user, tripId: id, vehicleId: body.vehicleId });
      break;
    case "swap-driver":
      await swapTripDriver({ actor: user, tripId: id, driverId: body.driverId });
      break;
    case "cancel":
      await cancelTrip({ actor: user, tripId: id, reason: body.reason });
      break;
  }
  const trip = await prisma.trip.findUnique({ where: { id }, include: tripInclude });
  return NextResponse.json({ trip: trip ? withLoad(trip) : null });
});
