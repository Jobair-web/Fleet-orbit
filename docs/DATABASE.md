# Fleet Orbit — Database Design

PostgreSQL (Neon in production) accessed through Prisma. Schema source of
truth: [`prisma/schema.prisma`](../prisma/schema.prisma); migrations:
`prisma/migrations/20261224175222_init/` and
`prisma/migrations/20261227120000_ai_agents/` (EJP-14 agent tables).

## ER diagram

```mermaid
erDiagram
    User ||--o{ Session : "has"
    User ||--o{ Account : "credential / OAuth"
    User ||--o| DriverProfile : "1:1 when role=DRIVER"
    User ||--o{ Shipment : "customer (customerId)"
    User ||--o{ Shipment : "created by (createdById)"
    User ||--o{ ShipmentStatusHistory : "changed by"
    User ||--o{ Notification : "receives"
    User ||--o{ AuditLog : "actor"
    User ||--o{ MaintenanceRecord : "created by"
    User ||--o{ AgentRun : "runs AI agent"

    DriverProfile ||--o{ Trip : "drives"
    Vehicle ||--o{ Trip : "carries"
    Vehicle ||--o{ MaintenanceRecord : "serviced by"

    Trip ||--o{ TripShipment : "stops"
    Shipment ||--o| TripShipment : "on at most one trip"
    Trip ||--o{ LocationPing : "GPS trail"
    DriverProfile ||--o{ LocationPing : "shares"

    Shipment ||--o{ ShipmentStatusHistory : "immutable timeline"
    Shipment ||--o| ProofOfDelivery : "1:1 when delivered"

    User {
        string id PK
        string name
        string email UK
        string phone
        enum role "ADMIN DISPATCHER FLEET_MANAGER DRIVER CUSTOMER"
        boolean isActive "deactivated cannot log in"
        boolean emailVerified
    }
    DriverProfile {
        string id PK
        string userId FK,UK
        string licenseNumber UK
        string licenseType
        datetime licenseExpiry
        enum status "AVAILABLE ON_TRIP OFF_DUTY SUSPENDED"
        float rating
        boolean isArchived "soft delete"
    }
    Vehicle {
        string id PK
        string plateNumber UK
        enum type "VAN TRUCK PICKUP BIKE COVERED_VAN"
        string make
        string model
        int year
        float maxLoadKg "capacity rule"
        float maxVolumeM3 "nullable"
        enum fuelType
        float odometerKm
        enum status "AVAILABLE ON_TRIP IN_MAINTENANCE OUT_OF_SERVICE"
        datetime insuranceExpiry
        datetime registrationExpiry
        boolean isArchived "soft delete"
    }
    Shipment {
        string id PK
        string trackingCode UK "FO-YYMMDD-XXXX"
        string customerId FK
        string createdById FK
        string pickupAddress
        float pickupLat
        float pickupLng
        string dropoffAddress
        float dropoffLat
        float dropoffLng
        string description
        float weightKg "capacity rule"
        float volumeM3 "nullable"
        enum priority "NORMAL URGENT"
        datetime scheduledPickupAt
        datetime expectedDeliveryAt
        enum status "REQUESTED..DELIVERED + side exits"
        string deliveryPin "4-digit POD PIN"
        string failureReason
        string rejectReason
        datetime deliveredAt
    }
    Trip {
        string id PK
        string tripCode UK
        string driverId FK
        string vehicleId FK
        enum status "PLANNED STARTED COMPLETED CANCELLED"
        datetime plannedStartAt
        datetime startedAt
        datetime endedAt
        float startOdometer
        float endOdometer
        float distanceKm
    }
    TripShipment {
        string id PK
        string tripId FK
        string shipmentId FK,UK "one trip at a time"
        int stopOrder
    }
    ShipmentStatusHistory {
        string id PK
        string shipmentId FK
        enum status
        string changedById FK
        string note
        float lat
        float lng
        datetime createdAt
    }
    LocationPing {
        string id PK
        string tripId FK
        string driverId FK
        float lat
        float lng
        float speed
        float heading
        datetime recordedAt
    }
    ProofOfDelivery {
        string id PK
        string shipmentId FK,UK
        string recipientName
        string signatureUrl "canvas PNG data URL"
        string photoUrl "Cloudinary URL or data URL"
        boolean otpVerified "delivery PIN matched"
        float lat
        float lng
        datetime deliveredAt
    }
    MaintenanceRecord {
        string id PK
        string vehicleId FK
        enum type "ROUTINE REPAIR INSPECTION TIRE OTHER"
        string description
        datetime scheduledDate
        datetime completedDate
        enum status "SCHEDULED IN_PROGRESS COMPLETED CANCELLED"
        float cost
        float odometerAtService
        float nextServiceKm
        datetime nextServiceDate
        string vendor
        string createdById FK
    }
    AuditLog {
        string id PK
        string actorId FK
        string action "e.g. trip.created"
        string entity
        string entityId
        json meta
        datetime createdAt
    }
    Notification {
        string id PK
        string userId FK
        string title
        string body
        string link
        datetime readAt
        datetime createdAt
    }
```

`Session`, `Account` and `Verification` are the standard BetterAuth tables
(Prisma adapter contract). `role`, `isActive` and `phone` are BetterAuth
additional fields on `User`; `role`/`isActive` are `input: false`, so
self-registration can never choose a role — it always creates a `CUSTOMER`.

## Relationships & rules

| Relationship | Cardinality | Notes |
|---|---|---|
| User ↔ DriverProfile | 1:1 | Only DRIVER users have a profile; license lives here. |
| Trip → TripShipment → Shipment | M:N via join | A trip carries many shipments; `TripShipment.shipmentId` is unique so a shipment is on at most one trip. Unassign deletes the join row. `stopOrder` is the delivery sequence. |
| Shipment → ShipmentStatusHistory | 1:N | Append-only; every transition writes one row in the same transaction as the status update. |
| Shipment → ProofOfDelivery | 1:1 | Unique `shipmentId`; DELIVERED is only reachable by creating this row. |
| Trip → LocationPing | 1:N | GPS trail; latest ping = vehicle position. |
| Vehicle → MaintenanceRecord | 1:N | Cost history; IN_PROGRESS record ⇒ vehicle `IN_MAINTENANCE`. |

Soft delete: vehicles/drivers use `isArchived` (history is preserved, they
disappear from assignment). Users use `isActive=false` (login blocked,
sessions revoked). Shipments/trips are never deleted — they end in
CANCELLED / RETURNED / COMPLETED.

## Indexes

- `Shipment`: `trackingCode` (unique), `(customerId, status)`, `status`,
  `priority`, `scheduledPickupAt`, `createdAt` — list filters + public tracking.
- `Trip`: `(driverId, status)`, `(vehicleId, status)`, `status`,
  `plannedStartAt` — overlap checks and board queries.
- `TripShipment`: `(tripId, stopOrder)`, `shipmentId` unique.
- `LocationPing`: `(tripId, recordedAt)`, `(driverId, recordedAt)` — latest
  position and route trail.
- `ShipmentStatusHistory`: `(shipmentId, createdAt)` — timeline.
- `Vehicle`: `plateNumber` unique, `status`, `type`, expiry dates.
- `DriverProfile`: `licenseNumber` unique, `status`, `licenseExpiry`.
- `Notification`: `(userId, readAt, createdAt)` — bell + unread count.
- `AuditLog`: `(entity, entityId)`, `(actorId, createdAt)`, `createdAt`.
- `MaintenanceRecord`: `(vehicleId, status)`, `scheduledDate`, `status`.

## The capacity rule — transaction & locking design

**Rule:** for any trip, `SUM(weightKg)` of its active shipments (status not
in DELIVERED/CANCELLED/RETURNED) must be `<= Vehicle.maxLoadKg`; same for
volume vs `maxVolumeM3` when set. Exact fit is allowed; 1 kg over is
rejected with HTTP 422 and a precise message, e.g.
`Vehicle KA-1234 can carry 1,500 kg. Current load 1,200 kg + this shipment 400 kg = 1,600 kg. Over by 100 kg.`

**Why a plain check-then-insert is not enough:** two dispatchers can read
"700/1000 kg used" at the same moment, both add a 200 kg shipment, both
pass a naive check, and the vehicle ends at 1,100 kg. The check and the
write must be atomic with respect to other assignments to the same vehicle.

**Implementation** (`src/lib/assignment.ts`, pure logic in
`src/lib/capacity.ts`):

1. Every assignment path — create trip, add shipment to trip, swap vehicle,
   swap driver, reassign, and editing a shipment's weight after assignment —
   runs inside a Prisma interactive transaction.
2. Inside the transaction it first takes row locks with
   `SELECT id FROM "Vehicle" WHERE id = $1 FOR UPDATE` (then Trip,
   DriverProfile, Shipment — always in that fixed order, and both vehicles
   in id order for swaps, to avoid deadlocks).
3. Only after the lock is held does it re-read the trip's current load,
   check eligibility (vehicle not IN_MAINTENANCE/OUT_OF_SERVICE, insurance
   and registration not expired, driver AVAILABLE/not suspended/license not
   expired, no overlapping PLANNED/STARTED trip for driver or vehicle), and
   evaluate capacity.
4. A concurrent assignment to the same vehicle blocks on the lock; when the
   first transaction commits, the second re-reads the new load and is
   rejected if it no longer fits. A rejected check throws, the transaction
   rolls back, and nothing is half-written (verified in Checkpoint 1: the
   rejected shipment stays CONFIRMED).
5. Status history, audit log and customer notification are written in the
   same transaction, so the evidence trail can never disagree with the data.

The same `evaluateCapacity` function powers the UI capacity bar (live
feedback, fitting vehicles suggested first, non-fitting disabled) — but the
UI is only a preview; the locked server check is authoritative.

**Tests:** `tests/capacity.test.ts` covers exact-fit, 1 kg over, multi-
shipment sums, volume, weight-edit-after-assignment, vehicle swap, the
Checkpoint 1 scenario (800 → van OK, +300 rejected, truck OK), a serialized-
lock race simulation, and eligibility blocks (maintenance, expired
insurance/registration/license, suspended/off-duty/deactivated).
`scripts/checkpoint1.ts` runs the full scenario against a real database
through the transactional service.


## AI agent tables (EJP-14)

Added by migration `20261227120000_ai_agents`; seed data is unaffected.

- **AgentRun** — audit metadata for each agent run: `actorId` (FK to
  User, cascade delete), `agentName`
  (`dispatch-fit` / `maintenance-brief` / `delivery-brief`), `mode`
  (`live` / `fallback`), `provider`, `model`, `status`
  (`completed` / `fallback` / `quota` / `no-data`), `durationMs`,
  `createdAt`. Indexed by `(actorId, createdAt)` and
  `(agentName, createdAt)`. **No prompts, model outputs or personal
  data are stored.**
- **AgentDailyCounter** — persistent daily quota counters: `scope`
  (`user:<userId>` or `global`), `day` (UTC `YYYY-MM-DD`), `count`, with
  a unique index on `(scope, day)`. Reservation is a single atomic
  guarded upsert — `INSERT … ON CONFLICT (scope, day) DO UPDATE SET
  count = count + 1 WHERE count < limit RETURNING count` — inside a
  transaction covering both the per-user and global scopes, so
  concurrent requests can never overshoot either limit and a failed
  global reservation rolls the user counter back. Quota is spent only
  when a live model call is about to happen; deterministic fallback
  never touches the counters.
