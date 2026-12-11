import { KM_TRACK_MAX_ACCURACY_M, TRACK_MIN_INTERVAL_SEC } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { distanceM, shouldKeep, shouldRetryTrack, TrackQueue, type Fix } from './tracker';

const base: Fix = {
  at: Date.parse('2026-12-11T05:00:00Z'),
  lat: 19.0544,
  lng: 72.8406,
  accuracyM: 10,
};
/** `metres` north of `fix`, `sec` later. */
const north = (fix: Fix, metres: number, sec: number, accuracyM = 10): Fix => ({
  at: fix.at + sec * 1000,
  lat: fix.lat + metres / 111_195,
  lng: fix.lng,
  accuracyM,
});

describe('route tracking filter', () => {
  it('measures metres', () => {
    expect(distanceM(base, north(base, 100, 0))).toBeCloseTo(100, 0);
  });

  it('keeps the first accurate fix of a session', () => {
    expect(shouldKeep(base, null)).toBe(true);
    expect(shouldKeep({ ...base, accuracyM: KM_TRACK_MAX_ACCURACY_M + 1 }, null)).toBe(false);
  });

  it('keeps a fix only after moving 50 m and at least its accuracy', () => {
    expect(shouldKeep(north(base, 40, 60), base)).toBe(false);
    expect(shouldKeep(north(base, 60, 60), base)).toBe(true);
    // 60 m with a 80 m accuracy could be jitter.
    expect(shouldKeep(north(base, 60, 60, 80), base)).toBe(false);
  });

  it(`keeps at most one fix every ${TRACK_MIN_INTERVAL_SEC} s`, () => {
    expect(shouldKeep(north(base, 200, TRACK_MIN_INTERVAL_SEC - 1), base)).toBe(false);
    expect(shouldKeep(north(base, 200, TRACK_MIN_INTERVAL_SEC), base)).toBe(true);
  });
});

describe('track queue', () => {
  it('sends in batches, oldest first, and puts a failed batch back', () => {
    const queue = new TrackQueue();
    for (let i = 0; i < 70; i++) queue.add(north(base, i * 100, i * 20));
    const first = queue.take();
    expect(first).toHaveLength(60);
    expect(first[0]).toEqual({
      at: '2026-12-11T05:00:00.000Z',
      lat: 19.0544,
      lng: 72.8406,
      accuracyM: 10,
    });
    expect(queue.size).toBe(10);
    queue.putBack(first);
    expect(queue.size).toBe(70);
    expect(queue.take(1)[0]?.at).toBe('2026-12-11T05:00:00.000Z');
  });

  it('keeps memory bounded: the oldest points go first', () => {
    const queue = new TrackQueue(5);
    for (let i = 0; i < 8; i++) queue.add(north(base, i * 100, i * 20));
    expect(queue.size).toBe(5);
    expect(queue.take(1)[0]?.at).toBe(new Date(base.at + 3 * 20_000).toISOString());
  });
});

describe('failed sends', () => {
  it('retries a network error, a rate limit or a server error, never a final refusal', () => {
    expect([0, 429, 500, 503].map(shouldRetryTrack)).toEqual([true, true, true, true]);
    expect([400, 403, 409].map(shouldRetryTrack)).toEqual([false, false, false]);
  });
});
