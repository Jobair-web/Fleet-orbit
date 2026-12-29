import { describe, expect, it } from "vitest";
import { canTransition, nextDriverStep } from "@/lib/lifecycle";

describe("shipment lifecycle state machine", () => {
  it("allows the happy path with no skipping", () => {
    expect(canTransition("REQUESTED", "CONFIRMED")).toBe(true);
    expect(canTransition("CONFIRMED", "ASSIGNED")).toBe(true);
    expect(canTransition("ASSIGNED", "PICKED_UP")).toBe(true);
    expect(canTransition("PICKED_UP", "IN_TRANSIT")).toBe(true);
    expect(canTransition("IN_TRANSIT", "OUT_FOR_DELIVERY")).toBe(true);
    expect(canTransition("OUT_FOR_DELIVERY", "DELIVERED")).toBe(true);
  });

  it("rejects skipped and backwards transitions", () => {
    expect(canTransition("REQUESTED", "ASSIGNED")).toBe(false);
    expect(canTransition("CONFIRMED", "PICKED_UP")).toBe(false);
    expect(canTransition("ASSIGNED", "DELIVERED")).toBe(false);
    expect(canTransition("PICKED_UP", "DELIVERED")).toBe(false);
    expect(canTransition("DELIVERED", "IN_TRANSIT")).toBe(false);
    expect(canTransition("CANCELLED", "CONFIRMED")).toBe(false);
    expect(canTransition("RETURNED", "ASSIGNED")).toBe(false);
  });

  it("side exits: cancel before pickup, failed delivery, reschedule, return", () => {
    expect(canTransition("REQUESTED", "CANCELLED")).toBe(true);
    expect(canTransition("CONFIRMED", "CANCELLED")).toBe(true);
    expect(canTransition("ASSIGNED", "CANCELLED")).toBe(true);
    expect(canTransition("PICKED_UP", "CANCELLED")).toBe(false);
    expect(canTransition("OUT_FOR_DELIVERY", "FAILED_DELIVERY")).toBe(true);
    expect(canTransition("FAILED_DELIVERY", "CONFIRMED")).toBe(true); // reschedule
    expect(canTransition("FAILED_DELIVERY", "RETURNED")).toBe(true);
  });

  it("driver next step follows the chain", () => {
    expect(nextDriverStep("ASSIGNED")).toBe("PICKED_UP");
    expect(nextDriverStep("PICKED_UP")).toBe("IN_TRANSIT");
    expect(nextDriverStep("IN_TRANSIT")).toBe("OUT_FOR_DELIVERY");
    expect(nextDriverStep("OUT_FOR_DELIVERY")).toBe("DELIVERED");
    expect(nextDriverStep("DELIVERED")).toBeNull();
    expect(nextDriverStep("REQUESTED")).toBeNull();
  });
});
