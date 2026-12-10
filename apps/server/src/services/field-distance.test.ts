import { describe, expect, it } from 'vitest';
import { dayKm, haversineKm, kmPerDay, roundKm } from './field-distance';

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
      { at: at('2026-12-10T09:00:00Z'), ...BANDRA },
      { at: at('2026-12-10T04:00:00Z'), ...CST },
      { at: at('2026-12-10T06:00:00Z'), ...GATEWAY },
    ];
    // CST -> GATEWAY -> BANDRA, whatever order they arrive in.
    const expected = haversineKm(CST, GATEWAY) + haversineKm(GATEWAY, BANDRA);
    expect(dayKm(points)).toBeCloseTo(expected, 10);
  });

  it('skips points without a position', () => {
    const points = [
      { at: at('2026-12-10T04:00:00Z'), ...CST },
      { at: at('2026-12-10T05:00:00Z'), lat: null, lng: null },
      { at: at('2026-12-10T06:00:00Z'), ...GATEWAY },
    ];
    expect(dayKm(points)).toBeCloseTo(haversineKm(CST, GATEWAY), 10);
  });

  it('is 0 with fewer than two located points', () => {
    expect(dayKm([])).toBe(0);
    expect(dayKm([{ at: at('2026-12-10T04:00:00Z'), ...CST }])).toBe(0);
  });
});

describe('kmPerDay', () => {
  it('groups by the Asia/Kolkata day and rounds each day to 0.1 km', () => {
    const points = [
      // 2026-12-10 23:00 IST and 2026-12-11 00:30 IST: two different days.
      { at: at('2026-12-10T17:30:00Z'), ...CST },
      { at: at('2026-12-10T19:00:00Z'), ...GATEWAY },
      { at: at('2026-12-10T20:00:00Z'), ...BANDRA },
      { at: at('2026-12-10T04:00:00Z'), ...GATEWAY },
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
