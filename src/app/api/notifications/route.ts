import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { pageResult, paginationParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url, 30);
  const [items, total, unread] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      skip,
      take,
    }),
    prisma.notification.count({ where: { userId: user.id } }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);
  return NextResponse.json({ ...pageResult(items, total, page, pageSize), unread });
});

/** Mark one notification (or all with {all:true}) as read. */
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const body = z
    .object({ id: z.string().optional(), all: z.boolean().optional() })
    .parse(await req.json().catch(() => ({})));
  if (body.all) {
    await prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
  } else if (body.id) {
    await prisma.notification.updateMany({
      where: { id: body.id, userId: user.id },
      data: { readAt: new Date() },
    });
  }
  const unread = await prisma.notification.count({
    where: { userId: user.id, readAt: null },
  });
  return NextResponse.json({ ok: true, unread });
});
