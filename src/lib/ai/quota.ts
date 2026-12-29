/**
 * Persistent AI quota + run audit — SERVER ONLY.
 *
 * Counters live in Postgres (AgentDailyCounter) because serverless memory
 * is not a shared rate limiter. Reservation is one atomic guarded upsert
 * per scope inside a transaction: increment only while count < limit, so
 * concurrent requests can never overshoot. Quota is spent only when a
 * live model call is about to happen — deterministic fallback (AI off,
 * unconfigured, empty data) never burns quota and never blocks the demo.
 *
 * AgentRun stores metadata only (actor, agent, mode, provider/model,
 * status, duration). No prompts, outputs or personal data are stored.
 */
import { prisma } from "@/lib/prisma";

type Env = Record<string, string | undefined>;

export interface QuotaLimits {
  perUserDaily: number;
  globalDaily: number;
}

function parseLimit(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function quotaLimits(env: Env = process.env): QuotaLimits {
  return {
    perUserDaily: parseLimit(env.AI_PER_USER_DAILY_LIMIT, 5),
    globalDaily: parseLimit(env.AI_GLOBAL_DAILY_LIMIT, 30),
  };
}

/** UTC day key, e.g. "2026-12-27". Quota resets at UTC midnight. */
export function quotaDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Pure guard used by tests and mirrored by the atomic SQL below. */
export function quotaAllows(currentCount: number, limit: number): boolean {
  return currentCount < limit;
}

export type QuotaReservation =
  | { ok: true; userCount: number; globalCount: number; limits: QuotaLimits }
  | { ok: false; scope: "user" | "global"; limits: QuotaLimits };

class QuotaExceeded extends Error {
  scope: "user" | "global";
  constructor(scope: "user" | "global") {
    super(`AI ${scope} daily quota exhausted`);
    this.scope = scope;
  }
}

/**
 * Atomically reserve one live model call for this user + the global pool.
 * Both counters move together or neither does (transaction rollback).
 */
export async function reserveAiQuota(
  actorId: string,
  now: Date = new Date(),
): Promise<QuotaReservation> {
  const limits = quotaLimits();
  const day = quotaDayKey(now);
  const reserve = async (
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    scope: string,
    limit: number,
    scopeName: "user" | "global",
  ): Promise<number> => {
    const rows = await tx.$queryRaw<{ count: number }[]>`
      INSERT INTO "AgentDailyCounter" ("id", "scope", "day", "count", "createdAt", "updatedAt")
      VALUES (gen_random_uuid()::text, ${scope}, ${day}, 1, NOW(), NOW())
      ON CONFLICT ("scope", "day") DO UPDATE
        SET "count" = "AgentDailyCounter"."count" + 1, "updatedAt" = NOW()
        WHERE "AgentDailyCounter"."count" < ${limit}
      RETURNING "count"`;
    if (rows.length === 0) throw new QuotaExceeded(scopeName);
    return rows[0].count;
  };

  try {
    const { userCount, globalCount } = await prisma.$transaction(async (tx) => {
      const userCount = await reserve(tx, `user:${actorId}`, limits.perUserDaily, "user");
      const globalCount = await reserve(tx, "global", limits.globalDaily, "global");
      return { userCount, globalCount };
    });
    return { ok: true, userCount, globalCount, limits };
  } catch (err) {
    if (err instanceof QuotaExceeded) {
      return { ok: false, scope: err.scope, limits };
    }
    throw err;
  }
}

export interface AgentRunMeta {
  actorId: string;
  agentName: "dispatch-fit" | "maintenance-brief" | "delivery-brief";
  mode: "live" | "fallback";
  provider?: string;
  model?: string;
  status: string; // completed | fallback | quota | no-data
  durationMs: number;
}

/** Best-effort audit metadata. Never blocks or fails the agent response. */
export async function recordAgentRun(meta: AgentRunMeta): Promise<void> {
  try {
    await prisma.agentRun.create({
      data: {
        actorId: meta.actorId,
        agentName: meta.agentName,
        mode: meta.mode,
        provider: meta.provider ?? null,
        model: meta.model ?? null,
        status: meta.status,
        durationMs: Math.max(0, Math.round(meta.durationMs)),
      },
    });
  } catch {
    // Audit must never break the user-facing result (e.g. table not yet
    // migrated on a partially set-up database).
  }
}
