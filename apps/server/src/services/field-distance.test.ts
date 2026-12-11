import { describe, expect, it } from 'vitest';
import { KM_MAX_ACCURACY_M, KM_TRACK_MAX_ACCURACY_M } from '@lk/shared';
import { dayKm, haversineKm, kmPerDay, roundKm, tooFast } from './field-distance';

// Mumbai landmarks (rounded); expected distances from the haversine formula.
const CST = { lat: 18.9398, lng: 72.8355 };
const GATEWAY = { lat: 18.922, lng: 72.8347 };
const BANDRA = { lat: 19.0544, lng: 72.8406 };

const at = (iso: string) => new Date(iso);

describe('haversineKm', () => {
  it('is 0 for the same point and symmetric', () => {
    expect(haversineKm(CST, CST)).toBe(0);
    expect(haversineKm(CST, GATEWAY)).toBeCloseTo(haversineKm(GATEWAY, CST), 10);
  });

  it('matches known distances', () => {
    // 0.0178 degrees of latitude is about 1.98 km.
    expect(haversineKm(CST, GATEWAY)).toBeCloseTo(1.98, 1);
    expect(haversineKm(CST, BANDRA)).toBeCloseTo(12.75, 1);
    // One degree of longitude on the equator: 111.2 km.
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.2, 1);
  });
});

describe('dayKm', () => {
  it('sums consecutive located points in time order', () => {
    const points = [
      { at: at('2026-12-10T09:00:00Z'), ...BANDRA, sessionId: 's1' },
      { at: at('2026-12-10T04:00:00Z'), ...CST, sessionId: 's1' },
      { at: at('2026-12-10T06:00:00Z'), ...GATEWAY, sessionId: 's1' },
    ];
    // CST -> GATEWAY -> BANDRA, whatever order they arrive in.
    const expected = haversineKm(CST, GATEWAY) + haversineKm(GATEWAY, BANDRA);
    expect(dayKm(points)).toBeCloseTo(expected, 10);
  });

  it('skips points without a position', () => {
    const points = [
      { at: at('2026-12-10T04:00:00Z'), ...CST, sessionId: 's1' },
      { at: at('2026-12-10T05:00:00Z'), lat: null, lng: null, sessionId: 's1' },
      { at: at('2026-12-10T06:00:00Z'), ...GATEWAY, sessionId: 's1' },
    ];
    expect(dayKm(points)).toBeCloseTo(haversineKm(CST, GATEWAY), 10);
  });

  it('is 0 with fewer than two located points', () => {
    expect(dayKm([])).toBe(0);
    expect(dayKm([{ at: at('2026-12-10T04:00:00Z'), ...CST, sessionId: 's1' }])).toBe(0);
  });
});

describe('kmPerDay', () => {
  it('groups by the Asia/Kolkata day and rounds each day to 0.1 km', () => {
    const points = [
      // 2026-12-10 23:00 IST and 2026-12-11 00:30 IST: two different days.
      { at: at('2026-12-10T17:30:00Z'), ...CST, sessionId: 's1' },
      { at: at('2026-12-10T19:00:00Z'), ...GATEWAY, sessionId: 's2' },
      { at: at('2026-12-10T20:00:00Z'), ...BANDRA, sessionId: 's2' },
      { at: at('2026-12-10T04:00:00Z'), ...GATEWAY, sessionId: 's1' },
    ];
    const days = kmPerDay(points);
    expect(days.map((d) => d.date)).toEqual(['2026-12-10', '2026-12-11']);
    expect(days[0]?.km).toBe(roundKm(haversineKm(GATEWAY, CST)));
    expect(days[1]?.km).toBe(roundKm(haversineKm(GATEWAY, BANDRA)));
    expect(days[1]?.points).toHaveLength(2);
  });

  it('rounds half up to one decimal', () => {
    expect(roundKm(1.25)).toBe(1.3);
    expect(roundKm(1.24)).toBe(1.2);
    expect(roundKm(0)).toBe(0);
  });
});

describe('km rules (decided 2026-12-10)', () => {
  it(`does not use a point less accurate than ${KM_MAX_ACCURACY_M} m`, () => {
    const points = [
      { at: at('2026-12-10T04:00:00Z'), ...CST, accuracyM: 20, sessionId: 's1' },
      // A poor indoor reading near Bandra: not used, so no trip to it and back.
      { at: at('2026-12-10T05:00:00Z'), ...BANDRA, accuracyM: 751, sessionId: 's1' },
      { at: at('2026-12-10T06:00:00Z'), ...GATEWAY, accuracyM: KM_MAX_ACCURACY_M, sessionId: 's1' },
    ];
    const [day] = kmPerDay(points);
    expect(day?.km).toBe(roundKm(haversineKm(CST, GATEWAY)));
    expect(day?.points.map((p) => p.kmNote)).toEqual([null, 'LOW_ACCURACY', null]);
  });

  it('does not count a trip faster than 150 km/h, and goes on from where it ended', () => {
    const points = [
      { at: at('2026-12-10T04:00:00Z'), ...CST, sessionId: 's1' },
      // About 12.7 km in 2 minutes (380 km/h): a jump.
      { at: at('2026-12-10T04:02:00Z'), ...BANDRA, sessionId: 's1' },
      // Back to the Gateway an hour later: about 14.7 km/h, counted.
      { at: at('2026-12-10T05:02:00Z'), ...GATEWAY, sessionId: 's1' },
    ];
    const [day] = kmPerDay(points);
    expect(day?.km).toBe(roundKm(haversineKm(BANDRA, GATEWAY)));
    expect(day?.points.map((p) => p.kmNote)).toEqual([null, 'TOO_FAST', null]);
  });

  it('tells a fast trip from a slow one at exactly 150 km/h', () => {
    expect(tooFast(150, 3_600_000)).toBe(false);
    expect(tooFast(150.1, 3_600_000)).toBe(true);
    expect(tooFast(0, 0)).toBe(false);
    expect(tooFast(0.01, 0)).toBe(true);
  });

  it('has no daily cap', () => {
    // Up and down between CST and Bandra every 2 hours: about 12.75 km each, all counted.
    const points = Array.from({ length: 6 }, (_, i) => ({
      at: new Date(at('2026-12-10T00:00:00Z').getTime() + i * 2 * 3_600_000),
      ...(i % 2 === 0 ? CST : BANDRA),
      sessionId: 's1',
    }));
    expect(dayKm(points)).toBeCloseTo(5 * haversineKm(CST, BANDRA), 10);
  });

  it('counts a trip across midnight on the new day when it is one work session', () => {
    const points = [
      // 23:30 IST at CST, then 00:30 IST at Bandra in the same session.
      { at: at('2026-12-10T18:00:00Z'), ...CST, sessionId: 's1' },
      { at: at('2026-12-10T19:00:00Z'), ...BANDRA, sessionId: 's1' },
    ];
    const days = kmPerDay(points);
    expect(days.map((d) => [d.date, d.km])).toEqual([
      ['2026-12-10', 0],
      ['2026-12-11', roundKm(haversineKm(CST, BANDRA))],
    ]);
  });

  it('starts a new day fresh when the points are not of one session', () => {
    const points = [
      { at: at('2026-12-10T12:00:00Z'), ...CST, sessionId: 's1' },
      // The next morning, a new Start day.
      { at: at('2026-12-11T04:00:00Z'), ...BANDRA, sessionId: 's2' },
      { at: at('2026-12-11T05:00:00Z'), ...GATEWAY, sessionId: 's2' },
    ];
    const days = kmPerDay(points);
    expect(days.map((d) => [d.date, d.km])).toEqual([
      ['2026-12-10', 0],
      ['2026-12-11', roundKm(haversineKm(BANDRA, GATEWAY))],
    ]);
  });
});

describe('route tracking (decided 2026-12-11)', () => {
  it('does not count travel during a break: a trip needs both points in one session', () => {
    const points = [
      { at: at('2026-12-10T04:00:00Z'), ...CST, sessionId: 'before-break' },
      { at: at('2026-12-10T05:00:00Z'), ...GATEWAY, sessionId: 'before-break' },
      // Lunch: the worker went to Bandra on the break, then resumed there.
      { at: at('2026-12-10T07:00:00Z'), ...BANDRA, sessionId: 'after-break' },
      { at: at('2026-12-10T08:00:00Z'), ...CST, sessionId: 'after-break' },
    ];
    expect(dayKm(points)).toBeCloseTo(haversineKm(CST, GATEWAY) + haversineKm(BANDRA, CST), 10);
  });

  it('gives a check-in on a break (no session) no km', () => {
    const points = [
      { at: at('2026-12-10T04:00:00Z'), ...CST, sessionId: 's1' },
      { at: at('2026-12-10T06:00:00Z'), ...BANDRA, sessionId: null },
    ];
    expect(dayKm(points)).toBe(0);
  });

  it(`uses a tracked point up to ${KM_TRACK_MAX_ACCURACY_M} m, a manual one up to ${KM_MAX_ACCURACY_M} m`, () => {
    const points = [
      {
        at: at('2026-12-10T04:00:00Z'),
        ...CST,
        sessionId: 's1',
        kind: 'START' as const,
        accuracyM: 600,
      },
      {
        at: at('2026-12-10T05:00:00Z'),
        ...BANDRA,
        sessionId: 's1',
        kind: 'TRACK' as const,
        accuracyM: 101,
      },
      {
        at: at('2026-12-10T06:00:00Z'),
        ...GATEWAY,
        sessionId: 's1',
        kind: 'TRACK' as const,
        accuracyM: 100,
      },
    ];
    const [day] = kmPerDay(points);
    expect(day?.points.map((p) => p.kmNote)).toEqual([null, 'LOW_ACCURACY', null]);
    expect(day?.km).toBe(roundKm(haversineKm(CST, GATEWAY)));
  });
});
