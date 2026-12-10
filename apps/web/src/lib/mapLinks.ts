import type { FieldPoint } from '@lk/shared';

/**
 * "Open in map" links for the owner's Field visits page (Google Maps URLs). They are plain links
 * the owner clicks: the server never calls Google, and nothing is sent until the owner opens one.
 */

/** Google Maps takes at most 10 places in a route link (origin, 8 stops, destination). */
export const ROUTE_MAX_POINTS = 10;

interface LatLng {
  lat: number;
  lng: number;
}

const place = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export function pointMapUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${place({ lat, lng })}`;
}

/** The located points of a day in time order; null when fewer than two (nothing to route). */
export function routeMapUrl(points: Pick<FieldPoint, 'lat' | 'lng'>[]): string | null {
  const located: LatLng[] = [];
  for (const p of points)
    if (p.lat !== null && p.lng !== null) located.push({ lat: p.lat, lng: p.lng });
  const [origin] = located;
  const destination = located.at(-1);
  if (located.length < 2 || !origin || !destination) return null;
  // Too many places: the first ones up to the limit, then the last one.
  const stops = located.slice(1, -1).slice(0, ROUTE_MAX_POINTS - 2);
  const params = new URLSearchParams({
    api: '1',
    origin: place(origin),
    destination: place(destination),
    travelmode: 'driving',
  });
  if (stops.length > 0) params.set('waypoints', stops.map(place).join('|'));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
