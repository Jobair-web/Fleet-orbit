import { clsx, type ClassValue } from "clsx";
import { format, formatDistanceToNow } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export const fmtKg = (n: number) =>
  `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} kg`;
export const fmtMoney = (n: number) =>
  `৳${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
export const fmtDate = (d: Date | string) => format(new Date(d), "dd MMM yyyy");
export const fmtDateTime = (d: Date | string) =>
  format(new Date(d), "dd MMM yyyy, h:mm a");
export const fmtAgo = (d: Date | string) =>
  formatDistanceToNow(new Date(d), { addSuffix: true });

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomBlock(len: number) {
  let out = "";
  for (let i = 0; i < len; i++)
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return out;
}

/** FO-YYMMDD-XXXX, e.g. FO-251224-7K2P */
export function generateTrackingCode(now = new Date()): string {
  const yy = String(now.getFullYear()).slice(2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `FO-${yy}${mm}${dd}-${randomBlock(4)}`;
}

export function generateTripCode(now = new Date()): string {
  const yy = String(now.getFullYear()).slice(2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `TRIP-${yy}${mm}${dd}-${randomBlock(4)}`;
}

export function generateDeliveryPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

/** Haversine distance in km — used for ETA estimates. */
export function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Rough ETA in minutes assuming 28 km/h average city/highway mix. */
export function etaMinutes(km: number): number {
  return Math.max(1, Math.round((km / 28) * 60));
}

export function paginationParams(url: URL, defaultSize = 20) {
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number(url.searchParams.get("pageSize") ?? defaultSize) || defaultSize),
  );
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function pageResult<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}
