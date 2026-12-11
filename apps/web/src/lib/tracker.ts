import {
  KM_TRACK_MAX_ACCURACY_M,
  TRACK_BATCH_MAX,
  TRACK_MIN_DISTANCE_M,
  TRACK_MIN_INTERVAL_SEC,
  type TrackPoint,
} from '@lk/shared';

/**
 * Route tracking on a field worker's phone (decided 2026-12-11): pure parts, unit-tested. The
 * page keeps a fix only when it is accurate enough and the phone has moved since the last kept
 * one, queues it in memory (never on the phone's storage) and sends it in batches.
 */

export interface Fix {
  /** Milliseconds (the browser position's timestamp). */
  at: number;
  lat: number;
  lng: number;
  accuracyM: number;
}

/** Metres between two fixes (haversine, mean Earth radius). */
export function distanceM(a: Pick<Fix, 'lat' | 'lng'>, b: Pick<Fix, 'lat' | 'lng'>): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Keep this fix? Never a too inaccurate one. The first fix of a work session always (the start
 * of the route); later ones after TRACK_MIN_INTERVAL_SEC and a move of at least
 * TRACK_MIN_DISTANCE_M and at least the fix's own accuracy (so standing still adds nothing).
 */
export function shouldKeep(fix: Fix, lastKept: Fix | null): boolean {
  if (!(fix.accuracyM <= KM_TRACK_MAX_ACCURACY_M)) return false;
  if (!lastKept) return true;
  if (fix.at - lastKept.at < TRACK_MIN_INTERVAL_SEC * 1000) return false;
  return distanceM(lastKept, fix) >= Math.max(TRACK_MIN_DISTANCE_M, fix.accuracyM);
}

/**
 * A batch the server did not take: sent again after a network error (status 0), a rate limit
 * (429) or a server error (5xx); any other refusal (403 not a field worker, 409 consent needed,
 * 400) is final, so those points are dropped instead of blocking newer ones.
 */
export function shouldRetryTrack(status: number): boolean {
  return status === 0 || status === 429 || status >= 500;
}

/** Points waiting to be sent: memory only, the oldest dropped past `limit`. */
export class TrackQueue {
  private points: TrackPoint[] = [];
  constructor(private readonly limit = 600) {}

  get size(): number {
    return this.points.length;
  }

  add(fix: Fix): void {
    this.points.push({
      at: new Date(fix.at).toISOString(),
      lat: fix.lat,
      lng: fix.lng,
      accuracyM: Math.round(fix.accuracyM),
    });
    if (this.points.length > this.limit) this.points.splice(0, this.points.length - this.limit);
  }

  /** The next batch (oldest first), removed from the queue. */
  take(max = TRACK_BATCH_MAX): TrackPoint[] {
    return this.points.splice(0, max);
  }

  /** A batch that could not be sent goes back to the front. */
  putBack(batch: TrackPoint[]): void {
    this.points.unshift(...batch);
    if (this.points.length > this.limit) this.points.splice(0, this.points.length - this.limit);
  }
}
