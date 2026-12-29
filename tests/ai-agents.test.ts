import { describe, expect, it, vi } from "vitest";
import { runAgent, validateAgentOutput } from "@/lib/ai/agent";
import {
  AiGatewayError,
  completeChat,
  providerConfig,
} from "@/lib/ai/gateway";
import {
  dispatchFitEvidence,
  evaluateCandidates,
  type FitDriver,
  type FitVehicle,
} from "@/lib/ai/dispatch-fit";
import {
  detectExceptions,
  maintenanceFallback,
} from "@/lib/ai/maintenance-brief";
import { canViewDeliveryBrief } from "@/lib/ai/delivery-brief";
import { quotaAllows, quotaDayKey, quotaLimits } from "@/lib/ai/quota";

const NOW = new Date("2026-12-27T10:00:00Z");
const future = (days: number) => new Date(NOW.getTime() + days * 86400000);
const past = (days: number) => new Date(NOW.getTime() - days * 86400000);

const vehicle = (over: Partial<FitVehicle>): FitVehicle => ({
  id: "v1",
  plateNumber: "KA-1000",
  type: "VAN",
  make: "Toyota",
  model: "Hiace",
  maxLoadKg: 1000,
  maxVolumeM3: 6,
  status: "AVAILABLE",
  isArchived: false,
  insuranceExpiry: future(200),
  registrationExpiry: future(200),
  ...over,
});

const driver = (over: Partial<FitDriver>): FitDriver => ({
  id: "d1",
  name: "Driver One",
  status: "AVAILABLE",
  isArchived: false,
  licenseExpiry: future(300),
  userIsActive: true,
  rating: 4.8,
  hasActiveTrip: false,
  ...over,
});

// ------------------------------------------------------------- Core 1 logic

describe("dispatch & load fit — eligibility and ranking", () => {
  it("600 kg shipment: 750 kg remaining eligible, 500 kg remaining excluded", () => {
    const vanA = vehicle({ id: "a", plateNumber: "KA-1111", maxLoadKg: 1000 });
    const vanB = vehicle({ id: "b", plateNumber: "KA-2222", maxLoadKg: 1000 });
    const { candidates } = evaluateCandidates({
      shipment: { weightKg: 600, volumeM3: null, priority: "NORMAL" },
      vehicles: [vanA, vanB],
      drivers: [driver({})],
      activeTrips: [
        {
          id: "t1", tripCode: "TR-1", vehicleId: "a", driverId: "d9",
          status: "STARTED",
          shipments: [{ weightKg: 250, volumeM3: null, status: "PICKED_UP" }],
        },
        {
          id: "t2", tripCode: "TR-2", vehicleId: "b", driverId: "d8",
          status: "STARTED",
          shipments: [{ weightKg: 500, volumeM3: null, status: "PICKED_UP" }],
        },
      ],
      now: NOW,
    });
    const a = candidates.find((c) => c.vehicleId === "a")!;
    const b = candidates.find((c) => c.vehicleId === "b")!;
    expect(a.eligible).toBe(true);
    expect(a.remainingAfterKg).toBe(150);
    expect(b.eligible).toBe(false);
    expect(b.reasons.join(" ")).toContain("Over by 100 kg");
    expect(candidates[0].vehicleId).toBe("a");
  });

  it("volume constraint excludes a vehicle that fits by weight", () => {
    const { candidates } = evaluateCandidates({
      shipment: { weightKg: 100, volumeM3: 5, priority: "NORMAL" },
      vehicles: [vehicle({ maxVolumeM3: 4 })],
      drivers: [driver({})],
      activeTrips: [],
      now: NOW,
    });
    expect(candidates[0].eligible).toBe(false);
    expect(candidates[0].reasons.join(" ")).toContain("m³");
  });

  it("maintenance vehicle, expired documents and no available driver are excluded", () => {
    const { candidates, availableDriverCount } = evaluateCandidates({
      shipment: { weightKg: 100, volumeM3: null, priority: "NORMAL" },
      vehicles: [
        vehicle({ id: "m", status: "IN_MAINTENANCE" }),
        vehicle({ id: "x", insuranceExpiry: past(1) }),
        vehicle({ id: "ok" }),
      ],
      drivers: [
        driver({ id: "s", status: "SUSPENDED" }),
        driver({ id: "e", licenseExpiry: past(2) }),
        driver({ id: "o", status: "OFF_DUTY" }),
      ],
      activeTrips: [],
      now: NOW,
    });
    expect(availableDriverCount).toBe(0);
    expect(candidates.every((c) => !c.eligible)).toBe(true);
    expect(candidates.find((c) => c.vehicleId === "m")!.reasons.join(" "))
      .toContain("maintenance");
    expect(candidates.find((c) => c.vehicleId === "x")!.reasons.join(" "))
      .toContain("expired insurance");
    expect(candidates.find((c) => c.vehicleId === "ok")!.reasons.join(" "))
      .toContain("No eligible driver");
  });

  it("ranks the tightest sufficient fit first", () => {
    const { candidates } = evaluateCandidates({
      shipment: { weightKg: 800, volumeM3: null, priority: "URGENT" },
      vehicles: [
        vehicle({ id: "truck", type: "TRUCK", maxLoadKg: 5000 }),
        vehicle({ id: "van", maxLoadKg: 1000 }),
      ],
      drivers: [driver({})],
      activeTrips: [],
      now: NOW,
    });
    expect(candidates[0].vehicleId).toBe("van");
    expect(candidates[0].score).toBeGreaterThan(candidates[1].score);
  });

  it("evidence sent to the model contains no plate or driver name", () => {
    const { candidates, availableDriverCount } = evaluateCandidates({
      shipment: { weightKg: 100, volumeM3: null, priority: "NORMAL" },
      vehicles: [vehicle({ plateNumber: "SECRET-PLATE-9" })],
      drivers: [driver({ name: "Secret Driver Name" })],
      activeTrips: [],
      now: NOW,
    });
    const { facts } = dispatchFitEvidence({
      shipment: { weightKg: 100, volumeM3: null, priority: "NORMAL" },
      candidates,
      availableDriverCount,
    });
    const payload = JSON.stringify(facts);
    expect(payload).not.toContain("SECRET-PLATE-9");
    expect(payload).not.toContain("Secret Driver Name");
    expect(payload).toContain("Vehicle A");
  });
});

// ------------------------------------------------------------- Core 2 logic

describe("maintenance / exception detection", () => {
  const baseVehicle = {
    id: "v1", plateNumber: "KA-1000", type: "VAN", status: "AVAILABLE",
    isArchived: false, odometerKm: 120000,
    insuranceExpiry: future(200), registrationExpiry: future(200),
  };

  it("detects overdue service by date and by odometer", () => {
    const exceptions = detectExceptions({
      vehicles: [baseVehicle],
      maintenance: [
        {
          id: "m1", vehicleId: "v1", type: "ROUTINE", status: "SCHEDULED",
          scheduledDate: past(20), completedDate: null,
          odometerAtService: null, nextServiceKm: null, nextServiceDate: null,
        },
        {
          id: "m2", vehicleId: "v1", type: "ROUTINE", status: "COMPLETED",
          scheduledDate: past(90), completedDate: past(88),
          odometerAtService: 110000, nextServiceKm: 118000, nextServiceDate: null,
        },
      ],
      shipments: [],
      now: NOW,
    });
    const kinds = exceptions.map((e) => e.kind);
    expect(kinds).toContain("service-overdue");
    expect(kinds).toContain("service-due-odometer");
    expect(exceptions[0].severity).toBe(3);
  });

  it("missing odometer is reported as missing, never fabricated", () => {
    const exceptions = detectExceptions({
      vehicles: [baseVehicle],
      maintenance: [
        {
          id: "m1", vehicleId: "v1", type: "REPAIR", status: "COMPLETED",
          scheduledDate: past(10), completedDate: past(9),
          odometerAtService: null, nextServiceKm: null, nextServiceDate: null,
        },
      ],
      shipments: [],
      now: NOW,
    });
    const missing = exceptions.find((e) => e.kind === "missing-odometer")!;
    expect(missing).toBeDefined();
    expect(missing.factText).toContain("missing, not estimated");
    expect(missing.factText).not.toMatch(/\d{4,}\s*km/);
  });

  it("stale shipment threshold: 24h unchanged flagged, fresh update not", () => {
    const exceptions = detectExceptions({
      vehicles: [],
      maintenance: [],
      shipments: [
        {
          id: "s1", trackingCode: "FO-1", status: "IN_TRANSIT",
          updatedAt: past(2), lastHistoryAt: past(2),
        },
        {
          id: "s2", trackingCode: "FO-2", status: "IN_TRANSIT",
          updatedAt: NOW, lastHistoryAt: new Date(NOW.getTime() - 3600000),
        },
        {
          id: "s3", trackingCode: "FO-3", status: "DELIVERED",
          updatedAt: past(30), lastHistoryAt: past(30),
        },
      ],
      now: NOW,
    });
    expect(exceptions).toHaveLength(1);
    expect(exceptions[0].kind).toBe("stale-shipment");
    expect(exceptions[0].factText).not.toContain("FO-1");
    expect(exceptions[0].uiLabel).toContain("FO-1");
  });

  it("expired documents are urgent; empty fleet gives an honest empty brief", () => {
    const exceptions = detectExceptions({
      vehicles: [{ ...baseVehicle, insuranceExpiry: past(3) }],
      maintenance: [],
      shipments: [],
      now: NOW,
    });
    expect(exceptions[0].kind).toBe("document-expired");
    expect(exceptions[0].severity).toBe(3);

    const none = detectExceptions({
      vehicles: [baseVehicle], maintenance: [], shipments: [], now: NOW,
    });
    expect(none).toHaveLength(0);
    expect(maintenanceFallback(none).summary).toContain("No fleet exceptions");
  });
});

// ------------------------------------------------------- agent + gateway

const facts = [
  { id: "E1", text: "Shipment is 600 kg." },
  { id: "E2", text: "Vehicle A has 750 kg remaining." },
];
const fallback = {
  summary: "AI unavailable — verified data: Vehicle A fits.",
  suggestions: [{ text: "Consider Vehicle A.", evidenceIds: ["E2"] }],
};
const okReply = (text: string) => async () => ({
  text, provider: "openrouter" as const, model: "openrouter/free",
});

describe("grounded agent workflow", () => {
  it("accepts valid grounded output as live mode", async () => {
    const result = await runAgent({
      task: "Explain.",
      facts,
      fallback,
      complete: okReply(
        JSON.stringify({
          summary: "Vehicle A fits with room to spare.",
          suggestions: [{ text: "Use Vehicle A first.", evidenceIds: ["E1", "E2"] }],
        }),
      ),
    });
    expect(result.mode).toBe("live");
    expect(result.provider).toBe("openrouter");
  });

  it("unknown evidence ID falls back to deterministic data", async () => {
    const result = await runAgent({
      task: "Explain.",
      facts,
      fallback,
      complete: okReply(
        JSON.stringify({
          summary: "Made up.",
          suggestions: [{ text: "Use Vehicle Z.", evidenceIds: ["E99"] }],
        }),
      ),
    });
    expect(result.mode).toBe("fallback");
    expect(result.fallbackReason).toBe("invalid-output");
    expect(result.summary).toContain("verified data");
  });

  it("malformed JSON falls back", async () => {
    const result = await runAgent({
      task: "Explain.",
      facts,
      fallback,
      complete: okReply("not json at all"),
    });
    expect(result.mode).toBe("fallback");
    expect(result.fallbackReason).toBe("invalid-output");
  });

  it("empty facts never call the model", async () => {
    const complete = vi.fn(okReply("{}"));
    const result = await runAgent({
      task: "Explain.", facts: [], fallback, complete,
    });
    expect(complete).not.toHaveBeenCalled();
    expect(result.fallbackReason).toBe("no-data");
  });

  it("quota refusal skips the model and labels the fallback", async () => {
    const complete = vi.fn(okReply("{}"));
    const result = await runAgent({
      task: "Explain.",
      facts,
      fallback,
      complete,
      beforeModelCall: async () => false,
    });
    expect(complete).not.toHaveBeenCalled();
    expect(result.mode).toBe("fallback");
    expect(result.fallbackReason).toBe("quota");
  });

  it("validateAgentOutput rejects oversized summaries", () => {
    expect(() =>
      validateAgentOutput(
        JSON.stringify({
          summary: "x".repeat(701),
          suggestions: [{ text: "ok", evidenceIds: ["E1"] }],
        }),
        facts,
      ),
    ).toThrow();
  });
});

describe("model gateway", () => {
  const env = {
    AI_AGENTS_ENABLED: "true",
    AI_PROVIDER: "openrouter",
    OPENROUTER_API_KEY: "test-key",
    AI_FALLBACK_PROVIDER: "gemini",
    GEMINI_API_KEY: "test-key-2",
  };
  const jsonResponse = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const goodBody = {
    model: "some-model",
    choices: [{ message: { content: "{\"summary\":\"ok\",\"suggestions\":[]}" } }],
  };

  it("provider config requires a key and allowlisted name", () => {
    expect(providerConfig("openrouter", {})).toBeNull();
    expect(providerConfig("evil", { OPENROUTER_API_KEY: "k" })).toBeNull();
    expect(providerConfig("gemini", { GEMINI_API_KEY: "k" })?.model)
      .toBe("gemini-3.5-flash-lite");
    expect(providerConfig("groq", { GROQ_API_KEY: "k" })).toBeNull(); // model required
  });

  it("transient 5xx tries the fallback provider once", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, {}))
      .mockResolvedValueOnce(jsonResponse(200, goodBody));
    const result = await completeChat(
      { system: "s", user: "u" },
      env,
      fetcher as unknown as typeof fetch,
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.provider).toBe("gemini");
  });

  it("429 quota is never bypassed via another provider", async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse(429, {}));
    await expect(
      completeChat({ system: "s", user: "u" }, env, fetcher as unknown as typeof fetch),
    ).rejects.toMatchObject({ kind: "quota" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("401 auth failure is not retried either", async () => {
    const fetcher = vi.fn().mockResolvedValue(jsonResponse(401, {}));
    const err = await completeChat(
      { system: "s", user: "u" }, env, fetcher as unknown as typeof fetch,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiGatewayError);
    expect((err as AiGatewayError).kind).toBe("auth");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("disabled flag and missing key fail closed without any fetch", async () => {
    const fetcher = vi.fn();
    await expect(
      completeChat(
        { system: "s", user: "u" },
        { AI_AGENTS_ENABLED: "false", OPENROUTER_API_KEY: "k" },
        fetcher as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({ kind: "disabled" });
    await expect(
      completeChat({ system: "s", user: "u" }, {}, fetcher as unknown as typeof fetch),
    ).rejects.toMatchObject({ kind: "config" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

// ------------------------------------------------------------ quota + scope

describe("quota guard and delivery-brief scope", () => {
  it("quota allows below the limit and blocks at it", () => {
    expect(quotaAllows(0, 5)).toBe(true);
    expect(quotaAllows(4, 5)).toBe(true);
    expect(quotaAllows(5, 5)).toBe(false);
    expect(quotaLimits({})).toEqual({ perUserDaily: 5, globalDaily: 30 });
    expect(
      quotaLimits({ AI_PER_USER_DAILY_LIMIT: "2", AI_GLOBAL_DAILY_LIMIT: "9" }),
    ).toEqual({ perUserDaily: 2, globalDaily: 9 });
    expect(quotaDayKey(NOW)).toBe("2026-12-27");
  });

  it("customer sees only own shipment brief; driver and fleet roles cannot", () => {
    const shipment = { customerId: "cust-1" };
    expect(canViewDeliveryBrief({ id: "cust-1", role: "CUSTOMER" }, shipment)).toBe(true);
    expect(canViewDeliveryBrief({ id: "cust-2", role: "CUSTOMER" }, shipment)).toBe(false);
    expect(canViewDeliveryBrief({ id: "d1", role: "DRIVER" }, shipment)).toBe(false);
    expect(canViewDeliveryBrief({ id: "f1", role: "FLEET_MANAGER" }, shipment)).toBe(false);
    expect(canViewDeliveryBrief({ id: "a1", role: "ADMIN" }, shipment)).toBe(true);
    expect(canViewDeliveryBrief({ id: "x1", role: "DISPATCHER" }, shipment)).toBe(true);
  });
});
