/**
 * CHECKPOINT 1 acceptance script — run against a real database:
 *
 *   npm run db:seed        (once, creates the demo dispatcher/customer)
 *   npm run checkpoint
 *
 * Scenario from the spec:
 *   1. Dispatcher creates an 800 kg shipment → assign to an available
 *      driver and a 1,000 kg van → SUCCESS.
 *   2. Create another 300 kg shipment → try adding it to the SAME trip →
 *      REJECTED for capacity (800 + 300 = 1,100 > 1,000, over by 100 kg),
 *      HTTP 422 with the precise message.
 *   3. Assign the 300 kg shipment to a bigger truck → SUCCESS.
 *
 * It uses the same transactional assignment service as the API
 * (src/lib/assignment.ts, SELECT ... FOR UPDATE row locks), creates its own
 * throwaway driver/vehicles/shipments, and cleans them up afterwards.
 * Requires DATABASE_URL (local Postgres or Neon).
 */
import { PrismaClient } from "@prisma/client";
import { addShipmentToTrip, createTripAndAssign } from "../src/lib/assignment";
import { ApiError } from "../src/lib/errors";
import { generateTrackingCode } from "../src/lib/utils";

const prisma = new PrismaClient();
const suffix = Date.now().toString(36).toUpperCase();

function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "✔ PASS" : "✘ FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
  return ok;
}

async function main() {
  console.log("Fleet Orbit — Checkpoint 1 acceptance test\n");

  const dispatcher = await prisma.user.findUnique({
    where: { email: "dispatcher@fleetorbit.demo" },
  });
  const customer = await prisma.user.findUnique({
    where: { email: "customer@fleetorbit.demo" },
  });
  if (!dispatcher || !customer) {
    console.error("Demo dispatcher/customer not found. Run `npm run db:seed` first.");
    process.exit(1);
  }
  const actor = { id: dispatcher.id, role: dispatcher.role };

  const future = new Date(Date.now() + 365 * 86400000);
  const mkDriver = async (n: number) => {
    const user = await prisma.user.create({
      data: {
        name: `Checkpoint Driver ${n}`,
        email: `checkpoint-driver-${n}-${suffix.toLowerCase()}@fleetorbit.demo`,
        role: "DRIVER",
        emailVerified: true,
      },
    });
    return prisma.driverProfile.create({
      data: {
        userId: user.id,
        licenseNumber: `CHK-DL-${suffix}-${n}`,
        licenseType: "Medium",
        licenseExpiry: future,
        status: "AVAILABLE",
      },
    });
  };
  const driver1 = await mkDriver(1);
  const driver2 = await mkDriver(2);

  const van = await prisma.vehicle.create({
    data: {
      plateNumber: `CHK-VAN-${suffix}`,
      type: "VAN", make: "Toyota", model: "Hiace", year: 2022,
      maxLoadKg: 1000, maxVolumeM3: 6, fuelType: "DIESEL",
      insuranceExpiry: future, registrationExpiry: future,
    },
  });
  const truck = await prisma.vehicle.create({
    data: {
      plateNumber: `CHK-TRUCK-${suffix}`,
      type: "TRUCK", make: "Tata", model: "LPT", year: 2022,
      maxLoadKg: 5000, maxVolumeM3: 22, fuelType: "DIESEL",
      insuranceExpiry: future, registrationExpiry: future,
    },
  });

  const mkShipment = (weightKg: number) =>
    prisma.shipment.create({
      data: {
        trackingCode: generateTrackingCode(),
        customerId: customer.id,
        createdById: dispatcher.id,
        pickupAddress: "Kalurghat Industrial Area, Chattogram",
        pickupLat: 22.3672, pickupLng: 91.8727,
        pickupContactName: customer.name, pickupContactPhone: "01930000001",
        dropoffAddress: "Tejgaon Industrial Area, Dhaka",
        dropoffLat: 23.7639, dropoffLng: 90.395,
        dropoffContactName: "Store Manager", dropoffContactPhone: "01740000001",
        description: `Checkpoint goods ${weightKg} kg`,
        weightKg,
        status: "CONFIRMED",
        scheduledPickupAt: new Date(Date.now() + 2 * 3600000),
        deliveryPin: "1234",
      },
    });

  const shipmentIds: string[] = [];
  const tripIds: string[] = [];
  try {
    // 1) 800 kg → 1,000 kg van
    const s800 = await mkShipment(800);
    shipmentIds.push(s800.id);
    const trip = await createTripAndAssign({
      actor, shipmentId: s800.id, driverId: driver1.id, vehicleId: van.id,
    });
    tripIds.push(trip.id);
    const afterFirst = await prisma.shipment.findUnique({ where: { id: s800.id } });
    check(
      "800 kg shipment assigned to available driver + 1,000 kg van",
      afterFirst?.status === "ASSIGNED",
      `trip ${trip.tripCode}, shipment ${s800.trackingCode} is ${afterFirst?.status}`,
    );

    // 2) +300 kg on the same trip → capacity rejection (422)
    const s300 = await mkShipment(300);
    shipmentIds.push(s300.id);
    let rejected: ApiError | null = null;
    try {
      await addShipmentToTrip({ actor, tripId: trip.id, shipmentId: s300.id });
    } catch (e) {
      if (e instanceof ApiError) rejected = e;
      else throw e;
    }
    check(
      "Adding 300 kg to the same trip is rejected for capacity",
      rejected !== null && rejected.status === 422,
      rejected ? `HTTP ${rejected.status}: ${rejected.message}` : "no error thrown",
    );
    check(
      "Rejection message is precise (over by 100 kg)",
      Boolean(rejected?.message.includes("Over by 100 kg")),
    );
    const stillConfirmed = await prisma.shipment.findUnique({ where: { id: s300.id } });
    check(
      "Rejected shipment stayed CONFIRMED (transaction rolled back)",
      stillConfirmed?.status === "CONFIRMED",
    );

    // 3) 300 kg → bigger truck
    const truckTrip = await createTripAndAssign({
      actor, shipmentId: s300.id, driverId: driver2.id, vehicleId: truck.id,
    });
    tripIds.push(truckTrip.id);
    const afterTruck = await prisma.shipment.findUnique({ where: { id: s300.id } });
    check(
      "300 kg shipment assigned to the bigger 5,000 kg truck",
      afterTruck?.status === "ASSIGNED",
      `trip ${truckTrip.tripCode}, shipment ${s300.trackingCode} is ${afterTruck?.status}`,
    );

    console.log(
      process.exitCode
        ? "\nCHECKPOINT 1: FAILED"
        : "\nCHECKPOINT 1: PASSED — a shipment can be created and assigned to a driver and a vehicle, and capacity is never exceeded.",
    );
  } finally {
    // Clean up throwaway rows (audit entries keep the evidence trail).
    await prisma.tripShipment.deleteMany({ where: { shipmentId: { in: shipmentIds } } });
    await prisma.trip.deleteMany({ where: { id: { in: tripIds } } });
    await prisma.shipment.deleteMany({ where: { id: { in: shipmentIds } } });
    await prisma.vehicle.deleteMany({ where: { id: { in: [van.id, truck.id] } } });
    await prisma.driverProfile.deleteMany({ where: { id: { in: [driver1.id, driver2.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [driver1.userId, driver2.userId] } } });
    await prisma.$disconnect();
  }
}

main().catch(async (e) => {
  console.error("Checkpoint script error:", e);
  await prisma.$disconnect();
  process.exit(1);
});
