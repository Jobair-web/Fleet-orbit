import { NextResponse } from "next/server";
import { handle } from "@/lib/errors";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const user = await requireUser();
  const driverProfile =
    user.role === "DRIVER"
      ? await prisma.driverProfile.findUnique({
          where: { userId: user.id },
          select: { id: true, status: true, licenseExpiry: true, rating: true },
        })
      : null;
  return NextResponse.json({ user, driverProfile });
});
