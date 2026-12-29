import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { startTrip } from "@/lib/shipment-service";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(["DRIVER", "ADMIN", "DISPATCHER"]);
  const { id } = await ctx.params;
  const body = z
    .object({ startOdometer: z.coerce.number().min(0).optional() })
    .parse(await req.json().catch(() => ({})));
  const trip = await startTrip({ actor: user, tripId: id, startOdometer: body.startOdometer });
  return NextResponse.json({ trip });
});
