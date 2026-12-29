import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { completeTrip } from "@/lib/shipment-service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(["DRIVER", "ADMIN", "DISPATCHER"]);
  const { id } = await ctx.params;
  const body = z
    .object({ endOdometer: z.coerce.number().min(0).optional() })
    .parse(await req.json().catch(() => ({})));
  const trip = await completeTrip({ actor: user, tripId: id, endOdometer: body.endOdometer });
  return NextResponse.json({ trip });
});
