import type { Shipment } from "@prisma/client";
import type { CurrentUser } from "./session";

/** Hide the delivery PIN from the driver (the receiver must read it out)
 *  and from anyone who is not the owning customer or staff. */
export function serializeShipment<T extends Shipment>(s: T, viewer: CurrentUser | null): T {
  const canSeePin =
    viewer != null &&
    (viewer.id === s.customerId || ["ADMIN", "DISPATCHER", "FLEET_MANAGER"].includes(viewer.role));
  if (canSeePin) return s;
  return { ...s, deliveryPin: null };
}
