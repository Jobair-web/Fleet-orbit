import { NextResponse, type NextRequest } from "next/server";
import type { Prisma, ShipmentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handle, forbidden, notFound, unprocessable } from "@/lib/errors";
import { requireUser, DISPATCH_ROLES } from "@/lib/session";
import { shipmentCreateSchema } from "@/lib/validation";
import { generateDeliveryPin, generateTrackingCode, pageResult, paginationParams } from "@/lib/utils";
import { recordStatusChange } from "@/lib/events";
import { serializeShipment } from "@/lib/serialize";

export const dynamic = "force-dynamic";

const STATUSES: ShipmentStatus[] = [
  "REQUESTED", "CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT",
  "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "FAILED_DELIVERY", "RETURNED",
];

/** List shipments — scoped by role: customers see only their own, drivers
 *  only shipments on their trips, staff see all. Filters + pagination. */
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser();
  const url = new URL(req.url);
  const { page, pageSize, skip, take } = paginationParams(url);

  const where: Prisma.ShipmentWhereInput = {};
  if (user.role === "CUSTOMER") where.customerId = user.id;
  if (user.role === "DRIVER") {
    const profile = await prisma.driverProfile.findUnique({ where: { userId: user.id } });
    where.tripShipment = { trip: { driverId: profile?.id ?? "__none__" } };
  }
  const status = url.searchParams.get("status");
  if (status && STATUSES.includes(status as ShipmentStatus)) where.status = status as ShipmentStatus;
  const priority = url.searchParams.get("priority");
  if (priority === "NORMAL" || priority === "URGENT") where.priority = priority;
  const customerId = url.searchParams.get("customerId");
  if (customerId && DISPATCH_ROLES.includes(user.role)) where.customerId = customerId;
  const q = url.searchParams.get("q")?.trim();
  if (q) {
    where.OR = [
      { trackingCode: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { pickupAddress: { contains: q, mode: "insensitive" } },
      { dropoffAddress: { contains: q, mode: "insensitive" } },
      { customer: { name: { contains: q, mode: "insensitive" } } },
    ];
  }
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (from || to) {
    where.scheduledPickupAt = {
      ...(from ? { gte: new Date(from) } : {}),
      ...(to ? { lte: new Date(to) } : {}),
    };
  }

  const [items, total] = await Promise.all([
    prisma.shipment.findMany({
      where,
      orderBy: [{ priority: "desc" }, { scheduledPickupAt: "asc" }],
      skip,
      take,
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true } },
        tripShipment: {
          include: {
            trip: {
              select: {
                id: true, tripCode: true, status: true,
                vehicle: { select: { plateNumber: true, type: true } },
                driver: { select: { id: true, user: { select: { name: true } } } },
              },
            },
          },
        },
      },
    }),
    prisma.shipment.count({ where }),
  ]);
  return NextResponse.json(
    pageResult(items.map((s) => serializeShipment(s, user)), total, page, pageSize),
  );
});

/**
 * Create a shipment.
 * - Customer: a delivery REQUEST (status REQUESTED) for themselves.
 * - Dispatcher/Admin: created already CONFIRMED, optionally for a customer.
 */
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(["ADMIN", "DISPATCHER", "CUSTOMER"]);
  const body = shipmentCreateSchema.parse(await req.json());

  let customerId = user.id;
  if (user.role !== "CUSTOMER") {
    if (!body.customerId) throw unprocessable("Choose the customer this shipment belongs to.");
    const customer = await prisma.user.findUnique({ where: { id: body.customerId } });
    if (!customer || customer.role !== "CUSTOMER") throw notFound("Customer");
    if (!customer.isActive) throw unprocessable("That customer account is deactivated.");
    customerId = customer.id;
  } else if (body.customerId && body.customerId !== user.id) {
    throw forbidden("Customers can only create shipments for themselves.");
  }

  const status = user.role === "CUSTOMER" ? "REQUESTED" : "CONFIRMED";
  // Tracking code is unique; retry a few times on the rare collision.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const shipment = await prisma.$transaction(async (tx) => {
        const created = await tx.shipment.create({
          data: {
            trackingCode: generateTrackingCode(),
            customerId,
            createdById: user.id,
            pickupAddress: body.pickupAddress,
            pickupLat: body.pickupLat,
            pickupLng: body.pickupLng,
            pickupContactName: body.pickupContactName,
            pickupContactPhone: body.pickupContactPhone,
            dropoffAddress: body.dropoffAddress,
            dropoffLat: body.dropoffLat,
            dropoffLng: body.dropoffLng,
            dropoffContactName: body.dropoffContactName,
            dropoffContactPhone: body.dropoffContactPhone,
            description: body.description,
            weightKg: body.weightKg,
            volumeM3: body.volumeM3 ?? undefined,
            priority: body.priority,
            scheduledPickupAt: body.scheduledPickupAt,
            expectedDeliveryAt: body.expectedDeliveryAt ?? undefined,
            notes: body.notes ?? undefined,
            deliveryPin: generateDeliveryPin(),
            status,
          },
        });
        await recordStatusChange(tx, {
          shipmentId: created.id,
          trackingCode: created.trackingCode,
          customerId,
          from: null,
          to: status,
          changedById: user.id,
          note:
            status === "REQUESTED"
              ? "Delivery request submitted by customer. Waiting for dispatcher confirmation."
              : "Shipment created by dispatcher.",
          notifyCustomer: status === "CONFIRMED",
        });
        if (status === "REQUESTED") {
          const dispatchers = await tx.user.findMany({
            where: { role: { in: ["DISPATCHER", "ADMIN"] }, isActive: true },
            select: { id: true },
          });
          for (const d of dispatchers) {
            await tx.notification.create({
              data: {
                userId: d.id,
                title: `New delivery request ${created.trackingCode}`,
                body: `${body.description} · ${body.weightKg} kg · ${body.pickupAddress} → ${body.dropoffAddress}`,
                link: `/shipments/${created.id}`,
              },
            });
          }
        }
        return created;
      });
      return NextResponse.json({ shipment: serializeShipment(shipment, user) }, { status: 201 });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "P2002" && attempt < 4) continue;
      throw err;
    }
  }
  throw unprocessable("Could not generate a unique tracking code. Please try again.");
});
