import type { Prisma, PrismaClient, ShipmentStatus } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/** Write an audit-log entry. Accepts a transaction client so the audit row
 *  commits or rolls back together with the change it describes. */
export async function writeAudit(
  db: Db,
  actorId: string | null,
  action: string,
  entity: string,
  entityId: string,
  meta?: Record<string, unknown>,
) {
  await db.auditLog.create({
    data: {
      actorId,
      action,
      entity,
      entityId,
      meta: meta ? (meta as Prisma.InputJsonValue) : undefined,
    },
  });
}

export async function notify(
  db: Db,
  userId: string,
  title: string,
  body: string,
  link?: string,
) {
  await db.notification.create({ data: { userId, title, body, link } });
}

/**
 * Record a shipment status change: immutable history row + audit entry +
 * customer notification. Caller updates Shipment.status in the same
 * transaction.
 */
export async function recordStatusChange(
  db: Db,
  args: {
    shipmentId: string;
    trackingCode: string;
    customerId: string;
    from: ShipmentStatus | null;
    to: ShipmentStatus;
    changedById: string | null;
    note?: string;
    lat?: number | null;
    lng?: number | null;
    notifyCustomer?: boolean;
  },
) {
  await db.shipmentStatusHistory.create({
    data: {
      shipmentId: args.shipmentId,
      status: args.to,
      changedById: args.changedById,
      note: args.note,
      lat: args.lat ?? undefined,
      lng: args.lng ?? undefined,
    },
  });
  await writeAudit(db, args.changedById, `shipment.status.${args.to}`, "Shipment", args.shipmentId, {
    trackingCode: args.trackingCode,
    from: args.from,
    to: args.to,
    note: args.note ?? null,
  });
  if (args.notifyCustomer !== false && args.changedById !== args.customerId) {
    await notify(
      db,
      args.customerId,
      `Shipment ${args.trackingCode}: ${args.to.replaceAll("_", " ").toLowerCase()}`,
      args.note ?? `Your shipment is now ${args.to.replaceAll("_", " ").toLowerCase()}.`,
      `/shipments/${args.shipmentId}`,
    );
  }
}
