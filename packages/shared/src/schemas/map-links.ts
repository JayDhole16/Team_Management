/**
 * "Open in map" links (Google Maps URLs) for Field visits and My travel. They are plain links a
 * person clicks: the server never calls Google, and nothing is sent until someone opens one.
 */

/** Google Maps takes at most 10 places in a route link (origin, 8 stops, destination). */
export const ROUTE_MAX_POINTS = 10;

export interface MaybeLatLng {
  lat: number | null;
  lng: number | null;
}

interface LatLng {
  lat: number;
  lng: number;
}

const place = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export function pointMapUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${place({ lat, lng })}`;
}

/** `count` items spread evenly over `items` (all of them when there are not more). */
export function spreadEvenly<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  return Array.from({ length: count }, (_, i) => {
    const at = Math.floor(((i + 0.5) * items.length) / count);
    return items.at(at) as T;
  });
}

/**
 * The located points of a day in time order, as one route; null with fewer than two. A tracked
 * day has hundreds of points: the stops are spread evenly along it, the first and the last
 * point stay.
 */
export function routeMapUrl(points: readonly MaybeLatLng[]): string | null {
  const located: LatLng[] = [];
  for (const p of points)
    if (p.lat !== null && p.lng !== null) located.push({ lat: p.lat, lng: p.lng });
  const [origin] = located;
  const destination = located.at(-1);
  if (located.length < 2 || !origin || !destination) return null;
  const stops = spreadEvenly(located.slice(1, -1), ROUTE_MAX_POINTS - 2);
  const params: [string, string][] = [
    ['api', '1'],
    ['origin', place(origin)],
    ['destination', place(destination)],
    ['travelmode', 'driving'],
  ];
  if (stops.length > 0) params.push(['waypoints', stops.map(place).join('|')]);
  const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `https://www.google.com/maps/dir/?${query}`;
}
