import { z } from 'zod';
import { DateOnlySchema, IdSchema, safeText } from './common';

/**
 * Phase 16: breaks, holidays, paid leave and working-hours alerts (client change request of
 * 2026-12-09; the user's answers of 2026-12-10 are in docs/PROGRESS.md under Decisions).
 *
 * - Office and Field workers have 1 hour of breaks a day: Lunch (30 min, once) and Tea (15 min,
 *   up to twice), each offered only while it fits in the time left (their real length counts).
 * - When no choice fits, the breaks are over: the employee may End day or ask the owner for an
 *   extra break (minutes they type); only an approved request can be taken, once.
 * - No day rules on Sundays, company holidays, the employee's paid leave, or for freelancers.
 *
 * Follow-up of 2026-12-11 (the user's answers): quitting the agent, signing out, or the agent
 * going silent stops work and starts a break ("Away"): a Tea while one is left, else a 15-min
 * Away break. With the breaks over it is a break without the owner's approval (the owner is told).
 */

export const LUNCH_BREAK_MIN = 30;
export const TEA_BREAK_MIN = 15;
export const TEA_BREAKS_PER_DAY = 2;
/** The day's break time (minutes). */
export const DAY_BREAK_ALLOWANCE_MIN = 60;
/** The owner and sub-admins are alerted this long after a break should have ended. */
export const BREAK_OVERRUN_GRACE_MIN = 5;
/** "Your 8 hours are done"; under this at End day is a short day. */
export const DAY_TARGET_HOURS = 8;
/**
 * Alert when the employee has been at work this long today (working and on breaks, from the
 * day's first Start day; the time after End day does not count) without End day.
 */
export const DAY_MAX_HOURS = 9;
export const EXTRA_BREAK_MIN_MINUTES = 5;
export const EXTRA_BREAK_MAX_MINUTES = 60;
/** At most this many extra-break requests a day (stops a loop flooding the owner). */
export const BREAK_REQUESTS_PER_DAY = 10;

// --- Full time and part time (client change of 2026-12-15) ---
//
// The owner sets each Office or Field worker as full time (the fixed day above) or part time:
// their own hours a day, not counting breaks, and their own number of Lunch (30 min) and Tea
// (15 min) breaks. The day's break time is what those breaks add up to. The working-hours
// notices and alerts move to their hours: "Your N hours are done", "Day ended short" under N,
// "Day past N+1 hours". Freelancers have no day rules either way.

export const EmploymentTypeSchema = z.enum(['FULL_TIME', 'PART_TIME']);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

export const PART_TIME_MIN_MINUTES = 60;
/** Under the full-time 8 hours. */
export const PART_TIME_MAX_MINUTES = 465;
export const PART_TIME_STEP_MINUTES = 15;
export const PART_TIME_LUNCH_MAX = 2;
export const PART_TIME_TEA_MAX = 4;

export const WorkScheduleSchema = z.discriminatedUnion('employmentType', [
  z.object({ employmentType: z.literal('FULL_TIME') }).strict(),
  z
    .object({
      employmentType: z.literal('PART_TIME'),
      /** Hours a day, not counting breaks, in minutes. */
      dayMinutes: z
        .number()
        .int()
        .min(PART_TIME_MIN_MINUTES, 'At least 1 hour a day')
        .max(PART_TIME_MAX_MINUTES, 'Under 8 hours a day (8 hours is full time)')
        .multipleOf(PART_TIME_STEP_MINUTES, 'In steps of 15 minutes'),
      lunchBreaks: z.number().int().min(0).max(PART_TIME_LUNCH_MAX),
      teaBreaks: z.number().int().min(0).max(PART_TIME_TEA_MAX),
    })
    .strict(),
]);
export type WorkSchedule = z.infer<typeof WorkScheduleSchema>;

export const FULL_TIME: WorkSchedule = { employmentType: 'FULL_TIME' };

/** What one employee's working day allows and expects. */
export interface DayPlan {
  /** "Your N hours are done"; under this at End day is a short day (counted work). */
  targetMinutes: number;
  /** "Day past N hours": time at work, breaks included, from the first Start day. */
  maxMinutes: number;
  lunchBreaks: number;
  teaBreaks: number;
  /** The day's break time: what the breaks add up to. */
  allowanceMinutes: number;
}

export function dayPlanFor(schedule: WorkSchedule): DayPlan {
  if (schedule.employmentType === 'PART_TIME') {
    const allowance = schedule.lunchBreaks * LUNCH_BREAK_MIN + schedule.teaBreaks * TEA_BREAK_MIN;
    return {
      targetMinutes: schedule.dayMinutes,
      // An hour more than their hours, or their break time if that is longer
      // (security review 2026-12-15: 2 Lunch + 4 Tea is 2 hours).
      maxMinutes: schedule.dayMinutes + Math.max(60, allowance),
      lunchBreaks: schedule.lunchBreaks,
      teaBreaks: schedule.teaBreaks,
      allowanceMinutes: allowance,
    };
  }
  return {
    targetMinutes: DAY_TARGET_HOURS * 60,
    maxMinutes: DAY_MAX_HOURS * 60,
    lunchBreaks: 1,
    teaBreaks: TEA_BREAKS_PER_DAY,
    allowanceMinutes: DAY_BREAK_ALLOWANCE_MIN,
  };
}

/** "8 hours", "1 hour", "4h 30m". */
export function hoursWords(minutes: number): string {
  if (minutes % 60 !== 0) return formatMinutes(minutes);
  const h = minutes / 60;
  return h === 1 ? '1 hour' : `${h} hours`;
}

/** "Full time", or "Part time, 4h 30m a day · 1 Lunch break and 2 Tea breaks". */
export function scheduleLabel(schedule: WorkSchedule): string {
  if (schedule.employmentType === 'FULL_TIME') return 'Full time';
  const count = (n: number, name: string) =>
    n > 0 ? `${n} ${name} break${n > 1 ? 's' : ''}` : null;
  const breaks = [count(schedule.lunchBreaks, 'Lunch'), count(schedule.teaBreaks, 'Tea')].filter(
    (b) => b !== null,
  );
  const breakText = breaks.length > 0 ? breaks.join(' and ') : 'no breaks';
  return `Part time, ${formatMinutes(schedule.dayMinutes)} a day · ${breakText}`;
}

/** The planned length of an Away break (quit, sign-out, the agent went silent). */
export const AWAY_BREAK_MIN = 15;
/**
 * The quit / sign-out question in the desktop agent: with breaks left, the break starts on its own
 * after this long without an answer (the question does not say so).
 */
export const QUIT_ANSWER_MIN = 3;
/** With the breaks over: the owner is told, and the break starts, after this long. */
export const QUIT_BREAKS_OVER_ANSWER_MIN = 5;

/**
 * What a break was. UNSPECIFIED: a plain Stop without a choice (an older desktop agent). AWAY: the
 * employee left (quit, sign-out, the agent went silent) when no Tea was left to count it as.
 */
export const BreakKindSchema = z.enum(['LUNCH', 'TEA', 'EXTRA', 'UNSPECIFIED', 'AWAY']);
export type BreakKind = z.infer<typeof BreakKindSchema>;

/** Why a break started without a choice: the employee quit, signed out, or the agent went silent. */
export const AwayReasonSchema = z.enum(['QUIT', 'SIGN_OUT', 'AGENT_SILENT']);
export type AwayReason = z.infer<typeof AwayReasonSchema>;

export const AWAY_REASON_LABELS: Record<AwayReason, string> = {
  QUIT: 'agent closed',
  SIGN_OUT: 'signed out',
  AGENT_SILENT: 'agent offline',
};

/** The choices the break picker offers. */
export const BreakChoiceSchema = z.enum(['LUNCH', 'TEA']);
export type BreakChoice = z.infer<typeof BreakChoiceSchema>;

export const BREAK_CHOICE_MIN: Record<BreakChoice, number> = {
  LUNCH: LUNCH_BREAK_MIN,
  TEA: TEA_BREAK_MIN,
};

export const BREAK_KIND_LABELS: Record<BreakKind, string> = {
  LUNCH: 'Lunch break',
  TEA: 'Tea break',
  EXTRA: 'Extra break',
  UNSPECIFIED: 'Break',
  AWAY: 'Away',
};

/** "Tea break", "Tea break (agent closed)", "Away (signed out)". */
export function breakLabel(kind: BreakKind, awayReason: AwayReason | null = null): string {
  const label = BREAK_KIND_LABELS[kind];
  return awayReason ? `${label} (${AWAY_REASON_LABELS[awayReason]})` : label;
}

/**
 * POST /sessions/stop. LUNCH or TEA: one of today's choices. EXTRA: takes the break the owner
 * approved. AWAY: the employee is leaving (quit or sign-out in the desktop agent): the server
 * picks the break (see `planBreak`); `awayReason` says which (QUIT when left out). No body (an
 * older agent): a plain break while a choice still fits.
 */
export const StopSessionBodySchema = z
  .object({
    breakKind: z.enum(['LUNCH', 'TEA', 'EXTRA', 'AWAY']).optional(),
    awayReason: z.enum(['QUIT', 'SIGN_OUT']).optional(),
  })
  .strict()
  .refine((b) => b.awayReason === undefined || b.breakKind === 'AWAY', {
    message: 'awayReason goes with breakKind AWAY',
    path: ['awayReason'],
  });
export type StopSessionBody = z.infer<typeof StopSessionBodySchema>;

// --- Extra-break requests ---

export const BreakRequestStatusSchema = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
  'USED',
]);
export type BreakRequestStatus = z.infer<typeof BreakRequestStatusSchema>;

/** POST /me/break-requests: the employee says how long. */
export const BreakRequestBodySchema = z
  .object({
    minutes: z.number().int().min(EXTRA_BREAK_MIN_MINUTES).max(EXTRA_BREAK_MAX_MINUTES),
  })
  .strict();
export type BreakRequestBody = z.infer<typeof BreakRequestBodySchema>;

/** The employee's own request. */
export const BreakRequestViewSchema = z.object({
  id: IdSchema,
  minutes: z.number().int(),
  status: BreakRequestStatusSchema,
  requestedAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
});
export type BreakRequestView = z.infer<typeof BreakRequestViewSchema>;

/** What the owner sees on a BREAK_REQUEST alert. */
export const AlertBreakRequestSchema = z.object({
  id: IdSchema,
  minutes: z.number().int(),
  status: BreakRequestStatusSchema,
  decidedAt: z.iso.datetime().nullable(),
  decidedByName: z.string().nullable(),
});
export type AlertBreakRequest = z.infer<typeof AlertBreakRequestSchema>;

// --- The employee's day ---

/** Why the day rules are off today. */
export const WorkdayOffReasonSchema = z.enum(['SUNDAY', 'HOLIDAY', 'PAID_LEAVE', 'FREELANCER']);
export type WorkdayOffReason = z.infer<typeof WorkdayOffReasonSchema>;

/** Things the employee is told (web toast, desktop agent notice window). */
export const WorkdayNoticeKindSchema = z.enum([
  'BREAK_TIME_UP',
  'EIGHT_HOURS',
  'DAY_OVER_9H',
  'BREAK_APPROVED',
  'BREAK_REJECTED',
]);
export type WorkdayNoticeKind = z.infer<typeof WorkdayNoticeKindSchema>;

export const WorkdayNoticeSchema = z.object({
  /** Unique per notice, so the agent shows each one once. */
  key: z.string().max(120),
  kind: WorkdayNoticeKindSchema,
  at: z.iso.datetime(),
  /**
   * BREAK_TIME_UP: the break's length; BREAK_APPROVED / BREAK_REJECTED: the minutes asked;
   * EIGHT_HOURS: the employee's daily target; DAY_OVER_9H: their time-at-work limit.
   */
  minutes: z.number().int().nullable(),
});
export type WorkdayNotice = z.infer<typeof WorkdayNoticeSchema>;

export const CurrentBreakSchema = z.object({
  kind: BreakKindSchema,
  startedAt: z.iso.datetime(),
  /**
   * When the break should end. A plain Stop (UNSPECIFIED) is planned as the longest choice that
   * fitted; null only for breaks stored without a length.
   */
  plannedEndAt: z.iso.datetime().nullable(),
  /** Set when the break started because the employee left (quit, sign-out, agent silent). */
  awayReason: AwayReasonSchema.nullable(),
});
export type CurrentBreak = z.infer<typeof CurrentBreakSchema>;

/** GET /me/workday, and `workday` in the desktop agent's config and heartbeat answers. */
export const WorkdayStateSchema = z.object({
  date: DateOnlySchema,
  /** False on a Sunday, a holiday, paid leave, or for a freelancer: Break is a plain stop. */
  rulesOn: z.boolean(),
  offReason: WorkdayOffReasonSchema.nullable(),
  holidayName: z.string().nullable(),
  breakUsedSec: z.number().int().min(0),
  breakLeftSec: z.number().int().min(0),
  /** The day's break time (2026-12-15: a part-timer's own); optional for older servers. */
  breakAllowanceSec: z.number().int().min(0).optional(),
  lunchTaken: z.boolean(),
  teasTaken: z.number().int().min(0),
  /** What the picker offers now (empty while on a break). */
  choices: z.array(BreakChoiceSchema),
  /** No choice fits: Break asks "Your breaks for today are over" (End day or ask the owner). */
  breaksOver: z.boolean(),
  currentBreak: CurrentBreakSchema.nullable(),
  /** The open extra-break request (waiting or approved), or null. */
  request: BreakRequestViewSchema.nullable(),
  /** Today's notices, oldest first. */
  notices: z.array(WorkdayNoticeSchema),
  /**
   * The desktop agent's quit / sign-out question: seconds without an answer before the break
   * starts (breaks left), and before the owner is told and the break starts (breaks over).
   * QUIT_ANSWER_MIN and QUIT_BREAKS_OVER_ANSWER_MIN, divided by the server's test scale.
   */
  quitAnswerSec: z.number().int().min(1),
  quitBreaksOverAnswerSec: z.number().int().min(1),
  serverTime: z.iso.datetime(),
});
export type WorkdayState = z.infer<typeof WorkdayStateSchema>;

// --- Alerts ---

export const WorkdayAlertKindSchema = z.enum([
  'BREAK_REQUEST',
  'BREAK_OVERRUN',
  'DAY_SHORT',
  'DAY_OVER_9H',
  'BREAK_UNAPPROVED',
]);
export type WorkdayAlertKind = z.infer<typeof WorkdayAlertKindSchema>;

/** "6h 40m", "45m". */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.floor(total));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  return rest === 0 ? `${h}h` : `${h}h ${rest}m`;
}

const FULL_TIME_TARGET_MIN = DAY_TARGET_HOURS * 60;

/**
 * One line for the owner (alert card, toast, push), after the employee's name. `hoursMinutes`:
 * the employee's own figure when the alert was raised: DAY_SHORT their day's target, DAY_OVER_9H
 * their time-at-work limit (the plan's maxMinutes); null = full time (8 and 9 hours).
 */
export function workdayAlertText(
  kind: WorkdayAlertKind,
  minutes: number | null,
  hoursMinutes: number | null = null,
): string {
  const target = hoursMinutes ?? FULL_TIME_TARGET_MIN;
  const limit = hoursMinutes ?? DAY_MAX_HOURS * 60;
  switch (kind) {
    case 'BREAK_REQUEST':
      return `asks for an extra break${minutes !== null ? ` (${minutes} min)` : ''}`;
    case 'BREAK_OVERRUN':
      return `break ran over: still on a${minutes !== null ? ` ${minutes} min` : ''} break ${BREAK_OVERRUN_GRACE_MIN} min after it should have ended`;
    case 'DAY_SHORT':
      return `day ended short: ${minutes !== null ? formatMinutes(minutes) : `less than ${formatMinutes(target)}`} worked (under ${formatMinutes(target)})`;
    case 'DAY_OVER_9H':
      return `more than ${hoursWords(limit)} at work today (breaks included) without End day${minutes !== null ? ` (${formatMinutes(minutes)} worked)` : ''}`;
    case 'BREAK_UNAPPROVED':
      return `left work with no breaks left, without your approval${minutes !== null ? ` (counted as a ${minutes} min break)` : ''}`;
  }
}

/** Full-time titles; use `workdayAlertTitle` where the employee's own hours are known. */
export const WORKDAY_ALERT_TITLES: Record<WorkdayAlertKind, string> = {
  BREAK_REQUEST: 'Extra break request',
  BREAK_OVERRUN: 'Break ran over',
  DAY_SHORT: 'Day ended short',
  DAY_OVER_9H: 'Day past 9 hours',
  BREAK_UNAPPROVED: 'Break without approval',
};

/** `hoursMinutes` as in `workdayAlertText` (for DAY_OVER_9H: the limit, "Day past 5h 30m"). */
export function workdayAlertTitle(
  kind: WorkdayAlertKind,
  hoursMinutes: number | null = null,
): string {
  if (kind === 'DAY_OVER_9H' && hoursMinutes !== null) {
    return `Day past ${hoursWords(hoursMinutes)}`;
  }
  return WORKDAY_ALERT_TITLES[kind];
}

/**
 * What the employee is told. EIGHT_HOURS carries their daily target in `minutes` and DAY_OVER_9H
 * the time-at-work limit (2026-12-15, part time); null on older servers = full time.
 */
export function workdayNoticeText(notice: Pick<WorkdayNotice, 'kind' | 'minutes'>): {
  title: string;
  body: string;
} {
  switch (notice.kind) {
    case 'BREAK_TIME_UP':
      return {
        title: 'Your break time is up',
        body: 'Please resume work. The owner is told if the break runs 5 more minutes.',
      };
    case 'EIGHT_HOURS': {
      const hours = hoursWords(notice.minutes ?? FULL_TIME_TARGET_MIN);
      return { title: `Your ${hours} are done`, body: `You have worked ${hours} today.` };
    }
    case 'DAY_OVER_9H': {
      const hours = hoursWords(notice.minutes ?? DAY_MAX_HOURS * 60);
      return {
        title: `Your day has passed ${hours}`,
        body: `You have been at work for more than ${hours} today, breaks included. Remember to press End day.`,
      };
    }
    case 'BREAK_APPROVED':
      return {
        title: 'Extra break approved',
        body: `The owner approved your extra break${notice.minutes !== null ? ` (${notice.minutes} min)` : ''}. Press "Start approved break" when you go.`,
      };
    case 'BREAK_REJECTED':
      return {
        title: 'Extra break not approved',
        body: 'The owner did not approve your extra break. Please keep working, or end your day.',
      };
  }
}

// --- Holidays and paid leave (owner only) ---

export const HolidayNameSchema = safeText(1, 80);

/** Holiday and leave dates stay inside the years the pages can show (YearQuerySchema). */
export const CalendarDaySchema = DateOnlySchema.refine(
  (d) => d >= '2020-01-01' && d <= '2100-12-31',
  { message: 'Pick a date from 2020 to 2100' },
);

export const HolidayBodySchema = z
  .object({ day: CalendarDaySchema, name: HolidayNameSchema })
  .strict();
export type HolidayBody = z.infer<typeof HolidayBodySchema>;

export const HolidayRenameBodySchema = z.object({ name: HolidayNameSchema }).strict();
export type HolidayRenameBody = z.infer<typeof HolidayRenameBodySchema>;

export const YearQuerySchema = z
  .object({ year: z.coerce.number().int().min(2020).max(2100).optional() })
  .strict();
export type YearQuery = z.infer<typeof YearQuerySchema>;

export const HolidaySchema = z.object({
  id: IdSchema,
  day: DateOnlySchema,
  name: z.string(),
});
export type Holiday = z.infer<typeof HolidaySchema>;

/**
 * POST /holidays answer. A holiday replaces paid leave on its day (decided 2026-12-11): the leave
 * rows on that day are removed, and this says for how many employees.
 */
export const HolidayAddResultSchema = HolidaySchema.extend({
  paidLeaveRemoved: z.number().int().min(0),
});
export type HolidayAddResult = z.infer<typeof HolidayAddResultSchema>;

/** A range of leave is at most this many calendar days. */
export const PAID_LEAVE_RANGE_MAX_DAYS = 62;

export const PaidLeaveRangeBodySchema = z
  .object({ from: CalendarDaySchema, to: CalendarDaySchema })
  .strict()
  .refine((b) => b.from <= b.to, { message: 'The end date is before the start date', path: ['to'] })
  .refine(
    (b) =>
      (Date.parse(`${b.to}T00:00:00Z`) - Date.parse(`${b.from}T00:00:00Z`)) / 86_400_000 <
      PAID_LEAVE_RANGE_MAX_DAYS,
    { message: `At most ${PAID_LEAVE_RANGE_MAX_DAYS} days at once`, path: ['to'] },
  );
export type PaidLeaveRangeBody = z.infer<typeof PaidLeaveRangeBodySchema>;

export const PaidLeaveListSchema = z.object({
  year: z.number().int(),
  days: z.array(DateOnlySchema),
});
export type PaidLeaveList = z.infer<typeof PaidLeaveListSchema>;

/** Sundays and holidays are not working days, so they are never stored as paid leave. */
export const PaidLeaveSkipReasonSchema = z.enum(['SUNDAY', 'HOLIDAY', 'ALREADY']);
export type PaidLeaveSkipReason = z.infer<typeof PaidLeaveSkipReasonSchema>;

export const PaidLeaveAddResultSchema = z.object({
  added: z.array(DateOnlySchema),
  skipped: z.array(z.object({ day: DateOnlySchema, reason: PaidLeaveSkipReasonSchema })),
});
export type PaidLeaveAddResult = z.infer<typeof PaidLeaveAddResultSchema>;
