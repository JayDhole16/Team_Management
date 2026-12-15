// Phase 16: the working-day rules (breaks, 8 h and 9 h), pure so every rule has a unit test.
// Decided with the user 2026-12-09/10 (docs/PROGRESS.md, Decisions):
// - Office and Field workers: Lunch (30 min, once) and Tea (15 min, up to twice), each offered
//   only while it fits in the hour that is left; breaks count with their real length.
// - No choice fits: the breaks are over (End day, or an extra break the owner approves).
// - No day rules on Sundays, company holidays, the employee's paid leave, or for freelancers.
// - The rule times are divided by WORKDAY_TEST_SCALE (1 in production) so testers need not wait.
// - 2026-12-15: a part-time employee's own day plan (shared dayPlanFor): their number of Lunch
//   and Tea breaks and their daily hours; full time keeps the plan above.
import {
  BREAK_CHOICE_MIN,
  BREAK_OVERRUN_GRACE_MIN,
  dayPlanFor,
  FULL_TIME,
  type BreakChoice,
  type BreakKind,
  type DayPlan,
  type DayStatus,
  type WorkdayOffReason,
  type WorkType,
} from '@lk/shared';
import type { Range } from './hours';

const MINUTE_MS = 60_000;

/** Rule minutes as milliseconds, divided by the test scale. */
export function ruleMs(minutes: number, scale: number): number {
  return Math.round((minutes * MINUTE_MS) / Math.max(1, scale));
}

/** Whether 'YYYY-MM-DD' (an Asia/Kolkata calendar date) is a Sunday. */
export function isSunday(day: string): boolean {
  return new Date(`${day}T00:00:00.000Z`).getUTCDay() === 0;
}

export interface RulesInput {
  workType: WorkType;
  day: string;
  /** The company holiday on that day, if any. */
  holidayName: string | null;
  onPaidLeave: boolean;
}

/** Why the day rules are off for this employee and day, or null when they apply. */
export function dayRulesOff(input: RulesInput): WorkdayOffReason | null {
  if (input.workType === 'FREELANCER') return 'FREELANCER';
  if (input.holidayName !== null) return 'HOLIDAY';
  if (input.onPaidLeave) return 'PAID_LEAVE';
  if (isSunday(input.day)) return 'SUNDAY';
  return null;
}

export interface BreakSpan {
  kind: BreakKind;
  startedAt: Date;
  /** Null while the break is running. */
  endedAt: Date | null;
  /** Null for a plain break (no reminder). */
  plannedMin: number | null;
}

/** Break time used inside `day` (a running break counts up to `now`). */
export function breakUsedMs(breaks: readonly BreakSpan[], day: Range, now: Date): number {
  let total = 0;
  for (const b of breaks) {
    const start = Math.max(b.startedAt.getTime(), day.start.getTime());
    const end = Math.min((b.endedAt ?? now).getTime(), day.end.getTime());
    if (end > start) total += end - start;
  }
  return total;
}

export interface BreakSummary {
  usedMs: number;
  leftMs: number;
  lunchTaken: boolean;
  teasTaken: number;
  /** What the picker may offer (ignores whether a break is running). */
  choices: BreakChoice[];
  /** No choice fits: the breaks of the day are over. */
  breaksOver: boolean;
}

const FULL_TIME_PLAN = dayPlanFor(FULL_TIME);

/**
 * Today's break choices from today's breaks (a running one counts up to `now`): each kind while
 * the employee's plan has one left and it fits in the break time left.
 */
export function breakSummary(
  breaks: readonly BreakSpan[],
  day: Range,
  now: Date,
  scale: number,
  plan: DayPlan = FULL_TIME_PLAN,
): BreakSummary {
  const usedMs = breakUsedMs(breaks, day, now);
  const leftMs = Math.max(0, ruleMs(plan.allowanceMinutes, scale) - usedMs);
  const lunchesTaken = breaks.filter((b) => b.kind === 'LUNCH').length;
  const lunchTaken = lunchesTaken > 0;
  const teasTaken = breaks.filter((b) => b.kind === 'TEA').length;
  const fits = (choice: BreakChoice) => ruleMs(BREAK_CHOICE_MIN[choice], scale) <= leftMs;
  const choices: BreakChoice[] = [];
  if (lunchesTaken < plan.lunchBreaks && fits('LUNCH')) choices.push('LUNCH');
  if (teasTaken < plan.teaBreaks && fits('TEA')) choices.push('TEA');
  return { usedMs, leftMs, lunchTaken, teasTaken, choices, breaksOver: choices.length === 0 };
}

/** When a break should end (null for a plain break). */
export function plannedEnd(b: Pick<BreakSpan, 'startedAt' | 'plannedMin'>, scale: number) {
  return b.plannedMin === null
    ? null
    : new Date(b.startedAt.getTime() + ruleMs(b.plannedMin, scale));
}

export interface OpenBreakMarks extends Pick<BreakSpan, 'startedAt' | 'plannedMin'> {
  remindedAt: Date | null;
  overrunAlertedAt: Date | null;
}

/**
 * For a running break: remind the employee at its planned end, alert the owner and sub-admins
 * BREAK_OVERRUN_GRACE_MIN later. Each once (the marks).
 */
export function dueBreakChecks(
  b: OpenBreakMarks,
  now: Date,
  scale: number,
): { remind: boolean; overrun: boolean } {
  const end = plannedEnd(b, scale);
  if (!end) return { remind: false, overrun: false };
  const t = now.getTime();
  return {
    remind: b.remindedAt === null && t >= end.getTime(),
    overrun:
      b.overrunAlertedAt === null && t >= end.getTime() + ruleMs(BREAK_OVERRUN_GRACE_MIN, scale),
  };
}

/**
 * The day's first Start: the earliest session that started inside the IST day. A session running
 * on from yesterday does not start today (code review 2026-12-10): its 9 hours were checked on
 * its own day, so working 20:00 to 00:30 never raises "past 9 hours" the next morning.
 */
export function dayStart(
  sessions: readonly { startedAt: Date; endedAt: Date | null }[],
  day: Range,
): Date | null {
  let first: number | null = null;
  for (const s of sessions) {
    const start = s.startedAt.getTime();
    if (start < day.start.getTime() || start >= day.end.getTime()) continue;
    if (first === null || start < first) first = start;
  }
  return first === null ? null : new Date(first);
}

export interface Span {
  startedAt: Date;
  /** Null while it runs: it counts up to the end of the window. */
  endedAt: Date | null;
}

/**
 * Time at work (decided 2026-12-11): the union of the sessions and breaks inside [from, to]. From
 * the day's first Start day (`dayStart`) to now, that is the 9-hour clock: working and breaks
 * count, the time after End day (no session, no break) does not, so End day pauses the clock and
 * Start work again carries on from where it stopped.
 */
export function atWorkMs(spans: readonly Span[], from: Date, to: Date): number {
  const parts = spans
    .map((s) => ({
      start: Math.max(s.startedAt.getTime(), from.getTime()),
      end: Math.min((s.endedAt ?? to).getTime(), to.getTime()),
    }))
    .filter((p) => p.end > p.start)
    .sort((a, b) => a.start - b.start);
  let total = 0;
  let curStart = -Infinity;
  let curEnd = -Infinity;
  for (const p of parts) {
    if (p.start > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = p.start;
      curEnd = p.end;
    } else if (p.end > curEnd) {
      curEnd = p.end;
    }
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return total;
}

export interface DayCheckInput {
  status: DayStatus;
  /** Counted work time today (services/hours.ts). */
  countedMs: number;
  /** Time at work today, from the first Start day (see `atWorkMs`). */
  atWorkMs: number;
  eightHoursAt: Date | null;
  overNineAt: Date | null;
  scale: number;
  /** The employee's day (default full time: 8 hours, 9 at work). */
  plan?: DayPlan;
}

/**
 * "Your N hours are done" once a day (8 for full time); DAY_OVER_9H once a day after the plan's
 * time at work (9 hours, or a part-timer's hours + 1) while the day is not ended.
 */
export function dueDayChecks(input: DayCheckInput): { eightHours: boolean; overNine: boolean } {
  const plan = input.plan ?? FULL_TIME_PLAN;
  const eightHours =
    input.eightHoursAt === null && input.countedMs >= ruleMs(plan.targetMinutes, input.scale);
  const overNine =
    input.overNineAt === null &&
    input.status !== 'ENDED' &&
    input.status !== 'NOT_STARTED' &&
    input.atWorkMs >= ruleMs(plan.maxMinutes, input.scale);
  return { eightHours, overNine };
}

/** Under the day's target (8 counted hours, or a part-timer's own): a short day. */
export function isShortDay(
  countedMs: number,
  scale: number,
  plan: DayPlan = FULL_TIME_PLAN,
): boolean {
  return countedMs < ruleMs(plan.targetMinutes, scale);
}

/** 'YYYY-MM-DD' one day earlier. */
export function previousDay(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Every 'YYYY-MM-DD' from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  const d = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  while (d.getTime() <= end) {
    days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

/** The DAY_SHORT check for yesterday runs once it is this far into the IST day (00:05). */
export const SHORT_DAY_SWEEP_AFTER_MIN = 5;
