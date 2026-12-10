// Phase 15: straight-line distance of a field worker's day. Pure, so every rule has a test.
// Phase 17 (travelling allowance = km x rate) uses the same numbers.
import { istDateString } from '../lib/clock';

/** Mean Earth radius (IUGG), km. */
const EARTH_RADIUS_KM = 6371.0088;

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Great-circle (haversine) distance in km. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface DistancePoint {
  at: Date;
  /** Null when no position was saved (denied, unavailable, not sent): skipped. */
  lat: number | null;
  lng: number | null;
}

/** Rounded to 0.1 km (what the owner sees and Phase 17 pays). */
export const roundKm = (km: number): number => Math.round(km * 10) / 10;

/**
 * The straight-line km of one day: the sum between consecutive located points in time order.
 * Not rounded (round the total you show).
 */
export function dayKm(points: readonly DistancePoint[]): number {
  const located = points
    .filter((p): p is DistancePoint & GeoPoint => p.lat !== null && p.lng !== null)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  let km = 0;
  for (let i = 1; i < located.length; i++) {
    km += haversineKm(located[i - 1] as GeoPoint, located[i] as GeoPoint);
  }
  return km;
}

/** Points grouped by their Asia/Kolkata day, each day's km rounded to 0.1, oldest day first. */
export function kmPerDay<T extends DistancePoint>(
  points: readonly T[],
): { date: string; km: number; points: T[] }[] {
  const byDay = new Map<string, T[]>();
  for (const p of [...points].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const date = istDateString(p.at);
    const list = byDay.get(date) ?? [];
    list.push(p);
    byDay.set(date, list);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, km: roundKm(dayKm(list)), points: list }));
}
