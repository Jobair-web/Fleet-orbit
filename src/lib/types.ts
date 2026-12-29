/** Client-side DTO shapes returned by the API routes (dates arrive as ISO strings). */

export type Role = "ADMIN" | "DISPATCHER" | "FLEET_MANAGER" | "DRIVER" | "CUSTOMER";

export interface MeUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export interface ShipmentDTO {
  id: string;
  trackingCode: string;
  customerId: string;
  createdById: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  pickupContactName: string;
  pickupContactPhone: string;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  dropoffContactName: string;
  dropoffContactPhone: string;
  description: string;
  weightKg: number;
  volumeM3: number | null;
  priority: "NORMAL" | "URGENT";
  scheduledPickupAt: string;
  expectedDeliveryAt: string | null;
  status: string;
  notes: string | null;
  deliveryPin: string | null;
  rejectReason: string | null;
  failureReason: string | null;
  deliveredAt: string | null;
  createdAt: string;
  customer?: { id: string; name: string; email?: string; phone: string | null };
  tripShipment?: {
    id: string;
    stopOrder: number;
    trip: TripDTO;
  } | null;
  statusHistory?: {
    id: string;
    status: string;
    note: string | null;
    createdAt: string;
    changedBy: { name: string; role: string } | null;
  }[];
  proofOfDelivery?: PodDTO | null;
}

export interface PodDTO {
  id: string;
  shipmentId: string;
  recipientName: string;
  signatureUrl: string | null;
  photoUrl: string | null;
  otpVerified: boolean;
  note: string | null;
  lat: number | null;
  lng: number | null;
  deliveredAt: string;
}

export interface VehicleDTO {
  id: string;
  plateNumber: string;
  type: string;
  make: string;
  model: string;
  year: number;
  maxLoadKg: number;
  maxVolumeM3: number | null;
  fuelType: string;
  odometerKm: number;
  status: string;
  insuranceExpiry: string;
  registrationExpiry: string;
  isArchived: boolean;
  currentLoadKg?: number;
  currentLoadVolumeM3?: number;
  remainingKg?: number;
  activeTripCode?: string | null;
  blockReason?: string | null;
  hasActiveTrip?: boolean;
}

export interface DriverDTO {
  id: string;
  licenseNumber: string;
  licenseType: string;
  licenseExpiry: string;
  status: string;
  rating: number;
  isArchived: boolean;
  user: { id: string; name: string; email: string; phone: string | null; isActive: boolean };
  activeTrip?: { id: string; tripCode: string; status: string } | null;
  totalTrips?: number;
  blockReason?: string | null;
  licenseDaysLeft?: number;
  trips?: TripDTO[];
}

export interface TripDTO {
  id: string;
  tripCode: string;
  driverId: string;
  vehicleId: string;
  status: string;
  plannedStartAt: string;
  startedAt: string | null;
  endedAt: string | null;
  startOdometer: number | null;
  endOdometer: number | null;
  distanceKm: number | null;
  vehicle: VehicleDTO;
  driver: {
    id: string;
    userId?: string;
    status?: string;
    rating?: number;
    user: { id: string; name: string; phone: string | null; email?: string };
  };
  shipments: { id: string; stopOrder: number; shipment: ShipmentDTO }[];
  locationPings?: PingDTO[];
  latestPing?: PingDTO | null;
  loadKg?: number;
  loadVolumeM3?: number;
}

export interface PingDTO {
  id: string;
  lat: number;
  lng: number;
  speed: number | null;
  heading: number | null;
  recordedAt: string;
}

export interface PageDTO<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
