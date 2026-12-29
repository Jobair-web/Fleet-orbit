import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, forbidden, notFound } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { podSchema } from "@/lib/validation";
import { submitProofOfDelivery } from "@/lib/shipment-service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(["DRIVER", "ADMIN"]);
  const { id } = await ctx.params;
  const body = podSchema.parse(await req.json());
  const pod = await submitProofOfDelivery({
    actor: user,
    shipmentId: id,
    recipientName: body.recipientName,
    signatureUrl: body.signatureUrl ?? null,
    photoUrl: body.photoUrl ?? null,
    pin: body.pin || undefined,
    note: body.note ?? null,
    lat: body.lat ?? null,
    lng: body.lng ?? null,
  });
  return NextResponse.json({ proofOfDelivery: pod }, { status: 201 });
});

export const GET = handle(async (_req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const shipment = await prisma.shipment.findUnique({
    where: { id },
    select: {
      customerId: true,
      trackingCode: true,
      proofOfDelivery: true,
      tripShipment: { select: { trip: { select: { driver: { select: { userId: true } } } } } },
    },
  });
  if (!shipment) throw notFound("Shipment");
  const isStaff = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(user.role);
  const allowed =
    isStaff || user.id === shipment.customerId ||
    shipment.tripShipment?.trip.driver.userId === user.id;
  if (!allowed) throw forbidden("This proof of delivery is not yours to view.");
  if (!shipment.proofOfDelivery) throw notFound("Proof of delivery");
  return NextResponse.json({
    proofOfDelivery: shipment.proofOfDelivery,
    trackingCode: shipment.trackingCode,
  });
});
