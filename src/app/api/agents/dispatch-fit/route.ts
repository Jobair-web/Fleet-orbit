import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/errors";
import { DISPATCH_ROLES, requireUser } from "@/lib/session";
import { runDispatchFit } from "@/lib/ai/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ shipmentId: z.string().trim().min(1).max(64) }).strict();

/**
 * Core 1 — Dispatch & Load Fit Agent (Dispatcher/Admin).
 * Read-only recommendation; assignment still goes through POST /api/trips,
 * which re-checks capacity inside a locked transaction.
 */
export const POST = handle(async (req: NextRequest) => {
  const actor = await requireUser(DISPATCH_ROLES);
  const { shipmentId } = bodySchema.parse(await req.json());
  const envelope = await runDispatchFit(actor, shipmentId);
  if (envelope.quotaExceeded) {
    return NextResponse.json(
      {
        error: {
          code: "AI_QUOTA",
          message:
            "Daily AI quota reached — showing verified data instead. The ranking below is computed from the database.",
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
