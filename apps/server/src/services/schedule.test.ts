import { FULL_TIME } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { planOf, sameSchedule, scheduleColumns, scheduleOf } from './schedule';

const PART = {
  employmentType: 'PART_TIME',
  dayMinutes: 270,
  lunchBreaks: 1,
  teaBreaks: 2,
} as const;
const EMPTY = {
  employmentType: null,
  partTimeDayMinutes: null,
  lunchBreaks: null,
  teaBreaks: null,
};

describe('schedule columns', () => {
  it('round-trips full time and part time', () => {
    expect(scheduleOf(scheduleColumns(FULL_TIME))).toEqual(FULL_TIME);
    expect(scheduleOf(scheduleColumns(PART))).toEqual(PART);
    expect(scheduleColumns(FULL_TIME)).toEqual({ ...EMPTY, employmentType: 'FULL_TIME' });
  });

  it('a code without a schedule (made before 2026-12-15) is full time', () => {
    expect(scheduleOf(EMPTY)).toEqual(FULL_TIME);
  });

  it('an incomplete part-time row reads as full time, never a day without rules', () => {
    expect(scheduleOf({ ...scheduleColumns(PART), teaBreaks: null })).toEqual(FULL_TIME);
    expect(planOf({ ...scheduleColumns(PART), partTimeDayMinutes: null }).targetMinutes).toBe(480);
  });

  it('plans and comparisons', () => {
    expect(planOf(scheduleColumns(PART))).toMatchObject({ targetMinutes: 270, maxMinutes: 330 });
    expect(sameSchedule(PART, { ...PART })).toBe(true);
    expect(sameSchedule(PART, { ...PART, teaBreaks: 1 })).toBe(false);
    expect(sameSchedule(PART, FULL_TIME)).toBe(false);
  });
});
