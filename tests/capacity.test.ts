import { describe, expect, it } from "vitest";
import {
  countsTowardLoad,
  driverBlockReason,
  evaluateCapacity,
  sumLoad,
  vehicleBlockReason,
} from "@/lib/capacity";

const van = { plateNumber: "KA-1234", maxLoadKg: 1000, maxVolumeM3: 6 };
const truck = { plateNumber: "DHAKA-METRO-TA-4521", maxLoadKg: 5000, maxVolumeM3: 22 };
const load = (weightKg: number, volumeM3 = 0) => ({ weightKg, volumeM3 });

describe("capacity rule — weight", () => {
  it("allows an exact fit (total == max)", () => {
    const r = evaluateCapacity(van, load(600), load(400));
    expect(r.ok).toBe(true);
    expect(r.remainingKg).toBe(0);
    expect(r.overByKg).toBe(0);
  });

  it("rejects 1 kg over with the precise spec message", () => {
    const r = evaluateCapacity(
      { plateNumber: "KA-1234", maxLoadKg: 1500, maxVolumeM3: null },
      load(1200),
      load(400),
    );
    expect(r.ok).toBe(false);
    expect(r.overByKg).toBe(100);
    expect(r.message).toBe(
      "Vehicle KA-1234 can carry 1,500 kg. Current load 1,200 kg + this shipment 400 kg = 1,600 kg. Over by 100 kg.",
    );
    const oneOver = evaluateCapacity(van, load(999), load(2));
    expect(oneOver.ok).toBe(false);
    expect(oneOver.overByKg).toBe(1);
  });

  it("sums multiple shipments on the same trip", () => {
    const current = sumLoad([
      { weightKg: 300, volumeM3: 1 },
      { weightKg: 450, volumeM3: 2 },
      { weightKg: 200, volumeM3: null },
    ]);
    expect(current).toEqual({ weightKg: 950, volumeM3: 3 });
    expect(evaluateCapacity(van, current, load(50)).ok).toBe(true);
    expect(evaluateCapacity(van, current, load(51)).ok).toBe(false);
  });

  it("enforces volume when the vehicle has a volume limit", () => {
    const r = evaluateCapacity(van, load(100, 5.5), load(100, 1));
    expect(r.ok).toBe(false);
    expect(r.overByM3).toBeCloseTo(0.5);
    expect(r.message).toContain("m³");
    // No volume limit configured → volume never blocks.
    expect(
      evaluateCapacity({ ...van, maxVolumeM3: null }, load(100, 50), load(100, 50)).ok,
    ).toBe(true);
  });

  it("weight edit after assignment: new weight must still fit with the rest of the load", () => {
    // Trip carries A=500 + B=400 on the 1000 kg van. Editing B to 500 fits
    // exactly; editing B to 501 must be rejected (others=500, adding=501).
    const others = load(500);
    expect(evaluateCapacity(van, others, load(500)).ok).toBe(true);
    const rejected = evaluateCapacity(van, others, load(501));
    expect(rejected.ok).toBe(false);
    expect(rejected.overByKg).toBe(1);
  });

  it("vehicle swap: whole trip load must fit the replacement vehicle", () => {
    const tripLoad = load(1100, 4);
    const small = evaluateCapacity(van, load(0), tripLoad, "this trip's load");
    expect(small.ok).toBe(false);
    expect(small.message).toContain("this trip's load 1,100 kg");
    expect(evaluateCapacity(truck, load(0), tripLoad, "this trip's load").ok).toBe(true);
  });

  it("delivered/cancelled/returned shipments no longer count toward load", () => {
    expect(countsTowardLoad("ASSIGNED")).toBe(true);
    expect(countsTowardLoad("IN_TRANSIT")).toBe(true);
    expect(countsTowardLoad("DELIVERED")).toBe(false);
    expect(countsTowardLoad("CANCELLED")).toBe(false);
    expect(countsTowardLoad("RETURNED")).toBe(false);
  });
});

describe("Checkpoint 1 scenario (logic level, same functions the DB service calls)", () => {
  it("800 kg → 1,000 kg van OK; +300 kg same trip rejected; bigger truck OK", () => {
    // Step 1: create 800 kg shipment, assign to available driver + 1000 kg van.
    const first = evaluateCapacity(van, load(0), load(800));
    expect(first.ok).toBe(true);

    // Step 2: another 300 kg shipment added to the SAME trip → rejected.
    const second = evaluateCapacity(van, load(800), load(300));
    expect(second.ok).toBe(false);
    expect(second.overByKg).toBe(100);
    expect(second.message).toContain("Over by 100 kg");

    // Step 3: assign the 300 kg shipment to a bigger truck → success.
    expect(evaluateCapacity(truck, load(0), load(300)).ok).toBe(true);
  });
});

describe("concurrent assignment race (serialized-lock simulation)", () => {
  it("two dispatchers racing for the last capacity: only one wins", async () => {
    // The real service takes SELECT ... FOR UPDATE on the vehicle row inside
    // a transaction, so the second assignment re-reads the load after the
    // first commits. This test simulates that serialization with a mutex
    // around the same read-check-write sequence the service performs.
    let currentLoadKg = 700; // van already carrying 700 / 1000 kg
    let chain: Promise<unknown> = Promise.resolve();
    const withLock = <T>(fn: () => Promise<T>): Promise<T> => {
      const run = chain.then(fn, fn);
      chain = run.catch(() => undefined);
      return run;
    };
    const tryAssign = (kg: number) =>
      withLock(async () => {
        const snapshot = currentLoadKg; // re-read inside the lock
        await new Promise((r) => setTimeout(r, 5)); // simulated DB latency
        const result = evaluateCapacity(van, load(snapshot), load(kg));
        if (result.ok) currentLoadKg = snapshot + kg;
        return result;
      });

    // Both want 200 kg; only 300 kg remains, so exactly one may succeed.
    const [a, b] = await Promise.all([tryAssign(200), tryAssign(200)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(currentLoadKg).toBe(900);
    expect(currentLoadKg).toBeLessThanOrEqual(van.maxLoadKg);
  });
});

describe("eligibility blocks", () => {
  const future = new Date(Date.now() + 365 * 86400000);
  const past = new Date(Date.now() - 86400000);

  it("blocks a vehicle in maintenance / out of service / archived", () => {
    const base = {
      plateNumber: "CTG-1001",
      isArchived: false,
      insuranceExpiry: future,
      registrationExpiry: future,
    };
    expect(vehicleBlockReason({ ...base, status: "AVAILABLE" })).toBeNull();
    expect(vehicleBlockReason({ ...base, status: "IN_MAINTENANCE" })).toContain("maintenance");
    expect(vehicleBlockReason({ ...base, status: "OUT_OF_SERVICE" })).toContain("out of service");
    expect(vehicleBlockReason({ ...base, status: "AVAILABLE", isArchived: true })).toContain("archived");
  });

  it("blocks expired insurance and expired registration", () => {
    const base = { plateNumber: "CTG-1002", status: "AVAILABLE", isArchived: false };
    expect(
      vehicleBlockReason({ ...base, insuranceExpiry: past, registrationExpiry: future }),
    ).toContain("expired insurance");
    expect(
      vehicleBlockReason({ ...base, insuranceExpiry: future, registrationExpiry: past }),
    ).toContain("expired registration");
  });

  it("blocks a driver with an expired license, suspended, off duty, or deactivated", () => {
    const base = {
      name: "Kamrul",
      status: "AVAILABLE",
      isArchived: false,
      licenseExpiry: future,
      userIsActive: true,
    };
    expect(driverBlockReason(base)).toBeNull();
    expect(driverBlockReason({ ...base, licenseExpiry: past })).toContain("license expired");
    expect(driverBlockReason({ ...base, status: "SUSPENDED" })).toContain("suspended");
    expect(driverBlockReason({ ...base, status: "OFF_DUTY" })).toContain("off duty");
    expect(driverBlockReason({ ...base, userIsActive: false })).toContain("deactivated");
    expect(driverBlockReason({ ...base, status: "ON_TRIP" })).toContain("already on a trip");
    // …but adding to the driver's own started trip is allowed.
    expect(driverBlockReason({ ...base, status: "ON_TRIP" }, new Date(), { allowOnTrip: true })).toBeNull();
  });
});
