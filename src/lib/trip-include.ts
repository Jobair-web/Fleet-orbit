import type { Prisma } from "@prisma/client";
import { countsTowardLoad, sumLoad } from "./capacity";

export const tripInclude = {
  vehicle: true,
  driver: { include: { user: { select: { id: true, name: true, phone: true, email: true } } } },
  shipments: {
    orderBy: { stopOrder: "asc" as const },
    include: {
      shipment: {
        include: { customer: { select: { id: true, name: true, phone: true } } },
      },
    },
  },
  locationPings: { orderBy: { recordedAt: "desc" as const }, take: 1 },
} satisfies Prisma.TripInclude;

export function withLoad<T extends { shipments: { shipment: { weightKg: number; volumeM3: number | null; status: string } }[] }>(trip: T) {
  const load = sumLoad(trip.shipments.map((s) => s.shipment).filter((s) => countsTowardLoad(s.status)));
  return { ...trip, loadKg: load.weightKg, loadVolumeM3: load.volumeM3 };
}

