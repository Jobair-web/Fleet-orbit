/**
 * AI agent services — SERVER ONLY.
 *
 * Each service: scoped DB read (actor derived from the verified session by
 * the route handler; role + ownership re-checked here) → deterministic
 * computation → grounded model explanation (or labelled fallback) →
 * metadata-only audit. Agents are read-only: they never assign, write,
 * approve, delete or message. Real actions stay in the existing flows.
 */
import { prisma } from "@/lib/prisma";
import { forbidden, notFound, unprocessable } from "@/lib/errors";
import type { CurrentUser } from "@/lib/session";
import { runAgent, type AgentResult } from "./agent";
import { aiConfigured } from "./gateway";
import {
  dispatchFitEvidence,
  dispatchFitFallback,
  evaluateCandidates,
  type FitCandidate,
} from "./dispatch-fit";
import {
  detectExceptions,
  maintenanceEvidence,
  maintenanceFallback,
  type FleetException,
} from "./maintenance-brief";
import {
  canViewDeliveryBrief,
  deliveryBriefEvidence,
  deliveryBriefFallback,
} from "./delivery-brief";
import { recordAgentRun, reserveAiQuota } from "./quota";

export interface AgentEnvelope<T> {
  result: AgentResult;
  data: T;
  quotaExceeded: boolean;
}

/**
 * Shared run wrapper: reserve quota only when a live call will really
 * happen (AI configured + facts present), then audit metadata.
 */
async function execute<T>(args: {
  actor: CurrentUser;
  agentName: "dispatch-fit" | "maintenance-brief" | "delivery-brief";
  task: string;
  facts: Parameters<typeof runAgent>[0]["facts"];
  fallback: Parameters<typeof runAgent>[0]["fallback"];
  data: T;
}): Promise<AgentEnvelope<T>> {
  const started = Date.now();
  let quotaExceeded = false;
  const result = await runAgent({
    task: args.task,
    facts: args.facts,
    fallback: args.fallback,
    beforeModelCall: async () => {
      // Fallback demos must never burn quota or be blocked by it.
      if (!aiConfigured()) return true; // gateway will report not-configured
      try {
        const reservation = await reserveAiQuota(args.actor.id);
        if (!reservation.ok) quotaExceeded = true;
        return reservation.ok;
      } catch {
        // Quota store unavailable (e.g. migration not run yet): do not make
        // an unguarded live call — deterministic fallback instead.
        quotaExceeded = true;
        return false;
      }
    },
  });
  await recordAgentRun({
    actorId: args.actor.id,
    agentName: args.agentName,
    mode: result.mode,
    provider: result.provider,
    model: result.model,
    status:
      result.mode === "live"
        ? "completed"
        : result.fallbackReason === "quota"
          ? "quota"
          : result.fallbackReason === "no-data"
            ? "no-data"
            : "fallback",
    durationMs: Date.now() - started,
  });
  return { result, data: args.data, quotaExceeded };
}

// ---------------------------------------------------------- Core 1: dispatch

export interface DispatchFitData {
  shipment: {
    id: string;
    trackingCode: string;
    weightKg: number;
    volumeM3: number | null;
    priority: string;
    status: string;
  };
  candidates: FitCandidate[];
  availableDriverCount: number;
}

export async function runDispatchFit(
  actor: CurrentUser,
  shipmentId: string,
): Promise<AgentEnvelope<DispatchFitData>> {
  if (!["ADMIN", "DISPATCHER"].includes(actor.role)) {
    throw forbidden("The dispatch fit agent is for dispatchers and admins.");
  }
  const shipment = await prisma.shipment.findUnique({
    where: { id: shipmentId },
    select: {
      id: true, trackingCode: true, weightKg: true, volumeM3: true,
      priority: true, status: true, tripShipment: { select: { id: true } },
    },
  });
  if (!shipment) throw notFound("Shipment");
  if (shipment.tripShipment) {
    throw unprocessable(
      `Shipment ${shipment.trackingCode} is already on a trip. Unassign it before finding a vehicle.`,
    );
  }
  if (!["CONFIRMED", "FAILED_DELIVERY"].includes(shipment.status)) {
    throw unprocessable(
      `Shipment ${shipment.trackingCode} is ${shipment.status}; only CONFIRMED shipments can be assigned. Confirm it first.`,
    );
  }

  const [vehicles, drivers, activeTrips] = await Promise.all([
    prisma.vehicle.findMany({ where: { isArchived: false }, orderBy: { plateNumber: "asc" } }),
    prisma.driverProfile.findMany({
      where: { isArchived: false },
      include: { user: { select: { name: true, isActive: true } } },
    }),
    prisma.trip.findMany({
      where: { status: { in: ["PLANNED", "STARTED"] } },
      include: {
        shipments: {
          include: {
            shipment: { select: { weightKg: true, volumeM3: true, status: true } },
          },
        },
      },
    }),
  ]);

  const activeDriverIds = new Set(activeTrips.map((t) => t.driverId));
  const { candidates, availableDriverCount } = evaluateCandidates({
    shipment,
    vehicles,
    drivers: drivers.map((d) => ({
      id: d.id,
      name: d.user.name,
      status: d.status,
      isArchived: d.isArchived,
      licenseExpiry: d.licenseExpiry,
      userIsActive: d.user.isActive,
      rating: d.rating,
      hasActiveTrip: activeDriverIds.has(d.id),
    })),
    activeTrips: activeTrips.map((t) => ({
      id: t.id,
      tripCode: t.tripCode,
      vehicleId: t.vehicleId,
      driverId: t.driverId,
      status: t.status,
      shipments: t.shipments.map((s) => s.shipment),
    })),
  });

  const { facts, labelByVehicleId } = dispatchFitEvidence({
    shipment,
    candidates,
    availableDriverCount,
  });

  return execute({
    actor,
    agentName: "dispatch-fit",
    task:
      "Explain which eligible vehicle the dispatcher should consider first for this shipment and why, " +
      "using remaining capacity, how full the vehicle would be, and whether it is free or already on a trip. " +
      "Do not promise delivery times and do not claim the assignment is done.",
    facts,
    fallback: dispatchFitFallback({ shipment, candidates, labelByVehicleId }),
    data: {
      shipment: {
        id: shipment.id,
        trackingCode: shipment.trackingCode,
        weightKg: shipment.weightKg,
        volumeM3: shipment.volumeM3,
        priority: shipment.priority,
        status: shipment.status,
      },
      candidates,
      availableDriverCount,
    },
  });
}

// ------------------------------------------------------- Core 2: maintenance

export interface MaintenanceBriefData {
  exceptions: FleetException[];
  counts: { total: number; urgent: number; overdue: number; documents: number; stale: number; missing: number };
}

export async function runMaintenanceBrief(
  actor: CurrentUser,
): Promise<AgentEnvelope<MaintenanceBriefData>> {
  if (!["ADMIN", "FLEET_MANAGER"].includes(actor.role)) {
    throw forbidden("The maintenance brief is for fleet managers and admins.");
  }
  const [vehicles, maintenance, shipments] = await Promise.all([
    prisma.vehicle.findMany({ where: { isArchived: false }, orderBy: { plateNumber: "asc" } }),
    prisma.maintenanceRecord.findMany({
      orderBy: { scheduledDate: "asc" },
      take: 500,
    }),
    prisma.shipment.findMany({
      where: {
        status: {
          in: ["ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "FAILED_DELIVERY"],
        },
      },
      select: {
        id: true, trackingCode: true, status: true, updatedAt: true,
        statusHistory: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
      take: 300,
    }),
  ]);

  const exceptions = detectExceptions({
    vehicles,
    maintenance,
    shipments: shipments.map((s) => ({
      id: s.id,
      trackingCode: s.trackingCode,
      status: s.status,
      updatedAt: s.updatedAt,
      lastHistoryAt: s.statusHistory[0]?.createdAt ?? null,
    })),
  });

  const counts = {
    total: exceptions.length,
    urgent: exceptions.filter((e) => e.severity === 3).length,
    overdue: exceptions.filter((e) => e.kind.startsWith("service-")).length,
    documents: exceptions.filter((e) => e.kind.startsWith("document-")).length,
    stale: exceptions.filter((e) => e.kind === "stale-shipment").length,
    missing: exceptions.filter(
      (e) => e.kind === "missing-odometer" || e.kind === "maintenance-no-open-record",
    ).length,
  };

  return execute({
    actor,
    agentName: "maintenance-brief",
    task:
      "Draft a short administrative follow-up checklist for the fleet manager from these recorded exceptions, " +
      "most urgent first. Never declare a vehicle roadworthy, safe or unsafe, never invent faults or readings, " +
      "and say clearly when information is missing.",
    facts: maintenanceEvidence(exceptions),
    fallback: maintenanceFallback(exceptions),
    data: { exceptions, counts },
  });
}

// ------------------------------------------------- Stretch: delivery brief

export interface DeliveryBriefData {
  shipment: { id: string; trackingCode: string; status: string };
}

export async function runDeliveryBrief(
  actor: CurrentUser,
  shipmentId: string,
): Promise<AgentEnvelope<DeliveryBriefData>> {
  const shipment = await prisma.shipment.findUnique({
    where: { id: shipmentId },
    select: {
      id: true, trackingCode: true, status: true, priority: true,
      weightKg: true, customerId: true, deliveredAt: true,
      statusHistory: {
        orderBy: { createdAt: "asc" },
        select: { status: true, createdAt: true },
      },
      proofOfDelivery: { select: { otpVerified: true } },
    },
  });
  if (!shipment) throw notFound("Shipment");
  if (!canViewDeliveryBrief(actor, shipment)) {
    throw forbidden("This shipment is not yours to view.");
  }

  const input = {
    status: shipment.status,
    priority: shipment.priority,
    weightKg: shipment.weightKg,
    history: shipment.statusHistory,
    hasProofOfDelivery: shipment.proofOfDelivery !== null,
    proofOtpVerified: shipment.proofOfDelivery?.otpVerified ?? false,
    deliveredAt: shipment.deliveredAt,
  };
  const facts = deliveryBriefEvidence(input);

  return execute({
    actor,
    agentName: "delivery-brief",
    task:
      "Write a calm, plain-language delivery status brief for the customer from the recorded steps only. " +
      "Never invent an arrival time, location, driver detail or signature.",
    facts,
    fallback: deliveryBriefFallback(input, facts),
    data: {
      shipment: {
        id: shipment.id,
        trackingCode: shipment.trackingCode,
        status: shipment.status,
      },
    },
  });
}
