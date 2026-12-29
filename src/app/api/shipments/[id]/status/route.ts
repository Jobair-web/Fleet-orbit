import { NextResponse, type NextRequest } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { statusChangeSchema } from "@/lib/validation";
import { changeShipmentStatus } from "@/lib/shipment-service";
import { serializeShipment } from "@/lib/serialize";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Confirm / reject / cancel / driver progress / failed / returned.
 *  All rules (state machine, ownership, role) live in the service. */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const body = statusChangeSchema.parse(await req.json());
  const shipment = await changeShipmentStatus({
    actor: user,
    shipmentId: id,
    to: body.to,
    note: body.note,
    lat: body.lat,
    lng: body.lng,
    reschedulePickupAt: body.reschedulePickupAt,
  });
  return NextResponse.json({ shipment: serializeShipment(shipment, user) });
});
