import { NextResponse, type NextRequest } from "next/server";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { staffCreateSchema } from "@/lib/validation";
import { pageResult, paginationParams } from "@/lib/utils";
import { createUserWithPassword } from "@/lib/accounts";
import { writeAudit } from "@/lib/events";

export const dynamic = "force-dynamic";

/** Admin user management: list every account. */
export const GET = handle(async (req: NextRequest) => {
  await requireUser(["ADMIN"]);
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url, 50);
  const where: Prisma.UserWhereInput = {};
  const role = url.searchParams.get("role");
  if (role && ["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER", "CUSTOMER"].includes(role))
    where.role = role as Role;
  const q = url.searchParams.get("q")?.trim();
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
    ];
  }
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: [{ role: "asc" }, { name: "asc" }],
      skip,
      take,
      select: {
        id: true, name: true, email: true, phone: true, role: true,
        isActive: true, createdAt: true,
        driverProfile: { select: { id: true, status: true } },
        _count: { select: { shipmentsAsCustomer: true } },
      },
    }),
    prisma.user.count({ where }),
  ]);
  return NextResponse.json(pageResult(items, total, page, pageSize));
});

/** Admin creates staff accounts (any role). Self-registration is Customer-only. */
export const POST = handle(async (req: NextRequest) => {
  const actor = await requireUser(["ADMIN"]);
  const body = staffCreateSchema.parse(await req.json());
  const user = await prisma.$transaction(async (tx) => {
    const created = await createUserWithPassword(tx, {
      name: body.name,
      email: body.email,
      phone: body.phone || null,
      password: body.password,
      role: body.role,
    });
    await writeAudit(tx, actor.id, "user.created", "User", created.id, {
      email: created.email,
      role: created.role,
    });
    return created;
  });
  const { id, name, email, phone, role, isActive, createdAt } = user;
  return NextResponse.json({ user: { id, name, email, phone, role, isActive, createdAt } }, { status: 201 });
});
