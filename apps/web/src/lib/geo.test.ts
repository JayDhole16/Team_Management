import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  errorToLocation,
  forgetFix,
  FRESH_FIX_MS,
  getLocation,
  locationProblemText,
  positionToLocation,
  rememberFix,
  type PositionLike,
} from './geo';
import { pointMapUrl, routeMapUrl, ROUTE_MAX_POINTS } from './mapLinks';

const pos = (latitude: number, longitude: number, accuracy: number): PositionLike => ({
  coords: { latitude, longitude, accuracy },
});

type Geo = Pick<Geolocation, 'getCurrentPosition'>;

describe('reading the location (field workers)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('turns a position into what the server takes', () => {
    expect(positionToLocation(pos(19.0544, 72.8406, 24.6))).toEqual({
      status: 'OK',
      lat: 19.0544,
      lng: 72.8406,
      accuracyM: 25,
    });
    // A very rough position (cell towers) is capped, never refused.
    expect(positionToLocation(pos(19, 72, 250_000))).toMatchObject({ accuracyM: 100_000 });
    expect(positionToLocation(pos(19, 72, Number.NaN))).toMatchObject({ accuracyM: 0 });
  });

  it('maps browser errors to the reason', () => {
    expect(errorToLocation({ code: 1 })).toEqual({ status: 'DENIED' });
    expect(errorToLocation({ code: 2 })).toEqual({ status: 'UNAVAILABLE' });
    expect(errorToLocation({ code: 3 })).toEqual({ status: 'TIMEOUT' });
  });

  it('resolves with the position, or with the reason there is none', async () => {
    const ok: Geo = { getCurrentPosition: (success) => success(pos(18.9, 72.8, 10) as never) };
    await expect(getLocation(ok)).resolves.toMatchObject({ status: 'OK', lat: 18.9 });
    const denied: Geo = {
      getCurrentPosition: (_s, error) => error?.({ code: 1 } as GeolocationPositionError),
    };
    await expect(getLocation(denied)).resolves.toEqual({ status: 'DENIED' });
    await expect(getLocation(undefined)).resolves.toEqual({ status: 'UNAVAILABLE' });
    const throws: Geo = {
      getCurrentPosition: () => {
        throw new Error('blocked');
      },
    };
    await expect(getLocation(throws)).resolves.toEqual({ status: 'UNAVAILABLE' });
  });

  it('gives up when the "Allow location?" prompt is never answered', async () => {
    vi.useFakeTimers();
    const silent: Geo = { getCurrentPosition: () => undefined };
    const result = getLocation(silent, 1000);
    vi.advanceTimersByTime(1000);
    await expect(result).resolves.toEqual({ status: 'TIMEOUT' });
  });

  it("uses the route tracker's fresh position instead of asking again", async () => {
    const never: Geo = {
      getCurrentPosition: () => {
        throw new Error('not asked');
      },
    };
    rememberFix({ status: 'OK', lat: 19.05, lng: 72.84, accuracyM: 8 }, Date.now());
    await expect(getLocation(never)).resolves.toEqual({
      status: 'OK',
      lat: 19.05,
      lng: 72.84,
      accuracyM: 8,
    });
    // Too old: the browser is asked (and here it throws: UNAVAILABLE).
    rememberFix(
      { status: 'OK', lat: 19.05, lng: 72.84, accuracyM: 8 },
      Date.now() - FRESH_FIX_MS - 1,
    );
    await expect(getLocation(never)).resolves.toEqual({ status: 'UNAVAILABLE' });
    forgetFix();
  });

  it('explains how to allow a blocked location', () => {
    expect(locationProblemText({ status: 'OK', lat: 1, lng: 1, accuracyM: 1 })).toBeNull();
    expect(locationProblemText({ status: 'DENIED' })).toMatch(/Site settings/);
    expect(locationProblemText({ status: 'TIMEOUT' })).toMatch(/too long/);
  });
});

describe('map links (owner, Field visits)', () => {
  it('links one point', () => {
    expect(pointMapUrl(19.0544, 72.8406)).toBe(
      'https://www.google.com/maps/search/?api=1&query=19.054400,72.840600',
    );
  });

  it('routes the located points of a day in order', () => {
    const url = routeMapUrl([
      { lat: 18.9398, lng: 72.8355 },
      { lat: null, lng: null },
      { lat: 18.922, lng: 72.8347 },
      { lat: 19.0544, lng: 72.8406 },
    ]);
    const params = new URL(url ?? '').searchParams;
    expect(params.get('origin')).toBe('18.939800,72.835500');
    expect(params.get('waypoints')).toBe('18.922000,72.834700');
    expect(params.get('destination')).toBe('19.054400,72.840600');
  });

  it('needs two located points, and keeps at most ten places', () => {
    expect(
      routeMapUrl([
        { lat: 18.9, lng: 72.8 },
        { lat: null, lng: null },
      ]),
    ).toBeNull();
    const many = Array.from({ length: 15 }, (_, i) => ({ lat: 19 + i / 100, lng: 72.8 }));
    const params = new URL(routeMapUrl(many) ?? '').searchParams;
    expect(params.get('waypoints')?.split('|')).toHaveLength(ROUTE_MAX_POINTS - 2);
    // The last point of the day is always the destination.
    expect(params.get('destination')).toBe('19.140000,72.800000');
    // The stops are spread along the route, not the first eight.
    expect(params.get('waypoints')?.split('|').at(-1)).toBe('19.130000,72.800000');
  });
});
