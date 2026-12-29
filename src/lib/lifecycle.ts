/**
 * Shipment lifecycle state machine — validated on the server, no skipping.
 *
 * REQUESTED → CONFIRMED → ASSIGNED → PICKED_UP → IN_TRANSIT
 *           → OUT_FOR_DELIVERY → DELIVERED
 * Side exits: CANCELLED (before pickup), FAILED_DELIVERY (driver, with a
 * reason; dispatcher reschedules back to CONFIRMED/ASSIGNED or RETURNED),
 * RETURNED.
 */
import type { ShipmentStatus } from "@prisma/client";

export const TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  REQUESTED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["PICKED_UP", "CONFIRMED", "CANCELLED"], // CONFIRMED = unassigned
  PICKED_UP: ["IN_TRANSIT", "FAILED_DELIVERY"],
  IN_TRANSIT: ["OUT_FOR_DELIVERY", "FAILED_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED", "FAILED_DELIVERY"],
  FAILED_DELIVERY: ["CONFIRMED", "ASSIGNED", "RETURNED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
  RETURNED: [],
};

export function canTransition(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export const STATUS_LABELS: Record<ShipmentStatus, string> = {
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  ASSIGNED: "Assigned",
  PICKED_UP: "Picked up",
  IN_TRANSIT: "In transit",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  FAILED_DELIVERY: "Failed delivery",
  RETURNED: "Returned",
};

/** The next forward step a driver takes, or null when there is none. */
export function nextDriverStep(status: ShipmentStatus): ShipmentStatus | null {
  switch (status) {
    case "ASSIGNED":
      return "PICKED_UP";
    case "PICKED_UP":
      return "IN_TRANSIT";
    case "IN_TRANSIT":
      return "OUT_FOR_DELIVERY";
    case "OUT_FOR_DELIVERY":
      return "DELIVERED";
    default:
      return null;
  }
}

export const ACTIVE_STATUSES: ShipmentStatus[] = [
  "REQUESTED",
  "CONFIRMED",
  "ASSIGNED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "FAILED_DELIVERY",
];
