import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { runDeliveryBrief } from "@/lib/ai/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ shipmentId: z.string().trim().min(1).max(64) }).strict();

/**
 * Stretch — Customer Delivery Brief. Own shipment only for customers
 * (ownership re-checked in the service); staff scope per existing rules.
 */
export const POST = handle(async (req: NextRequest) => {
  const actor = await requireUser();
  const { shipmentId } = bodySchema.parse(await req.json());
  const envelope = await runDeliveryBrief(actor, shipmentId);
  if (envelope.quotaExceeded) {
    return NextResponse.json(
      {
        error: {
          code: "AI_QUOTA",
          message:
            "Daily AI quota reached — showing verified data instead. The status below is from the recorded timeline.",
        },
        ...envelope,
      },
      { status: 429, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return NextResponse.json(envelope, {
    headers: { "Cache-Control": "private, no-store" },
  });
});
