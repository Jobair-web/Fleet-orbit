import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle, notFound, unprocessable } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { userEditSchema } from "@/lib/validation";
import { writeAudit } from "@/lib/events";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Admin: change role, activate/deactivate. Deactivation also kills sessions,
 *  and BetterAuth refuses new sessions for inactive users (see lib/auth.ts). */
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const actor = await requireUser(["ADMIN"]);
  const { id } = await ctx.params;
  const body = userEditSchema.parse(await req.json());
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw notFound("User");
  if (id === actor.id && (body.isActive === false || (body.role && body.role !== "ADMIN")))
    throw unprocessable("You cannot deactivate or demote your own admin account.");
  if (existing.role === "ADMIN" && body.role && body.role !== "ADMIN") {
    const admins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } });
    if (admins <= 1) throw unprocessable("This is the last active admin; promote another admin first.");
  }
  const user = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id },
      data: {
        name: body.name,
        phone: body.phone === undefined ? undefined : body.phone,
        role: body.role,
        isActive: body.isActive,
      },
      select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, createdAt: true },
    });
    if (body.isActive === false) await tx.session.deleteMany({ where: { userId: id } });
    await writeAudit(tx, actor.id, "user.updated", "User", id, {
      email: existing.email,
      role: { from: existing.role, to: updated.role },
      isActive: { from: existing.isActive, to: updated.isActive },
    });
    return updated;
  });
  return NextResponse.json({ user });
});
