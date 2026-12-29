/**
 * Maintenance / Exception Brief — deterministic detection (pure, tested).
 *
 * Code decides what is overdue, expiring, stale or missing. The model only
 * drafts an administrative follow-up checklist from those facts. It never
 * declares a vehicle roadworthy or unsafe, never invents faults, and
 * missing data stays missing (reported as missing, not filled in).
 */
import type { DeterministicFallback, EvidenceFact } from "./agent";

/** Active shipment with no status update for longer than this is "stale". */
export const STALE_SHIPMENT_HOURS = 24;
/** Documents expiring within this window are flagged before they lapse. */
export const DOCUMENT_WARN_DAYS = 30;

export interface BriefVehicle {
  id: string;
  plateNumber: string;
  type: string;
  status: string;
  isArchived: boolean;
  odometerKm: number;
  insuranceExpiry: Date;
  registrationExpiry: Date;
}

export interface BriefMaintenance {
  id: string;
  vehicleId: string;
  type: string;
  status: string; // SCHEDULED | IN_PROGRESS | COMPLETED | CANCELLED
  scheduledDate: Date;
  completedDate: Date | null;
  odometerAtService: number | null;
  nextServiceKm: number | null;
  nextServiceDate: Date | null;
}

export interface BriefShipment {
  id: string;
  trackingCode: string;
  status: string;
  updatedAt: Date;
  lastHistoryAt: Date | null;
}

export type ExceptionKind =
  | "service-overdue"
  | "service-due-date"
  | "service-due-odometer"
  | "document-expired"
  | "document-expiring"
  | "stale-shipment"
  | "missing-odometer"
  | "maintenance-no-open-record";

export interface FleetException {
  kind: ExceptionKind;
  /** 3 = act now, 2 = act this week, 1 = tidy-up / missing information. */
  severity: 1 | 2 | 3;
  /** Sanitized text safe to send to the model (Vehicle A / Shipment A). */
  factText: string;
  /** UI-only label with the real plate / tracking code. Never sent to AI. */
  uiLabel: string;
  uiDetail: string;
  /** Sort helper: larger = more overdue. */
  magnitude: number;
}

const DAY_MS = 86400000;
const daysBetween = (from: Date, to: Date) =>
  Math.floor((to.getTime() - from.getTime()) / DAY_MS);

const ACTIVE_SHIPMENT_STATUSES = new Set([
  "ASSIGNED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "FAILED_DELIVERY",
]);

export function detectExceptions(args: {
  vehicles: BriefVehicle[];
  maintenance: BriefMaintenance[];
  shipments: BriefShipment[];
  now?: Date;
}): FleetException[] {
  const now = args.now ?? new Date();
  const vehicles = args.vehicles.filter((v) => !v.isArchived);
  const labelByVehicleId = new Map(
    vehicles.map((v, i) => [v.id, `Vehicle ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ""}`]),
  );
  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
  const exceptions: FleetException[] = [];
  const seen = new Set<string>();
  const push = (e: FleetException, dedupeKey: string) => {
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    exceptions.push(e);
  };

  // ---- maintenance records
  const openByVehicle = new Set<string>();
  for (const record of args.maintenance) {
    const vehicle = vehicleById.get(record.vehicleId);
    if (!vehicle) continue;
    const label = labelByVehicleId.get(vehicle.id) ?? "A vehicle";
    const open = record.status === "SCHEDULED" || record.status === "IN_PROGRESS";
    if (open) openByVehicle.add(vehicle.id);

    if (open && record.scheduledDate.getTime() < now.getTime()) {
      const overdueDays = daysBetween(record.scheduledDate, now);
      push(
        {
          kind: "service-overdue",
          severity: overdueDays > 14 ? 3 : 2,
          factText: `${label} (${vehicle.type.replaceAll("_", " ")}) has an open ${record.type.toLowerCase()} service that was scheduled ${overdueDays} day(s) ago and is still ${record.status.toLowerCase().replaceAll("_", " ")}.`,
          uiLabel: `${vehicle.plateNumber} — ${record.type} overdue`,
          uiDetail: `Scheduled ${overdueDays} day(s) ago, still ${record.status.replaceAll("_", " ")}.`,
          magnitude: overdueDays,
        },
        `service-overdue:${vehicle.id}:${record.type}`,
      );
    }

    if (
      record.status !== "CANCELLED" &&
      record.nextServiceDate &&
      record.nextServiceDate.getTime() < now.getTime()
    ) {
      const overdueDays = daysBetween(record.nextServiceDate, now);
      push(
        {
          kind: "service-due-date",
          severity: overdueDays > 14 ? 3 : 2,
          factText: `${label} (${vehicle.type.replaceAll("_", " ")}) passed its recorded next-service date ${overdueDays} day(s) ago.`,
          uiLabel: `${vehicle.plateNumber} — service date passed`,
          uiDetail: `Next service was due ${overdueDays} day(s) ago.`,
          magnitude: overdueDays,
        },
        `service-due-date:${vehicle.id}`,
      );
    }

    if (
      record.status !== "CANCELLED" &&
      record.nextServiceKm != null &&
      vehicle.odometerKm >= record.nextServiceKm
    ) {
      const overKm = Math.round(vehicle.odometerKm - record.nextServiceKm);
      push(
        {
          kind: "service-due-odometer",
          severity: overKm > 1000 ? 3 : 2,
          factText: `${label} (${vehicle.type.replaceAll("_", " ")}) odometer is ${overKm.toLocaleString()} km past its recorded next-service reading.`,
          uiLabel: `${vehicle.plateNumber} — service km reached`,
          uiDetail: `Odometer ${Math.round(vehicle.odometerKm).toLocaleString()} km, service due at ${Math.round(record.nextServiceKm).toLocaleString()} km.`,
          magnitude: overKm / 100,
        },
        `service-due-odometer:${vehicle.id}`,
      );
    }

    if (record.status === "COMPLETED" && record.odometerAtService == null) {
      push(
        {
          kind: "missing-odometer",
          severity: 1,
          factText: `${label} (${vehicle.type.replaceAll("_", " ")}) has a completed ${record.type.toLowerCase()} service record with no odometer reading recorded; the reading is missing, not estimated.`,
          uiLabel: `${vehicle.plateNumber} — missing odometer`,
          uiDetail: `Completed ${record.type} record has no odometer reading.`,
          magnitude: 0,
        },
        `missing-odometer:${vehicle.id}`,
      );
    }
  }

  // ---- vehicle documents + maintenance state
  for (const vehicle of vehicles) {
    const label = labelByVehicleId.get(vehicle.id) ?? "A vehicle";
    const docs: [string, Date][] = [
      ["insurance", vehicle.insuranceExpiry],
      ["registration", vehicle.registrationExpiry],
    ];
    for (const [doc, expiry] of docs) {
      const days = daysBetween(now, expiry);
      if (days < 0) {
        push(
          {
            kind: "document-expired",
            severity: 3,
            factText: `${label} (${vehicle.type.replaceAll("_", " ")}) ${doc} expired ${-days} day(s) ago; expired documents block assignment in this system.`,
            uiLabel: `${vehicle.plateNumber} — ${doc} expired`,
            uiDetail: `Expired ${-days} day(s) ago. Assignment is blocked until renewed.`,
            magnitude: -days,
          },
          `document-expired:${vehicle.id}:${doc}`,
        );
      } else if (days <= DOCUMENT_WARN_DAYS) {
        push(
          {
            kind: "document-expiring",
            severity: days <= 7 ? 2 : 1,
            factText: `${label} (${vehicle.type.replaceAll("_", " ")}) ${doc} expires in ${days} day(s).`,
            uiLabel: `${vehicle.plateNumber} — ${doc} expiring`,
            uiDetail: `Expires in ${days} day(s).`,
            magnitude: DOCUMENT_WARN_DAYS - days,
          },
          `document-expiring:${vehicle.id}:${doc}`,
        );
      }
    }

    if (vehicle.status === "IN_MAINTENANCE" && !openByVehicle.has(vehicle.id)) {
      push(
        {
          kind: "maintenance-no-open-record",
          severity: 2,
          factText: `${label} (${vehicle.type.replaceAll("_", " ")}) is marked in maintenance but has no open maintenance record explaining why or since when.`,
          uiLabel: `${vehicle.plateNumber} — in maintenance, no open record`,
          uiDetail: "Status is IN_MAINTENANCE with no SCHEDULED/IN_PROGRESS record.",
          magnitude: 1,
        },
        `maintenance-no-open-record:${vehicle.id}`,
      );
    }
  }

  // ---- stale shipments
  let shipmentIndex = 0;
  for (const shipment of args.shipments) {
    if (!ACTIVE_SHIPMENT_STATUSES.has(shipment.status)) continue;
    const lastEvent = shipment.lastHistoryAt ?? shipment.updatedAt;
    const hours = (now.getTime() - lastEvent.getTime()) / 3600000;
    if (hours <= STALE_SHIPMENT_HOURS) continue;
    const label = `Shipment ${String.fromCharCode(65 + (shipmentIndex % 26))}`;
    shipmentIndex += 1;
    push(
      {
        kind: "stale-shipment",
        severity: hours > 72 ? 3 : 2,
        factText: `${label} has been in status ${shipment.status.replaceAll("_", " ")} with no recorded update for ${Math.round(hours)} hours (stale threshold ${STALE_SHIPMENT_HOURS} hours).`,
        uiLabel: `${shipment.trackingCode} — no update for ${Math.round(hours)}h`,
        uiDetail: `Status ${shipment.status.replaceAll("_", " ")}, last recorded update ${Math.round(hours)} hour(s) ago.`,
        magnitude: hours / 24,
      },
      `stale-shipment:${shipment.id}`,
    );
  }

  return exceptions.sort(
    (a, b) => b.severity - a.severity || b.magnitude - a.magnitude,
  );
}

export function maintenanceEvidence(exceptions: FleetException[]): EvidenceFact[] {
  return exceptions.slice(0, 12).map((e, i) => ({
    id: `E${i + 1}`,
    text: e.factText,
  }));
}

const CHECKLIST_VERB: Record<ExceptionKind, string> = {
  "service-overdue": "Confirm the workshop slot or reschedule the overdue service and update the record.",
  "service-due-date": "Book the next service and record the new date.",
  "service-due-odometer": "Book the kilometre-based service and record the odometer at service.",
  "document-expired": "Renew the expired document and update its expiry date before assigning this vehicle.",
  "document-expiring": "Start the document renewal so it does not lapse.",
  "stale-shipment": "Check with the assigned driver/dispatcher why there is no status update and record the outcome.",
  "missing-odometer": "Ask whoever completed the service for the odometer reading and fill the record; do not estimate it.",
  "maintenance-no-open-record": "Open a maintenance record for this vehicle or correct its status if it is back in service.",
};

export function maintenanceFallback(
  exceptions: FleetException[],
): DeterministicFallback {
  if (exceptions.length === 0) {
    return {
      summary:
        "No fleet exceptions found: no overdue services, expired or expiring documents, stale shipments or missing records in the checked data.",
      suggestions: [],
    };
  }
  const urgent = exceptions.filter((e) => e.severity === 3).length;
  return {
    summary:
      `AI unavailable — verified data: ${exceptions.length} fleet exception(s) found` +
      (urgent > 0 ? `, ${urgent} needing action now` : "") +
      `. Items are ordered by severity below; staff decide the actual work.`,
    suggestions: exceptions.slice(0, 5).map((e, i) => ({
      text: `${e.factText} Follow-up: ${CHECKLIST_VERB[e.kind]}`,
      evidenceIds: [`E${i + 1}`],
    })),
  };
}
