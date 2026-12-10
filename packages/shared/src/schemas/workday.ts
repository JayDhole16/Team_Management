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
/** Alert when this long has passed since the day's first Start day without End day. */
export const DAY_MAX_HOURS = 9;
export const EXTRA_BREAK_MIN_MINUTES = 5;
export const EXTRA_BREAK_MAX_MINUTES = 60;
/** At most this many extra-break requests a day (stops a loop flooding the owner). */
export const BREAK_REQUESTS_PER_DAY = 10;

/** What a break was. UNSPECIFIED: a plain Stop without a choice (an older desktop agent). */
export const BreakKindSchema = z.enum(['LUNCH', 'TEA', 'EXTRA', 'UNSPECIFIED']);
export type BreakKind = z.infer<typeof BreakKindSchema>;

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
};

/**
 * POST /sessions/stop. LUNCH or TEA: one of today's choices. EXTRA: takes the break the owner
 * approved. No body (an older agent): a plain break while a choice still fits.
 */
export const StopSessionBodySchema = z
  .object({ breakKind: z.enum(['LUNCH', 'TEA', 'EXTRA']).optional() })
  .strict();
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
  /** BREAK_TIME_UP: the break's length; BREAK_APPROVED / BREAK_REJECTED: the minutes asked. */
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
  serverTime: z.iso.datetime(),
});
export type WorkdayState = z.infer<typeof WorkdayStateSchema>;

// --- Alerts ---

export const WorkdayAlertKindSchema = z.enum([
  'BREAK_REQUEST',
  'BREAK_OVERRUN',
  'DAY_SHORT',
  'DAY_OVER_9H',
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

/** One line for the owner (alert card, toast, push), after the employee's name. */
export function workdayAlertText(kind: WorkdayAlertKind, minutes: number | null): string {
  switch (kind) {
    case 'BREAK_REQUEST':
      return `asks for an extra break${minutes !== null ? ` (${minutes} min)` : ''}`;
    case 'BREAK_OVERRUN':
      return `break ran over: still on a${minutes !== null ? ` ${minutes} min` : ''} break ${BREAK_OVERRUN_GRACE_MIN} min after it should have ended`;
    case 'DAY_SHORT':
      return `day ended short: ${minutes !== null ? formatMinutes(minutes) : 'less than 8h'} worked (under ${DAY_TARGET_HOURS}h)`;
    case 'DAY_OVER_9H':
      return `more than ${DAY_MAX_HOURS} hours since Start day without End day${minutes !== null ? ` (${formatMinutes(minutes)} worked)` : ''}`;
  }
}

export const WORKDAY_ALERT_TITLES: Record<WorkdayAlertKind, string> = {
  BREAK_REQUEST: 'Extra break request',
  BREAK_OVERRUN: 'Break ran over',
  DAY_SHORT: 'Day ended short',
  DAY_OVER_9H: 'Day past 9 hours',
};

/** What the employee is told. */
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
    case 'EIGHT_HOURS':
      return { title: 'Your 8 hours are done', body: 'You have worked 8 hours today.' };
    case 'DAY_OVER_9H':
      return {
        title: 'Your day has passed 9 hours',
        body: 'It is more than 9 hours since you started today. Remember to press End day.',
      };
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
