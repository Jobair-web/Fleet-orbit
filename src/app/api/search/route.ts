import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, notFound } from "@/lib/errors";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Global tracking-code search from the topbar. Scope-checked like the
 *  shipment list: staff find anything, customers/drivers only their own. */
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const q = new URL(req.url).searchParams.get("q")?.trim();
  if (!q) throw notFound("Shipment");
  const shipment = await prisma.shipment.findFirst({
    where: { trackingCode: { equals: q, mode: "insensitive" } },
    select: {
      id: true,
      trackingCode: true,
      status: true,
      customerId: true,
      tripShipment: { select: { trip: { select: { driver: { select: { userId: true } } } } } },
    },
  });
  if (!shipment) throw notFound("Shipment");
  const isStaff = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(user.role);
  const allowed =
    isStaff ||
    shipment.customerId === user.id ||
    shipment.tripShipment?.trip.driver.userId === user.id;
  if (!allowed) throw notFound("Shipment");
  return NextResponse.json({
    shipment: { id: shipment.id, trackingCode: shipment.trackingCode, status: shipment.status },
  });
});
