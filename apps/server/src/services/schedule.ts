// Full time / part time (client change of 2026-12-15): the columns on users and access_codes
// <-> the shared WorkSchedule, and each employee's day plan. Pure, so it has unit tests.
import { dayPlanFor, FULL_TIME, type DayPlan, type WorkSchedule } from '@lk/shared';
import type { EmploymentType } from '../generated/prisma/client';

export interface ScheduleColumns {
  employmentType: EmploymentType | null;
  partTimeDayMinutes: number | null;
  lunchBreaks: number | null;
  teaBreaks: number | null;
}

/**
 * The schedule stored in a row. A part-time row with a missing value (the database check
 * forbids it) reads as full time, so nobody gets a day without rules by accident.
 */
export function scheduleOf(row: ScheduleColumns): WorkSchedule {
  if (
    row.employmentType === 'PART_TIME' &&
    row.partTimeDayMinutes !== null &&
    row.lunchBreaks !== null &&
    row.teaBreaks !== null
  ) {
    return {
      employmentType: 'PART_TIME',
      dayMinutes: row.partTimeDayMinutes,
      lunchBreaks: row.lunchBreaks,
      teaBreaks: row.teaBreaks,
    };
  }
  return FULL_TIME;
}

/** The columns to write for a schedule (full time clears the part-time values). */
export function scheduleColumns(
  schedule: WorkSchedule,
): ScheduleColumns & { employmentType: EmploymentType } {
  if (schedule.employmentType === 'PART_TIME') {
    return {
      employmentType: 'PART_TIME',
      partTimeDayMinutes: schedule.dayMinutes,
      lunchBreaks: schedule.lunchBreaks,
      teaBreaks: schedule.teaBreaks,
    };
  }
  return {
    employmentType: 'FULL_TIME',
    partTimeDayMinutes: null,
    lunchBreaks: null,
    teaBreaks: null,
  };
}

/** The employee's working day: breaks, daily target and time-at-work limit. */
export function planOf(row: ScheduleColumns): DayPlan {
  return dayPlanFor(scheduleOf(row));
}

/** Two schedules are the same (no change to store or audit). */
export function sameSchedule(a: WorkSchedule, b: WorkSchedule): boolean {
  return JSON.stringify(scheduleColumns(a)) === JSON.stringify(scheduleColumns(b));
}
