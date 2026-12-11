// Phase 15: straight-line distance of a field worker's days. Pure, so every rule has a test.
// Phase 17 (travelling allowance = km x rate) uses the same numbers.
import {
  KM_MAX_ACCURACY_M,
  KM_MAX_SPEED_KMH,
  KM_TRACK_MAX_ACCURACY_M,
  type FieldPointKind,
  type KmNote,
} from '@lk/shared';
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
  /** Metres, as the phone reported it; null or missing when unknown (used). */
  accuracyM?: number | null;
  /** The work session it belongs to: a trip counts only between points of one session. */
  sessionId: string | null;
  /** TRACK points have a stricter accuracy limit (GPS jitter); missing = a manual point. */
  kind?: FieldPointKind;
}

/** The accuracy above which a point is not used, by kind. */
export const maxAccuracyM = (kind: FieldPointKind | undefined): number =>
  kind === 'TRACK' ? KM_TRACK_MAX_ACCURACY_M : KM_MAX_ACCURACY_M;

/** Rounded to 0.1 km (what the owner sees and Phase 17 pays). */
export const roundKm = (km: number): number => Math.round(km * 10) / 10;

/** True when going `km` in `ms` milliseconds is faster than KM_MAX_SPEED_KMH. */
export function tooFast(km: number, ms: number): boolean {
  if (km === 0) return false;
  if (ms <= 0) return true;
  return km / (ms / 3_600_000) > KM_MAX_SPEED_KMH;
}

export interface KmTrip<T> {
  point: T;
  /** The Asia/Kolkata day of the point. */
  date: string;
  /** km of the trip from the previous usable point to this one (0 when none or not counted). */
  km: number;
  /** Why this located point adds nothing (null otherwise, and for points without a position). */
  note: KmNote | null;
}

/**
 * The km rules (decided with the user 2026-12-10, changed 2026-12-11), over points in time order:
 * - a point without a position, or less accurate than KM_MAX_ACCURACY_M (a tracked point:
 *   KM_TRACK_MAX_ACCURACY_M), is not used;
 * - a trip goes from the previous usable point to the next one of the SAME work session. A
 *   break ends a session, so travel during a break is not counted (2026-12-11); a check-in on
 *   a break (no session) is a visit without km. A trip across midnight inside one session
 *   counts on the new day;
 * - a trip faster than KM_MAX_SPEED_KMH is not counted (the next trip starts from its end);
 * - no daily cap.
 */
export function kmTrips<T extends DistancePoint>(points: readonly T[]): KmTrip<T>[] {
  const sorted = [...points].sort((a, b) => a.at.getTime() - b.at.getTime());
  const trips: KmTrip<T>[] = [];
  let previous: (T & GeoPoint) | null = null;
  for (const point of sorted) {
    const date = istDateString(point.at);
    if (point.lat === null || point.lng === null) {
      trips.push({ point, date, km: 0, note: null });
      continue;
    }
    if (point.accuracyM != null && point.accuracyM > maxAccuracyM(point.kind)) {
      trips.push({ point, date, km: 0, note: 'LOW_ACCURACY' });
      continue;
    }
    const located = point as T & GeoPoint;
    let km = 0;
    let note: KmNote | null = null;
    if (previous && previous.sessionId !== null && previous.sessionId === point.sessionId) {
      const distance = haversineKm(previous, located);
      if (tooFast(distance, point.at.getTime() - previous.at.getTime())) note = 'TOO_FAST';
      else km = distance;
    }
    trips.push({ point, date, km, note });
    previous = located;
  }
  return trips;
}

/** The km of points of one day (not rounded; round the total you show). */
export function dayKm(points: readonly DistancePoint[]): number {
  return kmTrips(points).reduce((sum, trip) => sum + trip.km, 0);
}

/**
 * Points grouped by their Asia/Kolkata day (oldest first), each with its km note, and each
 * day's km rounded to 0.1. A day's km includes a trip that came across midnight into it.
 */
export function kmPerDay<T extends DistancePoint>(
  points: readonly T[],
): { date: string; km: number; points: (T & { kmNote: KmNote | null })[] }[] {
  const byDay = new Map<string, { km: number; points: (T & { kmNote: KmNote | null })[] }>();
  for (const trip of kmTrips(points)) {
    const day = byDay.get(trip.date) ?? { km: 0, points: [] };
    day.km += trip.km;
    day.points.push({ ...trip.point, kmNote: trip.note });
    byDay.set(trip.date, day);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, day]) => ({ date, km: roundKm(day.km), points: day.points }));
}
