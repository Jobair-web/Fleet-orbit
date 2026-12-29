/**
 * Fleet Orbit seed — idempotent demo data.
 * Run: npm run db:seed   (after prisma migrate)
 *
 * Re-running does NOT wipe data: users/vehicles/drivers are upserted by
 * their unique keys, shipments/trips by tracking/trip code, and history /
 * pings / notifications are only created when missing. Demo passwords are
 * refreshed so the login-page demo accounts always work.
 */
import { PrismaClient, type ShipmentStatus } from "@prisma/client";
import { upsertSeedUser } from "../src/lib/accounts";

const prisma = new PrismaClient();

const DAY = 86400000;
const daysAgo = (n: number, hour = 10) => {
  const d = new Date(Date.now() - n * DAY);
  d.setHours(hour, 15, 0, 0);
  return d;
};
const daysFromNow = (n: number) => new Date(Date.now() + n * DAY);

// Deterministic pseudo-random so every seed run produces the same demo set.
let rngState = 42;
const rand = () => {
  rngState = (rngState * 1103515245 + 12345) % 2147483648;
  return rngState / 2147483648;
};
const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];

const PLACES = [
  { name: "Kalurghat Industrial Area, Chattogram", lat: 22.3672, lng: 91.8727 },
  { name: "Agrabad C/A, Chattogram", lat: 22.3255, lng: 91.8117 },
  { name: "GEC Circle, Chattogram", lat: 22.3592, lng: 91.8217 },
  { name: "Halishahar, Chattogram", lat: 22.3134, lng: 91.7925 },
  { name: "Patenga Port Area, Chattogram", lat: 22.2356, lng: 91.8019 },
  { name: "Bayazid Bostami, Chattogram", lat: 22.3833, lng: 91.8205 },
  { name: "Muradpur, Chattogram", lat: 22.3668, lng: 91.8372 },
  { name: "Oxygen Mor, Chattogram", lat: 22.3836, lng: 91.8449 },
  { name: "Tejgaon Industrial Area, Dhaka", lat: 23.7639, lng: 90.395 },
  { name: "Uttara Sector 11, Dhaka", lat: 23.8746, lng: 90.3795 },
  { name: "Mirpur 10, Dhaka", lat: 23.8223, lng: 90.3654 },
  { name: "Narayanganj Sadar", lat: 23.6238, lng: 90.5 },
  { name: "Gazipur Chowrasta", lat: 23.9999, lng: 90.4203 },
  { name: "Cumilla Kandirpar", lat: 23.4607, lng: 91.185 },
  { name: "Feni Sadar", lat: 23.0159, lng: 91.3976 },
  { name: "Cox's Bazar Sadar", lat: 21.4272, lng: 92.0058 },
];

const GOODS = [
  "40 cartons ceramic dinner sets",
  "Glassware and crockery cartons",
  "Kitchen appliances (rice cookers, blenders)",
  "Garments cartons for export",
  "Electronics — LED TVs and fans",
  "Furniture: 12 dining chairs",
  "Rice sacks 50kg x 20",
  "Packaging materials and cartons",
  "Sanitary fittings and tiles",
  "Beverage crates",
  "Stationery and office supplies",
  "Frozen food boxes (insulated)",
];

const CUSTOMER_NAMES = [
  ["Nusrat Jahan", "customer@fleetorbit.demo"],
  ["Rahim Uddin", "rahim@demo.customer"],
  ["Fatema Begum", "fatema@demo.customer"],
  ["Shahidul Islam", "shahidul@demo.customer"],
  ["Priya Das", "priya@demo.customer"],
  ["Imran Hossain", "imran@demo.customer"],
  ["Sabina Yasmin", "sabina@demo.customer"],
  ["Arman Chowdhury", "arman@demo.customer"],
  ["Sharifa Khatun", "sharifa@demo.customer"],
  ["Delwar Hossain", "delwar@demo.customer"],
  ["Tania Akter", "tania@demo.customer"],
  ["Biplob Barua", "biplob@demo.customer"],
] as const;

const DRIVERS = [
  { name: "Md. Kamrul Islam", email: "driver@fleetorbit.demo", license: "CTG-DL-102938", type: "Medium", expiryDays: 540, status: "ON_TRIP", rating: 4.9 },
  { name: "Suman Das", email: "suman.driver@fleetorbit.demo", license: "CTG-DL-204817", type: "Heavy", expiryDays: 720, status: "ON_TRIP", rating: 4.8 },
  { name: "Jahangir Alam", email: "jahangir.driver@fleetorbit.demo", license: "CTG-DL-315902", type: "Medium", expiryDays: 12, status: "ON_TRIP", rating: 4.7 },
  { name: "Rafiqul Islam", email: "rafiqul.driver@fleetorbit.demo", license: "CTG-DL-441206", type: "Light", expiryDays: 900, status: "AVAILABLE", rating: 4.6 },
  { name: "Nasir Uddin", email: "nasir.driver@fleetorbit.demo", license: "CTG-DL-552318", type: "Heavy", expiryDays: 640, status: "AVAILABLE", rating: 4.9 },
  { name: "Palash Barua", email: "palash.driver@fleetorbit.demo", license: "CTG-DL-663429", type: "Light", expiryDays: 480, status: "AVAILABLE", rating: 4.5 },
  { name: "Shamsul Haque", email: "shamsul.driver@fleetorbit.demo", license: "CTG-DL-774530", type: "Medium", expiryDays: 800, status: "OFF_DUTY", rating: 4.4 },
  { name: "Mintu Chandra", email: "mintu.driver@fleetorbit.demo", license: "CTG-DL-885641", type: "Light", expiryDays: -10, status: "AVAILABLE", rating: 4.2 },
] as const;

const VEHICLES = [
  { plate: "CHATTO-METRO-TA-1101", type: "BIKE", make: "Honda", model: "CB Shine", year: 2022, maxLoadKg: 30, maxVolumeM3: 0.2, fuel: "PETROL", odo: 18400, status: "AVAILABLE", insDays: 300, regDays: 500 },
  { plate: "CHATTO-METRO-TA-2202", type: "PICKUP", make: "Toyota", model: "Hilux", year: 2021, maxLoadKg: 750, maxVolumeM3: 2.5, fuel: "DIESEL", odo: 96200, status: "ON_TRIP", insDays: 210, regDays: 420 },
  { plate: "CHATTO-METRO-TA-3303", type: "VAN", make: "Toyota", model: "Hiace", year: 2020, maxLoadKg: 1000, maxVolumeM3: 6, fuel: "DIESEL", odo: 128500, status: "AVAILABLE", insDays: 180, regDays: 365 },
  { plate: "CHATTO-METRO-TA-4404", type: "VAN", make: "Nissan", model: "Urvan", year: 2021, maxLoadKg: 1200, maxVolumeM3: 7, fuel: "DIESEL", odo: 87300, status: "AVAILABLE", insDays: 260, regDays: 480 },
  { plate: "DHAKA-METRO-TA-5505", type: "VAN", make: "Toyota", model: "Hiace Super GL", year: 2022, maxLoadKg: 1500, maxVolumeM3: 8, fuel: "DIESEL", odo: 64100, status: "ON_TRIP", insDays: 320, regDays: 540 },
  { plate: "CHATTO-METRO-TA-6606", type: "COVERED_VAN", make: "Tata", model: "Ace Covered", year: 2019, maxLoadKg: 1800, maxVolumeM3: 10, fuel: "DIESEL", odo: 142800, status: "AVAILABLE", insDays: 150, regDays: 300 },
  { plate: "DHAKA-METRO-TA-7707", type: "TRUCK", make: "Tata", model: "407 Pickup Truck", year: 2020, maxLoadKg: 3000, maxVolumeM3: 14, fuel: "DIESEL", odo: 156400, status: "ON_TRIP", insDays: 240, regDays: 430 },
  { plate: "DHAKA-METRO-TA-8808", type: "TRUCK", make: "Ashok Leyland", model: "Partner", year: 2021, maxLoadKg: 5000, maxVolumeM3: 22, fuel: "DIESEL", odo: 118900, status: "AVAILABLE", insDays: 290, regDays: 510 },
  { plate: "DHAKA-METRO-TA-9909", type: "TRUCK", make: "Hino", model: "Dutro", year: 2019, maxLoadKg: 8000, maxVolumeM3: 32, fuel: "DIESEL", odo: 203600, status: "AVAILABLE", insDays: 200, regDays: 390 },
  { plate: "CHATTO-METRO-TA-1010", type: "PICKUP", make: "Mahindra", model: "Bolero Pickup", year: 2022, maxLoadKg: 1000, maxVolumeM3: 3, fuel: "DIESEL", odo: 45200, status: "AVAILABLE", insDays: 340, regDays: 560 },
  // In maintenance — must be blocked from assignment.
  { plate: "CHATTO-METRO-TA-1111", type: "VAN", make: "Toyota", model: "LiteAce", year: 2018, maxLoadKg: 900, maxVolumeM3: 5, fuel: "PETROL", odo: 176300, status: "IN_MAINTENANCE", insDays: 120, regDays: 280 },
  // Expired insurance — must be blocked from assignment.
  { plate: "DHAKA-METRO-TA-1212", type: "TRUCK", make: "Tata", model: "LPT 709", year: 2018, maxLoadKg: 2500, maxVolumeM3: 12, fuel: "DIESEL", odo: 189700, status: "AVAILABLE", insDays: -15, regDays: 240 },
] as const;

const SIGNATURE_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="110"><rect width="320" height="110" fill="white"/><path d="M20 80 C 60 20, 90 95, 130 55 S 210 25, 240 70 S 295 60, 305 45" stroke="#171b22" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`,
  );
const PHOTO_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#262b35"/><stop offset="1" stop-color="#f95d16"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><text x="32" y="210" font-family="sans-serif" font-size="34" font-weight="bold" fill="white">Delivery photo (seed)</text></svg>`,
  );

interface ShipmentPlan {
  status: ShipmentStatus;
  weightKg: number;
  tripKey?: string;
  createdDaysAgo: number;
  deliveredDaysAgo?: number;
  late?: boolean;
  failureReason?: string;
}

async function main() {
  console.log("Seeding Fleet Orbit demo data…");

  // ---------------------------------------------------------- users
  const admin = await upsertSeedUser(prisma, {
    name: "Arif Rahman", email: "admin@fleetorbit.demo", phone: "01810000001",
    password: "Admin@123", role: "ADMIN",
  });
  const dispatcher = await upsertSeedUser(prisma, {
    name: "Tanvir Hasan", email: "dispatcher@fleetorbit.demo", phone: "01810000002",
    password: "Dispatcher@123", role: "DISPATCHER",
  });
  await upsertSeedUser(prisma, {
    name: "Mehedi Hasan", email: "dispatcher2@fleetorbit.demo", phone: "01810000003",
    password: "Dispatcher@123", role: "DISPATCHER",
  });
  const fleetManager = await upsertSeedUser(prisma, {
    name: "Sharmin Akter", email: "fleet@fleetorbit.demo", phone: "01810000004",
    password: "Fleet@123", role: "FLEET_MANAGER",
  });
  await upsertSeedUser(prisma, {
    name: "Kazi Nazrul", email: "fleet2@fleetorbit.demo", phone: "01810000005",
    password: "Fleet@123", role: "FLEET_MANAGER",
  });

  const driverProfiles = [];
  for (const [i, d] of DRIVERS.entries()) {
    const user = await upsertSeedUser(prisma, {
      name: d.name, email: d.email, phone: `0182000000${i + 1}`,
      password: "Driver@123", role: "DRIVER",
    });
    const profile = await prisma.driverProfile.upsert({
      where: { userId: user.id },
      update: {
        licenseNumber: d.license, licenseType: d.type,
        licenseExpiry: daysFromNow(d.expiryDays), rating: d.rating,
      },
      create: {
        userId: user.id, licenseNumber: d.license, licenseType: d.type,
        licenseExpiry: daysFromNow(d.expiryDays), status: d.status, rating: d.rating,
      },
    });
    driverProfiles.push(profile);
  }

  const customers = [];
  for (const [i, [name, email]] of CUSTOMER_NAMES.entries()) {
    customers.push(
      await upsertSeedUser(prisma, {
        name, email, phone: `019300000${String(i + 1).padStart(2, "0")}`,
        password: "Customer@123", role: "CUSTOMER",
      }),
    );
  }

  // ---------------------------------------------------------- vehicles
  const vehicles = [];
  for (const v of VEHICLES) {
    vehicles.push(
      await prisma.vehicle.upsert({
        where: { plateNumber: v.plate },
        update: {
          type: v.type, make: v.make, model: v.model, year: v.year,
          maxLoadKg: v.maxLoadKg, maxVolumeM3: v.maxVolumeM3, fuelType: v.fuel,
          insuranceExpiry: daysFromNow(v.insDays),
          registrationExpiry: daysFromNow(v.regDays),
        },
        create: {
          plateNumber: v.plate, type: v.type, make: v.make, model: v.model, year: v.year,
          maxLoadKg: v.maxLoadKg, maxVolumeM3: v.maxVolumeM3, fuelType: v.fuel,
          odometerKm: v.odo, status: v.status,
          insuranceExpiry: daysFromNow(v.insDays),
          registrationExpiry: daysFromNow(v.regDays),
        },
      }),
    );
  }
  // vehicles[1]=pickup750 ON_TRIP, [4]=van1500 ON_TRIP, [6]=truck3000 ON_TRIP,
  // [2]=van1000 planned, [7]=truck5000 planned, [10]=maintenance, [11]=expired insurance

  // ---------------------------------------------------------- trips (shells first)
  const tripDefs: Record<
    string,
    { driver: number; vehicle: number; status: "PLANNED" | "STARTED" | "COMPLETED" | "CANCELLED"; plannedDaysAgo: number }
  > = {
    plannedA: { driver: 3, vehicle: 2, status: "PLANNED", plannedDaysAgo: 0 },
    plannedB: { driver: 4, vehicle: 7, status: "PLANNED", plannedDaysAgo: 0 },
    startedA: { driver: 0, vehicle: 1, status: "STARTED", plannedDaysAgo: 0 },
    startedB: { driver: 1, vehicle: 4, status: "STARTED", plannedDaysAgo: 0 },
    startedC: { driver: 2, vehicle: 6, status: "STARTED", plannedDaysAgo: 1 },
    done1: { driver: 0, vehicle: 2, status: "COMPLETED", plannedDaysAgo: 12 },
    done2: { driver: 1, vehicle: 7, status: "COMPLETED", plannedDaysAgo: 10 },
    done3: { driver: 3, vehicle: 3, status: "COMPLETED", plannedDaysAgo: 8 },
    done4: { driver: 4, vehicle: 8, status: "COMPLETED", plannedDaysAgo: 6 },
    done5: { driver: 5, vehicle: 5, status: "COMPLETED", plannedDaysAgo: 5 },
    done6: { driver: 0, vehicle: 9, status: "COMPLETED", plannedDaysAgo: 3 },
    done7: { driver: 1, vehicle: 4, status: "COMPLETED", plannedDaysAgo: 2 },
    done8: { driver: 3, vehicle: 1, status: "COMPLETED", plannedDaysAgo: 1 },
    cancelled1: { driver: 5, vehicle: 3, status: "CANCELLED", plannedDaysAgo: 4 },
  };
  const trips: Record<string, { id: string; tripCode: string }> = {};
  let tripSeq = 0;
  for (const [key, def] of Object.entries(tripDefs)) {
    tripSeq += 1;
    const tripCode = `TRIP-SEED-${String(tripSeq).padStart(2, "0")}`;
    const planned = daysAgo(def.plannedDaysAgo, 8);
    const trip = await prisma.trip.upsert({
      where: { tripCode },
      update: {},
      create: {
        tripCode,
        driverId: driverProfiles[def.driver].id,
        vehicleId: vehicles[def.vehicle].id,
        status: def.status,
        plannedStartAt: planned,
        startedAt: def.status === "PLANNED" || def.status === "CANCELLED" ? undefined : new Date(planned.getTime() + 3600000),
        endedAt: def.status === "COMPLETED" ? new Date(planned.getTime() + 7 * 3600000) : undefined,
        startOdometer: vehicles[def.vehicle].odometerKm - 120,
        endOdometer: def.status === "COMPLETED" ? vehicles[def.vehicle].odometerKm : undefined,
        distanceKm: def.status === "COMPLETED" ? 118.5 : undefined,
      },
    });
    trips[key] = trip;
  }

  // ---------------------------------------------------------- shipments (44)
  const plans: ShipmentPlan[] = [
    // REQUESTED — waiting for dispatcher confirmation
    ...[120, 350, 60, 900, 240].map((w, i) => ({
      status: "REQUESTED" as const, weightKg: w, createdDaysAgo: i === 0 ? 0 : i,
    })),
    // CONFIRMED — unassigned, ready for the dispatch board
    ...[800, 300, 450, 1500, 75, 620, 2100].map((w, i) => ({
      status: "CONFIRMED" as const, weightKg: w, createdDaysAgo: i % 3,
    })),
    // ASSIGNED on planned trips (loads fit: 450+380<=1000, 1800+1200<=5000)
    { status: "ASSIGNED", weightKg: 450, tripKey: "plannedA", createdDaysAgo: 1 },
    { status: "ASSIGNED", weightKg: 380, tripKey: "plannedA", createdDaysAgo: 1 },
    { status: "ASSIGNED", weightKg: 1800, tripKey: "plannedB", createdDaysAgo: 1 },
    { status: "ASSIGNED", weightKg: 1200, tripKey: "plannedB", createdDaysAgo: 0 },
    // On the road (started trips; loads fit their vehicles)
    { status: "OUT_FOR_DELIVERY", weightKg: 420, tripKey: "startedA", createdDaysAgo: 1 },
    { status: "IN_TRANSIT", weightKg: 800, tripKey: "startedB", createdDaysAgo: 1 },
    { status: "PICKED_UP", weightKg: 300, tripKey: "startedB", createdDaysAgo: 1 },
    { status: "IN_TRANSIT", weightKg: 1400, tripKey: "startedC", createdDaysAgo: 2 },
    { status: "OUT_FOR_DELIVERY", weightKg: 900, tripKey: "startedC", createdDaysAgo: 2 },
    { status: "PICKED_UP", weightKg: 250, tripKey: "startedA", createdDaysAgo: 0 },
    // FAILED — one still on its trip, one waiting for reschedule
    { status: "FAILED_DELIVERY", weightKg: 500, tripKey: "startedC", createdDaysAgo: 2, failureReason: "Receiver unavailable" },
    { status: "FAILED_DELIVERY", weightKg: 180, createdDaysAgo: 3, failureReason: "Wrong address" },
    // DELIVERED with POD (16) across completed trips
    // Two delivered shipments per completed trip; weights sized to that
    // trip's vehicle so capacity-utilization reports stay realistic.
    ...Array.from({ length: 16 }, (_, i) => ({
      status: "DELIVERED" as const,
      weightKg: Math.round(
        [1000, 5000, 1200, 8000, 1800, 1000, 1500, 750][i % 8] * (0.22 + rand() * 0.18),
      ),
      tripKey: `done${(i % 8) + 1}`,
      createdDaysAgo: 13 - Math.floor(i / 2),
      deliveredDaysAgo: 12 - Math.floor(i / 2),
      late: i % 5 === 4,
    })),
    { status: "CANCELLED", weightKg: 200, createdDaysAgo: 4 },
    { status: "CANCELLED", weightKg: 540, createdDaysAgo: 6 },
    { status: "RETURNED", weightKg: 310, createdDaysAgo: 7, failureReason: "Receiver refused" },
  ];

  const statusChain = (status: ShipmentStatus): ShipmentStatus[] => {
    switch (status) {
      case "REQUESTED": return ["REQUESTED"];
      case "CONFIRMED": return ["REQUESTED", "CONFIRMED"];
      case "ASSIGNED": return ["CONFIRMED", "ASSIGNED"];
      case "PICKED_UP": return ["CONFIRMED", "ASSIGNED", "PICKED_UP"];
      case "IN_TRANSIT": return ["CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT"];
      case "OUT_FOR_DELIVERY": return ["CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"];
      case "DELIVERED": return ["CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"];
      case "FAILED_DELIVERY": return ["CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "FAILED_DELIVERY"];
      case "CANCELLED": return ["REQUESTED", "CANCELLED"];
      case "RETURNED": return ["CONFIRMED", "ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "FAILED_DELIVERY", "RETURNED"];
      default: return [status];
    }
  };

  let seq = 0;
  const stopCounters: Record<string, number> = {};
  for (const plan of plans) {
    seq += 1;
    const created = daysAgo(plan.createdDaysAgo, 9 + (seq % 8));
    const yy = String(created.getFullYear()).slice(2);
    const mm = String(created.getMonth() + 1).padStart(2, "0");
    const dd = String(created.getDate()).padStart(2, "0");
    const trackingCode = `FO-${yy}${mm}${dd}-S${String(seq).padStart(3, "0")}`;
    const customer = customers[seq % customers.length];
    const pickup = PLACES[seq % 8];
    let dropoff = pick(PLACES);
    if (dropoff.name === pickup.name) dropoff = PLACES[(seq + 5) % PLACES.length];
    const scheduledPickup = new Date(created.getTime() + 4 * 3600000);
    const expected = new Date(created.getTime() + (plan.late ? 12 : 30) * 3600000);
    const deliveredAt =
      plan.status === "DELIVERED" ? daysAgo(plan.deliveredDaysAgo ?? 1, 16) : undefined;

    const shipment = await prisma.shipment.upsert({
      where: { trackingCode },
      update: {},
      create: {
        trackingCode,
        customerId: customer.id,
        createdById: plan.status === "REQUESTED" ? customer.id : dispatcher.id,
        pickupAddress: pickup.name,
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        pickupContactName: customer.name,
        pickupContactPhone: customer.phone ?? "01930000000",
        dropoffAddress: dropoff.name,
        dropoffLat: dropoff.lat,
        dropoffLng: dropoff.lng,
        dropoffContactName: pick(["Store Manager", "Warehouse In-charge", "Reception", "Owner"]),
        dropoffContactPhone: `017400000${String(seq).padStart(2, "0")}`,
        description: pick(GOODS),
        weightKg: plan.weightKg,
        volumeM3: Math.round((plan.weightKg / 220) * 100) / 100,
        priority: seq % 6 === 0 ? "URGENT" : "NORMAL",
        scheduledPickupAt: scheduledPickup,
        expectedDeliveryAt: expected,
        status: plan.status,
        notes: seq % 7 === 0 ? "Fragile — handle with care, call before arrival." : undefined,
        deliveryPin: String(1000 + ((seq * 137) % 9000)),
        failureReason: plan.failureReason,
        rejectReason: plan.status === "CANCELLED" ? "Cancelled by customer before pickup" : undefined,
        deliveredAt,
        cancelledAt: plan.status === "CANCELLED" ? daysAgo(plan.createdDaysAgo - 0, 18) : undefined,
        createdAt: created,
      },
    });

    if (plan.tripKey) {
      stopCounters[plan.tripKey] = (stopCounters[plan.tripKey] ?? 0) + 1;
      await prisma.tripShipment.upsert({
        where: { shipmentId: shipment.id },
        update: {},
        create: {
          tripId: trips[plan.tripKey].id,
          shipmentId: shipment.id,
          stopOrder: stopCounters[plan.tripKey],
        },
      });
    }

    // Immutable status history (only when missing — re-seed keeps demo progress)
    const existingHistory = await prisma.shipmentStatusHistory.count({
      where: { shipmentId: shipment.id },
    });
    if (existingHistory === 0) {
      const chain = statusChain(plan.status);
      for (const [i, status] of chain.entries()) {
        await prisma.shipmentStatusHistory.create({
          data: {
            shipmentId: shipment.id,
            status,
            changedById:
              status === "REQUESTED" ? customer.id
              : ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED_DELIVERY"].includes(status)
                ? driverProfiles[seq % 3].userId ?? dispatcher.id
                : dispatcher.id,
            note:
              status === "FAILED_DELIVERY" ? plan.failureReason
              : status === "ASSIGNED" && plan.tripKey ? `Assigned to trip ${trips[plan.tripKey].tripCode}`
              : status === "DELIVERED" ? "Delivered with proof of delivery (seed)"
              : undefined,
            createdAt: new Date(created.getTime() + (i + 1) * 3 * 3600000),
          },
        });
      }
    }

    if (plan.status === "DELIVERED") {
      await prisma.proofOfDelivery.upsert({
        where: { shipmentId: shipment.id },
        update: {},
        create: {
          shipmentId: shipment.id,
          recipientName: pick(["Store Manager", "Warehouse In-charge", "Reception Desk", "Owner"]),
          signatureUrl: SIGNATURE_SVG,
          photoUrl: PHOTO_SVG,
          otpVerified: seq % 2 === 0,
          note: "Received in good condition (seed).",
          lat: dropoff.lat,
          lng: dropoff.lng,
          deliveredAt: deliveredAt ?? daysAgo(1, 16),
        },
      });
    }
  }

  // ---------------------------------------------------------- location pings
  for (const key of ["startedA", "startedB", "startedC", "done7", "done8"]) {
    const trip = trips[key];
    const existing = await prisma.locationPing.count({ where: { tripId: trip.id } });
    if (existing > 0) continue;
    const links = await prisma.tripShipment.findMany({
      where: { tripId: trip.id },
      include: { shipment: true },
      orderBy: { stopOrder: "asc" },
    });
    const first = links[0]?.shipment;
    if (!first) continue;
    const driverId = (await prisma.trip.findUnique({ where: { id: trip.id } }))!.driverId;
    const steps = key.startsWith("started") ? 7 : 5;
    for (let i = 0; i < steps; i++) {
      const f = (i + 1) / (steps + 2);
      await prisma.locationPing.create({
        data: {
          tripId: trip.id,
          driverId,
          lat: first.pickupLat + (first.dropoffLat - first.pickupLat) * f + (rand() - 0.5) * 0.004,
          lng: first.pickupLng + (first.dropoffLng - first.pickupLng) * f + (rand() - 0.5) * 0.004,
          speed: 22 + rand() * 20,
          heading: Math.floor(rand() * 360),
          recordedAt: new Date(Date.now() - (steps - i) * 12 * 60000),
        },
      });
    }
  }

  // ---------------------------------------------------------- maintenance
  const maintenanceSeed = [
    { id: "seed-maint-1", vehicle: 10, type: "REPAIR", desc: "Gearbox repair — workshop, parts ordered", sched: -2, status: "IN_PROGRESS", cost: 18500, vendor: "Agrabad Auto Care" },
    { id: "seed-maint-2", vehicle: 2, type: "ROUTINE", desc: "Engine oil, oil filter, air filter", sched: 3, status: "SCHEDULED", cost: 6500, vendor: "Toyota Service Chattogram", nextKm: 138500 },
    { id: "seed-maint-3", vehicle: 6, type: "TIRE", desc: "Replace 2 rear tires", sched: -1, status: "SCHEDULED", cost: 24000, vendor: "Kalurghat Tire House" },
    { id: "seed-maint-4", vehicle: 7, type: "INSPECTION", desc: "Annual fitness inspection", sched: 6, status: "SCHEDULED", cost: 4500, vendor: "BRTA Chattogram" },
    { id: "seed-maint-5", vehicle: 4, type: "ROUTINE", desc: "Brake pads + brake fluid", sched: -9, status: "COMPLETED", cost: 9200, vendor: "Agrabad Auto Care", nextKm: 74100 },
    { id: "seed-maint-6", vehicle: 8, type: "REPAIR", desc: "Clutch plate replacement", sched: -16, status: "COMPLETED", cost: 32000, vendor: "Hino Service Dhaka" },
    { id: "seed-maint-7", vehicle: 1, type: "ROUTINE", desc: "Full service: oil, filters, coolant", sched: -23, status: "COMPLETED", cost: 7800, vendor: "Toyota Service Chattogram", nextKm: 106200 },
    { id: "seed-maint-8", vehicle: 11, type: "INSPECTION", desc: "Insurance renewal inspection (insurance expired)", sched: 2, status: "SCHEDULED", cost: 3000, vendor: "BRTA Chattogram" },
  ] as const;
  for (const m of maintenanceSeed) {
    await prisma.maintenanceRecord.upsert({
      where: { id: m.id },
      update: {},
      create: {
        id: m.id,
        vehicleId: vehicles[m.vehicle].id,
        type: m.type,
        description: m.desc,
        scheduledDate: daysAgo(-m.sched, 9),
        completedDate: m.status === "COMPLETED" ? daysAgo(-m.sched, 17) : undefined,
        status: m.status,
        cost: m.cost,
        odometerAtService: vehicles[m.vehicle].odometerKm - 500,
        nextServiceKm: "nextKm" in m ? m.nextKm : undefined,
        nextServiceDate: daysFromNow(90),
        vendor: m.vendor,
        createdById: fleetManager.id,
      },
    });
  }

  // ---------------------------------------------------------- notifications + audit
  const notifications = [
    { id: "seed-notif-1", userId: dispatcher.id, title: "New delivery requests waiting", body: "5 customer requests need confirmation on the dispatch board.", link: "/dispatch" },
    { id: "seed-notif-2", userId: fleetManager.id, title: "Insurance expired: DHAKA-METRO-TA-1212", body: "This truck is blocked from assignment until insurance is renewed.", link: "/fleet/vehicles" },
    { id: "seed-notif-3", userId: fleetManager.id, title: "License expiring soon: Jahangir Alam", body: "Driving license expires in about 12 days.", link: "/fleet/drivers" },
    { id: "seed-notif-4", userId: customers[0].id, title: "Your shipment is on the way", body: "Track it live from My Shipments — the driver shares GPS during the trip.", link: "/shipments" },
    { id: "seed-notif-5", userId: admin.id, title: "Fleet Orbit demo data seeded", body: "44 shipments, 12 vehicles, 8 drivers. Demo accounts are on the login page.", link: "/dashboard" },
  ];
  for (const n of notifications) {
    await prisma.notification.upsert({ where: { id: n.id }, update: {}, create: n });
  }
  await prisma.auditLog.upsert({
    where: { id: "seed-audit-1" },
    update: {},
    create: {
      id: "seed-audit-1",
      actorId: admin.id,
      action: "system.seeded",
      entity: "User",
      entityId: admin.id,
      meta: { shipments: plans.length, vehicles: vehicles.length, drivers: driverProfiles.length },
    },
  });

  const counts = {
    users: await prisma.user.count(),
    vehicles: await prisma.vehicle.count(),
    drivers: await prisma.driverProfile.count(),
    shipments: await prisma.shipment.count(),
    trips: await prisma.trip.count(),
  };
  console.log("Seed complete:", counts);
  console.log("Demo logins: admin@fleetorbit.demo/Admin@123 · dispatcher@fleetorbit.demo/Dispatcher@123 ·");
  console.log("  fleet@fleetorbit.demo/Fleet@123 · driver@fleetorbit.demo/Driver@123 · customer@fleetorbit.demo/Customer@123");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
