import { z } from 'zod';
import { DateOnlySchema, IdSchema, safeText, WorkTypeSchema } from './common';
import { MonthSchema } from './reports';
import { formatMinutes } from './workday';

/**
 * Phase 17: salary slips (Office and Field workers) and monthly statements (freelancers).
 * Owner only, except an employee's own published slips. Amounts are whole rupees; the rate per
 * km is in paise (Rs. 3.50 = 350). Amounts are never logged or put in the audit log.
 */

/** A monthly salary in whole rupees: 0 to 1 crore. */
export const SALARY_MAX = 10_000_000;
/** Rate per km in paise: up to Rs. 1,000 a km. */
export const KM_RATE_MAX_PAISE = 100_000;
/** One bonus or deduction line: 1 rupee to 1 crore. */
export const PAY_LINE_MAX = 10_000_000;
export const PAY_LINES_MAX = 20;
/** A slip's total may not exceed 100 crore (the database column is a 32-bit integer). */
export const PAY_TOTAL_MAX = 1_000_000_000;
/** Expected hours on each working day (Mon-Sat, not a holiday) for a full-time employee. */
export const SALARY_HOURS_PER_DAY = 8;
/**
 * At 00:00 IST on this day of the month the previous month's drafts are made (owner only).
 * The 1st since 2026-12-15 (was the 10th): the owner has until the 12th to check them.
 */
export const SALARY_DRAFT_DAY = 1;
/** At 00:00 IST on this day they are published (the employee sees them) and locked. */
export const SALARY_PUBLISH_DAY = 12;

export const PaySlipKindSchema = z.enum(['SALARY', 'STATEMENT']);
export type PaySlipKind = z.infer<typeof PaySlipKindSchema>;

export const PaySlipStatusSchema = z.enum(['DRAFT', 'PUBLISHED']);
export type PaySlipStatus = z.infer<typeof PaySlipStatusSchema>;

export const PayLineKindSchema = z.enum(['BONUS', 'DEDUCTION']);
export type PayLineKind = z.infer<typeof PayLineKindSchema>;

const Rupees = z.number().int().min(0);

// ---- Settings -------------------------------------------------------------------------------

/**
 * The owner's pay terms for one employee. A field worker gets the monthly salary plus their own
 * travelling allowance per km (required with a salary, 0 allowed); Office workers have no rate.
 * `monthlySalary: null` removes the salary (and the rate): no slip until it is entered again.
 */
export const EmployeeSalaryBodySchema = z
  .object({
    monthlySalary: z.number().int().min(0).max(SALARY_MAX).nullable(),
    kmRatePaise: z.number().int().min(0).max(KM_RATE_MAX_PAISE).nullable().optional(),
  })
  .strict();
export type EmployeeSalaryBody = z.infer<typeof EmployeeSalaryBodySchema>;

export const EmployeeSalarySchema = z.object({
  userId: IdSchema,
  monthlySalary: Rupees.nullable(),
  /** Field workers: travelling allowance per straight-line km, in paise. */
  kmRatePaise: z.number().int().min(0).nullable(),
  updatedAt: z.iso.datetime().nullable(),
});
export type EmployeeSalary = z.infer<typeof EmployeeSalarySchema>;

// ---- Slip contents ----------------------------------------------------------------------------

/** Everything a salary slip was calculated from (a snapshot: later changes do not move it). */
export const SalaryDetailsSchema = z.object({
  kind: z.literal('SALARY'),
  monthlySalary: Rupees,
  /** Mon-Sat days of the month that are not holidays. */
  workingDays: z.number().int().min(0),
  /** Holidays on Mon-Sat in the month. */
  holidays: z.number().int().min(0),
  employedFrom: DateOnlySchema,
  employedTo: DateOnlySchema,
  /** Working days between joining and removal (both included). */
  employedDays: z.number().int().min(0),
  leaveDays: z.number().int().min(0),
  /** Counted hours (services/hours.ts) on every day from employedFrom to employedTo. */
  workedSec: z.number().int().min(0),
  /** (employedDays - leaveDays) x the hours a day below. */
  expectedSec: z.number().int().min(0),
  /**
   * Expected work a day in minutes: 480 for full time, a part-timer's own hours (2026-12-15).
   * Slips made before then have none: they were all full time.
   */
  dayMinutes: z
    .number()
    .int()
    .min(1)
    .max(1440)
    .default(SALARY_HOURS_PER_DAY * 60),
  /** monthlySalary / workingDays, not rounded. */
  dayRate: z.number().min(0),
  leavePay: Rupees,
  workPay: Rupees,
  /** Field workers only (null otherwise): straight-line km with the Field visits rules. */
  km: z.number().min(0).nullable(),
  kmRatePaise: z.number().int().min(0).nullable(),
  travelPay: Rupees,
});
export type SalaryDetails = z.infer<typeof SalaryDetailsSchema>;

/** The slip's hours line: "Hours worked / expected (8 h a day)", or "(4h 30m a day)" part time. */
export function expectedHoursLabel(dayMinutes: number): string {
  const perDay = dayMinutes % 60 === 0 ? `${dayMinutes / 60} h` : formatMinutes(dayMinutes);
  return `Hours worked / expected (${perDay} a day)`;
}

export const StatementTaskSchema = z.object({
  taskId: IdSchema,
  title: z.string().max(300),
  completedAt: z.iso.datetime(),
  /** Null: no price was set ("No price set", counted as Rs. 0). */
  price: Rupees.nullable(),
  /** The freelancer's own counted time on the task (all of it, not only this month). */
  trackedMs: z.number().int().min(0),
});
export type StatementTask = z.infer<typeof StatementTaskSchema>;

export const StatementDetailsSchema = z.object({
  kind: z.literal('STATEMENT'),
  tasks: z.array(StatementTaskSchema),
  tasksPay: Rupees,
});
export type StatementDetails = z.infer<typeof StatementDetailsSchema>;

export const PaySlipDetailsSchema = z.discriminatedUnion('kind', [
  SalaryDetailsSchema,
  StatementDetailsSchema,
]);
export type PaySlipDetails = z.infer<typeof PaySlipDetailsSchema>;

export const PayLineBodySchema = z
  .object({
    kind: PayLineKindSchema,
    label: safeText(1, 80),
    amount: z.number().int().min(1).max(PAY_LINE_MAX),
  })
  .strict();
export type PayLineBody = z.infer<typeof PayLineBodySchema>;

export const PayLineSchema = z.object({
  id: IdSchema,
  kind: PayLineKindSchema,
  label: z.string(),
  amount: z.number().int().min(1),
});
export type PayLine = z.infer<typeof PayLineSchema>;

export const PaySlipSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  name: z.string(),
  jobRole: z.string().nullable(),
  workType: WorkTypeSchema,
  month: MonthSchema,
  kind: PaySlipKindSchema,
  status: PaySlipStatusSchema,
  details: PaySlipDetailsSchema,
  lines: z.array(PayLineSchema),
  total: Rupees,
  calculatedAt: z.iso.datetime(),
  /** The last time it was published (null while it never was). */
  publishedAt: z.iso.datetime().nullable(),
  /** Set when the owner unlocked a published slip to correct it. */
  reopenedAt: z.iso.datetime().nullable(),
});
export type PaySlip = z.infer<typeof PaySlipSchema>;

export const PaySlipSummarySchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  name: z.string(),
  workType: WorkTypeSchema,
  month: MonthSchema,
  kind: PaySlipKindSchema,
  status: PaySlipStatusSchema,
  total: Rupees,
  reopenedAt: z.iso.datetime().nullable(),
});
export type PaySlipSummary = z.infer<typeof PaySlipSummarySchema>;

// ---- Owner: a month -----------------------------------------------------------------------------

export const PayMonthSchema = z.object({
  month: MonthSchema,
  /** The month is over (slips can be made). */
  ended: z.boolean(),
  /** When drafts are made and published automatically (YYYY-MM-DD, 00:00 IST). */
  draftOn: DateOnlySchema,
  publishOn: DateOnlySchema,
  draftedAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  slips: z.array(PaySlipSummarySchema),
  /** The total of all slips and statements of the month. */
  total: Rupees,
  /** Office and Field workers employed in the month who have no salary entered and no slip. */
  noSalary: z.array(z.object({ userId: IdSchema, name: z.string(), workType: WorkTypeSchema })),
});
export type PayMonth = z.infer<typeof PayMonthSchema>;

/**
 * Why "Make draft slips" or "Recalculate all" left someone out (the owner sees the names):
 * NO_SALARY / NOT_EMPLOYED: their existing draft is out of date (salary cleared, joining date
 * moved) and was kept as it was; TOO_LARGE: the pay is above the limit; BELOW_ZERO: their
 * deductions are now more than the pay; ERROR: an unexpected error (the others still ran).
 */
export const PaySkipReasonSchema = z.enum([
  'NO_SALARY',
  'NOT_EMPLOYED',
  'TOO_LARGE',
  'BELOW_ZERO',
  'ERROR',
]);
export type PaySkipReason = z.infer<typeof PaySkipReasonSchema>;

export const PayMonthActionResultSchema = z.object({
  created: z.number().int().min(0),
  recalculated: z.number().int().min(0),
  published: z.number().int().min(0),
  skipped: z.array(z.object({ userId: IdSchema, name: z.string(), reason: PaySkipReasonSchema })),
});
export type PayMonthActionResult = z.infer<typeof PayMonthActionResultSchema>;

// ---- Employee: My salary ------------------------------------------------------------------------

/** A published slip, or one the owner is correcting (no amounts until it is published again). */
export const MySalaryEntrySchema = z.object({
  id: IdSchema,
  month: MonthSchema,
  kind: PaySlipKindSchema,
  correcting: z.boolean(),
  total: Rupees.nullable(),
  publishedAt: z.iso.datetime().nullable(),
});
export type MySalaryEntry = z.infer<typeof MySalaryEntrySchema>;

/** Realtime, to the employee only: a slip of theirs was published. Never an amount. */
export const SalaryPublishedEventSchema = z.object({ month: MonthSchema });

/** Realtime, to the employee only: the owner unlocked one of their slips to correct it. */
export const SalaryChangedEventSchema = z.object({ month: MonthSchema });

/** The PDF's file name (the server's download header and the web's saved file): ASCII only. */
export function salaryPdfFileName(slip: {
  kind: PaySlipKind;
  month: string;
  name: string;
}): string {
  const slug =
    slip.name
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'employee';
  return `${slip.kind === 'SALARY' ? 'salary-slip' : 'statement'}-${slip.month}-${slug}.pdf`;
}
