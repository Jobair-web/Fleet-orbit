import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { pageResult, paginationParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Admin audit log — every mutation writes a row (see lib/events.ts). */
export const GET = handle(async (req: NextRequest) => {
  await requireUser(["ADMIN"]);
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url, 50);
  const where: Prisma.AuditLogWhereInput = {};
  const entity = url.searchParams.get("entity");
  if (entity) where.entity = entity;
  const q = url.searchParams.get("q")?.trim();
  if (q) where.action = { contains: q, mode: "insensitive" };
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      include: { actor: { select: { name: true, email: true, role: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);
  return NextResponse.json(pageResult(items, total, page, pageSize));
});
