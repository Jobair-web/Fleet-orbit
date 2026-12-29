import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Role, User } from "@prisma/client";
import { auth } from "./auth";
import { prisma } from "./prisma";
import { forbidden, unauthorized } from "./errors";

export type CurrentUser = Pick<
  User,
  "id" | "name" | "email" | "phone" | "role" | "isActive" | "image" | "createdAt"
>;

/**
 * Resolve the signed-in user from the BetterAuth session, then re-read the
 * row from the database so role changes / deactivation apply immediately
 * (never trust a possibly-stale session payload for authorization).
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true, name: true, email: true, phone: true, role: true,
      isActive: true, image: true, createdAt: true,
    },
  });
  if (!user || !user.isActive) return null;
  return user;
}

/** For API route handlers: throws 401/403 in the consistent error shape. */
export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw unauthorized();
  if (roles && roles.length > 0 && !roles.includes(user.role)) {
    throw forbidden(
      `This action needs role ${roles.join(" or ")}. You are signed in as ${user.role}.`,
    );
  }
  return user;
}

/** For server-component pages: redirect instead of throwing. */
export async function requirePageUser(roles?: Role[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (roles && roles.length > 0 && !roles.includes(user.role)) redirect("/forbidden");
  return user;
}

export const STAFF_ROLES: Role[] = ["ADMIN", "DISPATCHER", "FLEET_MANAGER"];
export const DISPATCH_ROLES: Role[] = ["ADMIN", "DISPATCHER"];
export const FLEET_ROLES: Role[] = ["ADMIN", "FLEET_MANAGER"];
