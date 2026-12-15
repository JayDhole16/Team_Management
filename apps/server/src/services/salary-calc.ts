// Phase 17: the salary formula and the slip schedule, as pure functions (unit-tested).
// Hours are NOT calculated here: the caller passes the per-day counted time from services/hours.ts.
import {
  SALARY_DRAFT_DAY,
  SALARY_HOURS_PER_DAY,
  SALARY_PUBLISH_DAY,
  type PayLineKind,
  type SalaryDetails,
  type StatementDetails,
  type StatementTask,
} from '@lk/shared';
import { istDateString } from '../lib/clock';
import { roundKm } from './field-distance';
import { istMonthRange } from './hours';
import { daysBetween, isSunday } from './workday-rules';

/** First and last day of an IST month 'YYYY-MM' as YYYY-MM-DD. */
export function monthBounds(month: string): { first: string; last: string } {
  const range = istMonthRange(month);
  return {
    first: istDateString(range.start),
    last: istDateString(new Date(range.end.getTime() - 1)),
  };
}

/** 'YYYY-MM' -> the month before / after. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** The employed days of the month (both ends included), or null when not employed in it. */
export function employedRange(
  month: string,
  joiningDate: string,
  removedOn: string | null,
): { from: string; to: string } | null {
  const { first, last } = monthBounds(month);
  const from = joiningDate > first ? joiningDate : first;
  const to = removedOn !== null && removedOn < last ? removedOn : last;
  return from <= to ? { from, to } : null;
}

export interface SalaryInput {
  month: string;
  monthlySalary: number;
  /** Company holidays (any days; only those in the month count). */
  holidays: readonly string[];
  joiningDate: string;
  /** The IST day the employee was removed (while they are removed), else null. */
  removedOn: string | null;
  /** The employee's paid-leave days (any days; only those in the employed range count). */
  leaveDays: readonly string[];
  /** Counted time per IST day from services/hours.ts. */
  dailyWorkedSec: readonly { date: string; workedSec: number }[];
  /** Field workers: km per IST day (the Field visits numbers). Null for everyone else. */
  kmByDay: readonly { date: string; km: number }[] | null;
  /** Field workers: the company rate per km in paise. */
  kmRatePaise: number | null;
  /** Expected work per working day in minutes: 480 full time, a part-timer's own hours. */
  dayMinutes?: number;
}

/**
 * Working days = Mon-Sat of the month minus holidays; employed days = working days between joining
 * and removal; day rate = salary / working days;
 * pay = day rate x leave days + day rate x (employed - leave) x min(1, hours / ((employed - leave) x
 * the hours a day: 8, or a part-timer's own since 2026-12-15));
 * field workers add km x rate. Hours worked are all counted hours in the employed range, Sundays
 * and holidays included (decided 2026-12-11), so they can make up a short weekday but never pay
 * above the salary. Leave pay and work pay are rounded as one sum (a full month pays exactly the
 * salary); travel is rounded on its own. Null when the employee was not employed in the month.
 */
export function calculateSalary(input: SalaryInput): SalaryDetails | null {
  const range = employedRange(input.month, input.joiningDate, input.removedOn);
  if (!range) return null;
  const { first, last } = monthBounds(input.month);
  const holidays = new Set(input.holidays.filter((d) => d >= first && d <= last));
  const monthDays = daysBetween(first, last);
  const isWorkingDay = (d: string) => !isSunday(d) && !holidays.has(d);
  const workingDays = monthDays.filter(isWorkingDay).length;
  const holidayCount = monthDays.filter((d) => !isSunday(d) && holidays.has(d)).length;
  const employed = daysBetween(range.from, range.to).filter(isWorkingDay);
  const employedSet = new Set(employed);
  const leaveDays = new Set(input.leaveDays.filter((d) => employedSet.has(d))).size;
  const inRange = (d: string) => d >= range.from && d <= range.to;
  const workedSec = Math.floor(
    input.dailyWorkedSec.filter((d) => inRange(d.date)).reduce((s, d) => s + d.workedSec, 0),
  );
  const daysToWork = employed.length - leaveDays;
  const dayMinutes = input.dayMinutes ?? SALARY_HOURS_PER_DAY * 60;
  const expectedSec = daysToWork * dayMinutes * 60;
  const dayRate = workingDays > 0 ? input.monthlySalary / workingDays : 0;
  const share = expectedSec > 0 ? Math.min(1, workedSec / expectedSec) : 0;
  const leaveExact = dayRate * leaveDays;
  const workExact = dayRate * daysToWork * share;
  const basic = Math.round(leaveExact + workExact);
  const leavePay = Math.min(basic, Math.round(leaveExact));
  const workPay = basic - leavePay;

  let km: number | null = null;
  let travelPay = 0;
  if (input.kmByDay !== null) {
    km = roundKm(input.kmByDay.filter((d) => inRange(d.date)).reduce((s, d) => s + d.km, 0));
    travelPay = Math.round((km * (input.kmRatePaise ?? 0)) / 100);
  }
  return {
    kind: 'SALARY',
    monthlySalary: input.monthlySalary,
    workingDays,
    holidays: holidayCount,
    employedFrom: range.from,
    employedTo: range.to,
    employedDays: employed.length,
    leaveDays,
    workedSec,
    expectedSec,
    dayMinutes,
    dayRate,
    leavePay,
    workPay,
    km,
    kmRatePaise: input.kmByDay !== null ? (input.kmRatePaise ?? 0) : null,
    travelPay,
  };
}

/** A freelancer's statement: the tasks completed in the month x their price ("No price set" = 0). */
export function calculateStatement(tasks: readonly StatementTask[]): StatementDetails {
  return {
    kind: 'STATEMENT',
    tasks: [...tasks],
    tasksPay: tasks.reduce((s, t) => s + (t.price ?? 0), 0),
  };
}

/** What the details pay before the owner's lines. */
export function detailsPay(details: SalaryDetails | StatementDetails): number {
  return details.kind === 'SALARY'
    ? details.leavePay + details.workPay + details.travelPay
    : details.tasksPay;
}

/** Total = pay + bonuses - deductions, never below 0. */
export function slipTotal(
  details: SalaryDetails | StatementDetails,
  lines: readonly { kind: PayLineKind; amount: number }[],
): { total: number; unclamped: number } {
  const unclamped = lines.reduce(
    (s, l) => (l.kind === 'BONUS' ? s + l.amount : s - l.amount),
    detailsPay(details),
  );
  return { total: Math.max(0, unclamped), unclamped };
}

/**
 * The automatic steps due now for the month before the current IST month: drafts from 00:00 IST
 * on the 1st (the 10th until 2026-12-15), publishing from 00:00 IST on the 12th, each only if it has not happened yet. A
 * server that was off catches up at its next check.
 */
export function salaryStepsDue(
  now: Date,
  done: { draftedAt: Date | null; publishedAt: Date | null } | null,
): { month: string; draft: boolean; publish: boolean } {
  const today = istDateString(now);
  const dayOfMonth = Number(today.slice(8, 10));
  const month = shiftMonth(today.slice(0, 7), -1);
  return {
    month,
    draft: dayOfMonth >= SALARY_DRAFT_DAY && !done?.draftedAt,
    publish: dayOfMonth >= SALARY_PUBLISH_DAY && !done?.publishedAt,
  };
}

/** 'YYYY-MM' -> the dates its drafts are made and published on (the next month's 1st and 12th). */
export function scheduleFor(month: string): { draftOn: string; publishOn: string } {
  const next = shiftMonth(month, 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    draftOn: `${next}-${pad(SALARY_DRAFT_DAY)}`,
    publishOn: `${next}-${pad(SALARY_PUBLISH_DAY)}`,
  };
}
