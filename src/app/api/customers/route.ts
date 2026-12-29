import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser, DISPATCH_ROLES } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Customer picker for dispatcher-created shipments. */
export const GET = handle(async (req: NextRequest) => {
  await requireUser(DISPATCH_ROLES);
  const q = new URL(req.url).searchParams.get("q")?.trim();
  const customers = await prisma.user.findMany({
    where: {
      role: "CUSTOMER",
      isActive: true,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { email: { contains: q, mode: "insensitive" as const } },
              { phone: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
    take: 100,
    select: { id: true, name: true, email: true, phone: true },
  });
  return NextResponse.json({ items: customers });
});
