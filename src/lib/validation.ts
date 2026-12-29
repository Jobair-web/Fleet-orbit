import { z } from "zod";

/** Shared Zod schemas — used by react-hook-form on the client and re-parsed
 *  on the server for every mutation. Never trust client input. */

export const roleEnum = z.enum(["ADMIN", "DISPATCHER", "FLEET_MANAGER", "DRIVER", "CUSTOMER"]);
export type RoleName = z.infer<typeof roleEnum>;

export const loginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

export const registerSchema = z.object({
  name: z.string().min(2, "Name is too short"),
  email: z.string().email("Enter a valid email"),
  phone: z.string().min(6, "Enter a phone number").optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-180).max(180);

export const shipmentCreateSchema = z.object({
  customerId: z.string().min(1).optional(), // dispatcher may create for a customer
  pickupAddress: z.string().min(3, "Pickup address is required"),
  pickupLat: lat,
  pickupLng: lng,
  pickupContactName: z.string().min(2, "Pickup contact name is required"),
  pickupContactPhone: z.string().min(6, "Pickup contact phone is required"),
  dropoffAddress: z.string().min(3, "Drop-off address is required"),
  dropoffLat: lat,
  dropoffLng: lng,
  dropoffContactName: z.string().min(2, "Drop-off contact name is required"),
  dropoffContactPhone: z.string().min(6, "Drop-off contact phone is required"),
  description: z.string().min(2, "Describe the goods"),
  weightKg: z.coerce.number().positive("Weight must be more than 0").max(100000),
  volumeM3: z.coerce.number().positive().max(1000).optional().nullable(),
  priority: z.enum(["NORMAL", "URGENT"]).default("NORMAL"),
  scheduledPickupAt: z.coerce.date(),
  expectedDeliveryAt: z.coerce.date().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});
export type ShipmentCreateInput = z.infer<typeof shipmentCreateSchema>;

export const shipmentEditSchema = shipmentCreateSchema.partial().extend({
  // customerId cannot be changed by edit
  customerId: z.undefined().optional(),
});

export const vehicleSchema = z.object({
  plateNumber: z.string().min(3, "Plate number is required").max(30),
  type: z.enum(["VAN", "TRUCK", "PICKUP", "BIKE", "COVERED_VAN"]),
  make: z.string().min(1, "Make is required"),
  model: z.string().min(1, "Model is required"),
  year: z.coerce.number().int().min(1980).max(2100),
  maxLoadKg: z.coerce.number().positive("Capacity must be more than 0"),
  maxVolumeM3: z.coerce.number().positive().optional().nullable(),
  fuelType: z.enum(["DIESEL", "PETROL", "CNG", "ELECTRIC", "HYBRID"]).default("DIESEL"),
  odometerKm: z.coerce.number().min(0).default(0),
  status: z.enum(["AVAILABLE", "ON_TRIP", "IN_MAINTENANCE", "OUT_OF_SERVICE"]).default("AVAILABLE"),
  insuranceExpiry: z.coerce.date(),
  registrationExpiry: z.coerce.date(),
});
export type VehicleInput = z.infer<typeof vehicleSchema>;

export const driverCreateSchema = z.object({
  name: z.string().min(2, "Name is required"),
  email: z.string().email("Enter a valid email"),
  phone: z.string().min(6).optional().or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters"),
  licenseNumber: z.string().min(3, "License number is required"),
  licenseType: z.string().min(1).default("Light"),
  licenseExpiry: z.coerce.date(),
  status: z.enum(["AVAILABLE", "ON_TRIP", "OFF_DUTY", "SUSPENDED"]).default("AVAILABLE"),
});

export const driverEditSchema = z.object({
  name: z.string().min(2).optional(),
  phone: z.string().optional().nullable(),
  licenseNumber: z.string().min(3).optional(),
  licenseType: z.string().min(1).optional(),
  licenseExpiry: z.coerce.date().optional(),
  status: z.enum(["AVAILABLE", "ON_TRIP", "OFF_DUTY", "SUSPENDED"]).optional(),
  rating: z.coerce.number().min(0).max(5).optional(),
  isArchived: z.boolean().optional(),
});

export const staffCreateSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().optional().or(z.literal("")),
  password: z.string().min(8),
  role: roleEnum,
});

export const userEditSchema = z.object({
  name: z.string().min(2).optional(),
  phone: z.string().optional().nullable(),
  role: roleEnum.optional(),
  isActive: z.boolean().optional(),
});

export const assignTripSchema = z.object({
  shipmentId: z.string().min(1),
  driverId: z.string().min(1), // DriverProfile id
  vehicleId: z.string().min(1),
  plannedStartAt: z.coerce.date().optional(),
  // When set, add the shipment to this existing trip instead of creating one.
  tripId: z.string().min(1).optional(),
});

export const tripActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add-shipment"), shipmentId: z.string().min(1) }),
  z.object({ action: z.literal("remove-shipment"), shipmentId: z.string().min(1) }),
  z.object({
    action: z.literal("reorder"),
    order: z.array(z.object({ shipmentId: z.string().min(1), stopOrder: z.number().int().min(1) })).min(1),
  }),
  z.object({ action: z.literal("swap-vehicle"), vehicleId: z.string().min(1) }),
  z.object({ action: z.literal("swap-driver"), driverId: z.string().min(1) }),
  z.object({ action: z.literal("cancel"), reason: z.string().max(500).optional() }),
]);

export const statusChangeSchema = z.object({
  to: z.enum([
    "CONFIRMED",
    "CANCELLED",
    "PICKED_UP",
    "IN_TRANSIT",
    "OUT_FOR_DELIVERY",
    "FAILED_DELIVERY",
    "RETURNED",
  ]),
  note: z.string().max(1000).optional(),
  lat: lat.optional(),
  lng: lng.optional(),
  // dispatcher reschedule after FAILED_DELIVERY
  reschedulePickupAt: z.coerce.date().optional(),
});

export const podSchema = z.object({
  recipientName: z.string().min(2, "Recipient name is required"),
  signatureUrl: z.string().max(2_000_000).optional().nullable(),
  photoUrl: z.string().max(4_000_000).optional().nullable(),
  pin: z.string().length(4).optional().or(z.literal("")),
  note: z.string().max(1000).optional().nullable(),
  lat: lat.optional().nullable(),
  lng: lng.optional().nullable(),
});

export const locationPingSchema = z.object({
  lat,
  lng,
  speed: z.coerce.number().min(0).max(300).optional().nullable(),
  heading: z.coerce.number().min(0).max(360).optional().nullable(),
  recordedAt: z.coerce.date().optional(),
});

export const maintenanceSchema = z.object({
  vehicleId: z.string().min(1),
  type: z.enum(["ROUTINE", "REPAIR", "INSPECTION", "TIRE", "OTHER"]),
  description: z.string().min(2),
  scheduledDate: z.coerce.date(),
  status: z.enum(["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).default("SCHEDULED"),
  cost: z.coerce.number().min(0).default(0),
  odometerAtService: z.coerce.number().min(0).optional().nullable(),
  nextServiceKm: z.coerce.number().min(0).optional().nullable(),
  nextServiceDate: z.coerce.date().optional().nullable(),
  vendor: z.string().max(200).optional().nullable(),
});

export const maintenanceEditSchema = maintenanceSchema.partial().extend({
  completedDate: z.coerce.date().optional().nullable(),
});
