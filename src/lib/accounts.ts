import { hashPassword } from "better-auth/crypto";
import type { Prisma, Role } from "@prisma/client";
import { conflict } from "./errors";

type Db = Prisma.TransactionClient;

/**
 * Create a user with an email/password credential account, hashed exactly
 * the way BetterAuth verifies it (its own exported hashPassword). Used by
 * Admin staff creation, Fleet Manager driver creation, and the seed.
 * Self-registration goes through BetterAuth itself and always lands as
 * CUSTOMER — this helper is only called from role-checked server code.
 */
export async function createUserWithPassword(
  db: Db,
  args: { name: string; email: string; phone?: string | null; password: string; role: Role },
) {
  const email = args.email.trim().toLowerCase();
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) throw conflict(`An account with email ${email} already exists.`);
  const user = await db.user.create({
    data: {
      name: args.name,
      email,
      phone: args.phone || undefined,
      role: args.role,
      isActive: true,
      emailVerified: true,
    },
  });
  await db.account.create({
    data: {
      accountId: user.id,
      providerId: "credential",
      userId: user.id,
      password: await hashPassword(args.password),
    },
  });
  return user;
}

/** Idempotent variant for the seed: upsert by email, refresh the password
 *  hash so demo credentials always work after re-seeding. */
export async function upsertSeedUser(
  db: Db,
  args: { name: string; email: string; phone?: string; password: string; role: Role },
) {
  const email = args.email.trim().toLowerCase();
  const user = await db.user.upsert({
    where: { email },
    update: { name: args.name, phone: args.phone, role: args.role, isActive: true },
    create: {
      name: args.name,
      email,
      phone: args.phone,
      role: args.role,
      isActive: true,
      emailVerified: true,
    },
  });
  const hashed = await hashPassword(args.password);
  const account = await db.account.findFirst({
    where: { userId: user.id, providerId: "credential" },
  });
  if (account) {
    await db.account.update({ where: { id: account.id }, data: { password: hashed } });
  } else {
    await db.account.create({
      data: { accountId: user.id, providerId: "credential", userId: user.id, password: hashed },
    });
  }
  return user;
}
