/**
 * Customer Delivery Brief (stretch agent) — pure helpers.
 *
 * Summarizes only the recorded status timeline and proof-of-delivery
 * presence for the customer's OWN shipment. No GPS, addresses, phone
 * numbers, driver names or delivery PIN ever reach the model, and no ETA
 * or signature is invented.
 */
import type { DeterministicFallback, EvidenceFact } from "./agent";

export interface BriefActor {
  id: string;
  role: string;
}

/** Who may request a delivery brief for a shipment (checked server-side). */
export function canViewDeliveryBrief(
  actor: BriefActor,
  shipment: { customerId: string },
): boolean {
  if (actor.role === "ADMIN" || actor.role === "DISPATCHER") return true;
  return actor.role === "CUSTOMER" && actor.id === shipment.customerId;
}

export interface DeliveryBriefInput {
  status: string;
  priority: string;
  weightKg: number;
  history: { status: string; createdAt: Date }[];
  hasProofOfDelivery: boolean;
  proofOtpVerified: boolean;
  deliveredAt: Date | null;
}

const STATUS_LABEL: Record<string, string> = {
  REQUESTED: "request received, waiting for dispatch confirmation",
  CONFIRMED: "confirmed, waiting for a driver and vehicle",
  ASSIGNED: "assigned to a driver and vehicle",
  PICKED_UP: "picked up",
  IN_TRANSIT: "in transit",
  OUT_FOR_DELIVERY: "out for delivery",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
  FAILED_DELIVERY: "delivery attempted but failed; dispatch will reschedule or return it",
  RETURNED: "returned",
};

export function deliveryBriefEvidence(
  input: DeliveryBriefInput,
): EvidenceFact[] {
  const facts: EvidenceFact[] = [
    {
      id: "E1",
      text:
        `Current recorded status: ${input.status.replaceAll("_", " ")} ` +
        `(${STATUS_LABEL[input.status] ?? "status recorded"}). ` +
        `Priority ${input.priority}, weight ${input.weightKg.toLocaleString()} kg.`,
    },
  ];
  const steps = input.history.slice(-6);
  steps.forEach((step, i) => {
    facts.push({
      id: `E${i + 2}`,
      text: `Recorded step: ${step.status.replaceAll("_", " ")} on ${step.createdAt.toISOString().slice(0, 10)}.`,
    });
  });
  facts.push({
    id: `E${steps.length + 2}`,
    text: input.hasProofOfDelivery
      ? `A proof of delivery is recorded${input.proofOtpVerified ? " and the receiver PIN was verified" : ""}${input.deliveredAt ? `; delivered on ${input.deliveredAt.toISOString().slice(0, 10)}` : ""}.`
      : "No proof of delivery is recorded yet.",
  });
  return facts;
}

export function deliveryBriefFallback(
  input: DeliveryBriefInput,
  facts: EvidenceFact[],
): DeterministicFallback {
  const last = input.history[input.history.length - 1];
  return {
    summary:
      `AI unavailable — verified data: your shipment is currently ` +
      `${STATUS_LABEL[input.status] ?? input.status.replaceAll("_", " ")}` +
      (last ? ` (last recorded update ${last.createdAt.toISOString().slice(0, 10)})` : "") +
      `. ${input.hasProofOfDelivery ? "Proof of delivery is recorded." : "No proof of delivery is recorded yet."}`,
    suggestions: [
      {
        text:
          input.status === "DELIVERED"
            ? "Delivery is complete; the proof of delivery is on this page."
            : "Watch this page for the next recorded status update; dispatch confirms each step.",
        evidenceIds: [facts[0].id],
      },
    ],
  };
}
