import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { FLEET_ROLES, requireUser } from "@/lib/session";
import { runMaintenanceBrief } from "@/lib/ai/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Core 2 — Maintenance/Exception Brief (Fleet Manager/Admin).
 * Read-only checklist draft; no maintenance or vehicle state is changed.
 */
export const POST = handle(async () => {
  const actor = await requireUser(FLEET_ROLES);
  const envelope = await runMaintenanceBrief(actor);
  if (envelope.quotaExceeded) {
    return NextResponse.json(
      {
        error: {
          code: "AI_QUOTA",
          message:
            "Daily AI quota reached — showing verified data instead. The exceptions below are computed from the database.",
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
