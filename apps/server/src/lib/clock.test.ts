import { describe, expect, it } from 'vitest';
import { monthsBefore } from './clock';

describe('monthsBefore', () => {
  it('keeps the day and time of the month', () => {
    expect(monthsBefore(new Date('2027-05-15T10:20:30.000Z'), 13).toISOString()).toBe(
      '2026-04-15T10:20:30.000Z',
    );
  });

  it('clamps the day to the shorter month instead of running into the next one', () => {
    expect(monthsBefore(new Date('2027-03-30T05:00:00.000Z'), 1).toISOString()).toBe(
      '2027-02-28T05:00:00.000Z',
    );
    expect(monthsBefore(new Date('2028-03-31T05:00:00.000Z'), 1).toISOString()).toBe(
      '2028-02-29T05:00:00.000Z',
    );
    expect(monthsBefore(new Date('2027-03-31T05:00:00.000Z'), 13).toISOString()).toBe(
      '2026-02-28T05:00:00.000Z',
    );
  });

  it('crosses years', () => {
    expect(monthsBefore(new Date('2027-01-10T00:00:00.000Z'), 1).toISOString()).toBe(
      '2026-12-10T00:00:00.000Z',
    );
  });
});
