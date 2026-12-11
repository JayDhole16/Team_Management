import type { FieldLocation } from '@lk/shared';

/** How long the phone may take to find the position once allowed. */
export const LOCATION_TIMEOUT_MS = 15_000;
/**
 * Browsers start their own timeout only after the person answers the "Allow location?" prompt,
 * so a prompt left open would wait forever. After this long the day goes on without a position.
 */
export const LOCATION_GIVE_UP_MS = 45_000;

/** The parts of a browser position we use (GeolocationPosition). */
export interface PositionLike {
  coords: { latitude: number; longitude: number; accuracy: number };
}

/** The browser's error codes (GeolocationPositionError). */
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

/** A browser position as the server takes it (accuracy rounded to whole metres, capped). */
export function positionToLocation(pos: PositionLike): FieldLocation {
  const { latitude, longitude, accuracy } = pos.coords;
  return {
    status: 'OK',
    lat: Math.min(90, Math.max(-90, latitude)),
    lng: Math.min(180, Math.max(-180, longitude)),
    accuracyM: Math.min(100_000, Math.max(0, Math.round(Number.isFinite(accuracy) ? accuracy : 0))),
  };
}

/**
 * The route tracker's latest position (2026-12-11). While it watches the location, Start day,
 * Check in and End day use it when it is at most FRESH_FIX_MS old instead of asking the browser
 * again (faster, and a second request can wait behind the watch).
 */
export const FRESH_FIX_MS = 15_000;
let tracked: { location: FieldLocation; receivedAt: number } | null = null;

export function rememberFix(location: FieldLocation, receivedAt = Date.now()): void {
  tracked = { location, receivedAt };
}

export function forgetFix(): void {
  tracked = null;
}

function freshFix(now = Date.now()): FieldLocation | null {
  return tracked && now - tracked.receivedAt <= FRESH_FIX_MS ? tracked.location : null;
}

export function errorToLocation(error: { code: number }): FieldLocation {
  if (error.code === PERMISSION_DENIED) return { status: 'DENIED' };
  if (error.code === TIMEOUT) return { status: 'TIMEOUT' };
  return { status: 'UNAVAILABLE' };
}

/**
 * Reads the position once, when the field worker presses Start day, Check in or End day (a fresh
 * position of the route tracker is used instead). Never fails: no position gives DENIED,
 * UNAVAILABLE or TIMEOUT, and the day goes on (the owner sees that the location was not
 * available).
 */
export function getLocation(
  geo: Pick<Geolocation, 'getCurrentPosition'> | undefined = globalThis.navigator?.geolocation,
  giveUpMs = LOCATION_GIVE_UP_MS,
): Promise<FieldLocation> {
  const fresh = freshFix();
  if (fresh) return Promise.resolve(fresh);
  // Phones share the position only with secure (https) pages.
  if (!geo || globalThis.isSecureContext === false)
    return Promise.resolve({ status: 'UNAVAILABLE' });
  return new Promise((resolve) => {
    let done = false;
    const finish = (location: FieldLocation) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(location);
    };
    const timer = setTimeout(() => finish({ status: 'TIMEOUT' }), giveUpMs);
    try {
      geo.getCurrentPosition(
        (pos) => finish(positionToLocation(pos)),
        (err) => finish(errorToLocation(err)),
        { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS, maximumAge: 0 },
      );
    } catch {
      finish({ status: 'UNAVAILABLE' });
    }
  });
}

/** What to tell the field worker when no position was saved. */
export function locationProblemText(location: FieldLocation): string | null {
  switch (location.status) {
    case 'OK':
      return null;
    case 'DENIED':
      return 'Location is blocked for this website, so it was not saved. To allow it, open the browser menu, then Site settings (or the lock icon next to the address), then Location: Allow.';
    case 'TIMEOUT':
      return 'Your phone took too long to find your location, so it was not saved. Turn on Location in the phone settings and try outdoors.';
    case 'UNAVAILABLE':
      return 'Your location could not be read, so it was not saved. Turn on Location in the phone settings.';
  }
}
