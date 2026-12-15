import { describe, expect, it } from 'vitest';
import {
  calculateSalary,
  calculateStatement,
  employedRange,
  salaryStepsDue,
  scheduleFor,
  shiftMonth,
  slipTotal,
  type SalaryInput,
} from './salary-calc';
import { daysBetween, isSunday } from './workday-rules';

// February 2027: 28 days, starts on a Monday, Sundays 7, 14, 21, 28 -> 24 working days.
const MONTH = '2027-02';
const H = 3600;

/** `hours` on every Mon-Sat day from `from` to `to` (holidays are the caller's business). */
function workdays(from: string, to: string, hours: number, skip: readonly string[] = []) {
  return daysBetween(from, to)
    .filter((d) => !isSunday(d) && !skip.includes(d))
    .map((date) => ({ date, workedSec: hours * H }));
}

const base = (over: Partial<SalaryInput> = {}): SalaryInput => ({
  month: MONTH,
  monthlySalary: 24_000,
  holidays: [],
  joiningDate: '2026-01-01',
  removedOn: null,
  leaveDays: [],
  dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 8),
  kmByDay: null,
  kmRatePaise: null,
  ...over,
});

const total = (input: SalaryInput) => {
  const d = calculateSalary(input);
  if (!d) throw new Error('not employed');
  return d.leavePay + d.workPay + d.travelPay;
};

describe('calculateSalary', () => {
  it('full month at 8 h a day pays the monthly salary', () => {
    const d = calculateSalary(base());
    expect(d).toMatchObject({
      workingDays: 24,
      employedDays: 24,
      leaveDays: 0,
      dayRate: 1000,
      workedSec: 24 * 8 * H,
      expectedSec: 24 * 8 * H,
      leavePay: 0,
      workPay: 24_000,
      km: null,
      travelPay: 0,
      employedFrom: '2027-02-01',
      employedTo: '2027-02-28',
    });
  });

  it('short hours pay the share of the expected hours', () => {
    // 6 h of 8 every day = 75 %.
    expect(total(base({ dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 6) }))).toBe(18_000);
  });

  it('more hours never pay above the salary (no overtime)', () => {
    expect(total(base({ dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 11) }))).toBe(24_000);
  });

  it('Sunday hours make up a short weekday (decided 2026-12-11)', () => {
    const days = workdays('2027-02-01', '2027-02-28', 8, ['2027-02-10']);
    days.push({ date: '2027-02-14', workedSec: 8 * H }); // a Sunday
    expect(total(base({ dailyWorkedSec: days }))).toBe(24_000);
    // Without the Sunday: 23 of 24 days.
    expect(
      total(base({ dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 8, ['2027-02-10']) })),
    ).toBe(23_000);
  });

  it('mid-month joining: only the working days from the joining date, hours before it ignored', () => {
    const days = [
      { date: '2027-02-01', workedSec: 8 * H }, // before joining: not counted
      ...workdays('2027-02-15', '2027-02-28', 8),
    ];
    const d = calculateSalary(base({ joiningDate: '2027-02-15', dailyWorkedSec: days }));
    // 15-20 and 22-27: 12 working days.
    expect(d).toMatchObject({ employedFrom: '2027-02-15', employedDays: 12, workPay: 12_000 });
    expect(d?.workedSec).toBe(12 * 8 * H);
  });

  it('removal: paid up to and including the removal day', () => {
    const d = calculateSalary(base({ removedOn: '2027-02-10' }));
    // 1-6 and 8-10: 9 working days.
    expect(d).toMatchObject({ employedTo: '2027-02-10', employedDays: 9, workPay: 9_000 });
  });

  it('removal with paid leave: leave before the removal day is paid, after it is not', () => {
    // Removed on Wed 10 Feb: 1-6 and 8-10 = 9 working days; leave on 5 Feb (and 12 Feb, too late).
    const d = calculateSalary(
      base({
        removedOn: '2027-02-10',
        leaveDays: ['2027-02-05', '2027-02-12'],
        // Hours after the removal day do not count either.
        dailyWorkedSec: workdays('2027-02-01', '2027-02-12', 8, ['2027-02-05']),
      }),
    );
    expect(d).toMatchObject({
      employedDays: 9,
      leaveDays: 1,
      workedSec: 8 * 8 * H,
      expectedSec: 8 * 8 * H,
      leavePay: 1_000,
      workPay: 8_000,
    });
  });

  it('not employed in the month: null', () => {
    expect(calculateSalary(base({ joiningDate: '2027-03-01' }))).toBeNull();
    expect(calculateSalary(base({ removedOn: '2027-01-31' }))).toBeNull();
    expect(employedRange(MONTH, '2027-02-28', null)).toEqual({
      from: '2027-02-28',
      to: '2027-02-28',
    });
  });

  it('joining on the last day, a Sunday: no working day, nothing to pay, no division by zero', () => {
    const d = calculateSalary(base({ joiningDate: '2027-02-28', dailyWorkedSec: [] }));
    expect(d).toMatchObject({ employedDays: 0, expectedSec: 0, leavePay: 0, workPay: 0 });
  });

  it('holidays leave the working days; the day rate goes up, a full month still pays the salary', () => {
    const holidays = ['2027-02-15', '2027-02-21', '2027-03-01']; // Mon, Sunday, next month
    const d = calculateSalary(
      base({ holidays, dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 8, holidays) }),
    );
    expect(d).toMatchObject({ workingDays: 23, holidays: 1, employedDays: 23, workPay: 24_000 });
    expect(d?.dayRate).toBeCloseTo(24_000 / 23, 6);
  });

  it('paid leave days are paid in full and not expected to be worked', () => {
    const leaveDays = ['2027-02-03', '2027-02-04'];
    const full = calculateSalary(
      base({ leaveDays, dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 8, leaveDays) }),
    );
    expect(full).toMatchObject({ leaveDays: 2, leavePay: 2_000, workPay: 22_000 });
    expect(full?.expectedSec).toBe(22 * 8 * H);
    // Half the hours on the other 22 days: leave 2,000 + 22 x 1,000 x 50 %.
    const half = calculateSalary(
      base({ leaveDays, dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 4, leaveDays) }),
    );
    expect(half).toMatchObject({ leavePay: 2_000, workPay: 11_000 });
  });

  it('leave outside the employed days is not paid', () => {
    const d = calculateSalary(
      base({ joiningDate: '2027-02-15', leaveDays: ['2027-02-03', '2027-02-16'] }),
    );
    expect(d?.leaveDays).toBe(1);
  });

  it('rounds leave and work pay as one sum, so a full month is exactly the salary', () => {
    // 10,000 / 24 = 416.67 a day.
    const d = calculateSalary(
      base({
        monthlySalary: 10_000,
        leaveDays: ['2027-02-02'],
        dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 8, ['2027-02-02']),
      }),
    );
    expect(d).toMatchObject({ leavePay: 417, workPay: 9_583 });
  });

  it('field allowance: km in the employed days x the rate in paise', () => {
    const d = calculateSalary(
      base({
        kmByDay: [
          { date: '2027-01-31', km: 50 }, // last month
          { date: '2027-02-01', km: 12.3 },
          { date: '2027-02-07', km: 7.7 }, // a Sunday still counts
        ],
        kmRatePaise: 350,
      }),
    );
    expect(d).toMatchObject({ km: 20, kmRatePaise: 350, travelPay: 70 });
    expect(total(base({ kmByDay: [{ date: '2027-02-01', km: 12.3 }], kmRatePaise: 350 }))).toBe(
      24_000 + 43, // 12.3 x 3.50 = 43.05
    );
  });

  it('field worker without a rate gets 0 travel', () => {
    expect(calculateSalary(base({ kmByDay: [{ date: '2027-02-01', km: 9 }] }))).toMatchObject({
      km: 9,
      kmRatePaise: 0,
      travelPay: 0,
    });
  });
});

describe('statement and total', () => {
  const task = (price: number | null) => ({
    taskId: '00000000-0000-4000-8000-000000000001',
    title: 'Logo',
    completedAt: '2027-02-10T10:00:00.000Z',
    price,
    trackedMs: 3_600_000,
  });

  it('tasks x price, an unpriced task counts as 0', () => {
    expect(calculateStatement([task(1000), task(null), task(2500)]).tasksPay).toBe(3500);
  });

  it('bonus and deduction lines; never below 0', () => {
    const details = calculateStatement([task(1000)]);
    expect(
      slipTotal(details, [
        { kind: 'BONUS', amount: 500 },
        { kind: 'DEDUCTION', amount: 200 },
      ]),
    ).toEqual({ total: 1300, unclamped: 1300 });
    expect(slipTotal(details, [{ kind: 'DEDUCTION', amount: 1500 }])).toEqual({
      total: 0,
      unclamped: -500,
    });
  });
});

describe('part time (2026-12-15)', () => {
  it("expects the part-timer's own hours a day: 4 h a day worked is a full month", () => {
    const d = calculateSalary(
      base({ dayMinutes: 240, dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 4) }),
    );
    expect(d).toMatchObject({ dayMinutes: 240, expectedSec: 24 * 4 * H, workPay: 24_000 });
  });

  it('half their hours is half the work pay; more never pays more than the salary', () => {
    const half = base({ dayMinutes: 240, dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 2) });
    expect(total(half)).toBe(12_000);
    const more = base({ dayMinutes: 240, dailyWorkedSec: workdays('2027-02-01', '2027-02-28', 6) });
    expect(total(more)).toBe(24_000);
  });

  it('full time stays 8 hours a day', () => {
    expect(calculateSalary(base())).toMatchObject({ dayMinutes: 480 });
  });
});

describe('salaryStepsDue', () => {
  it('drafts from 00:00 IST on the 1st, publishes from 00:00 IST on the 12th', () => {
    // 23:59:59 IST on 30 November: November is not over, October's drafts are long made.
    expect(
      salaryStepsDue(new Date('2026-11-30T18:29:59.000Z'), {
        draftedAt: new Date('2026-11-01T00:00:00Z'),
        publishedAt: new Date('2026-11-12T00:00:00Z'),
      }),
    ).toEqual({ month: '2026-10', draft: false, publish: false });
    // 00:00 IST on 1 December: November's drafts.
    expect(salaryStepsDue(new Date('2026-11-30T18:30:00.000Z'), null)).toEqual({
      month: '2026-11',
      draft: true,
      publish: false,
    });
    // 23:59:59 IST on 11 December: drafts only.
    expect(salaryStepsDue(new Date('2026-12-11T18:29:59.000Z'), null)).toMatchObject({
      draft: true,
      publish: false,
    });
    expect(salaryStepsDue(new Date('2026-12-11T18:30:00.000Z'), null)).toMatchObject({
      draft: true,
      publish: true,
    });
  });

  it('each step once; catches up late in the month', () => {
    const at = new Date('2026-12-20T05:00:00.000Z');
    expect(
      salaryStepsDue(at, { draftedAt: new Date('2026-12-10T00:00:00Z'), publishedAt: null }),
    ).toEqual({ month: '2026-11', draft: false, publish: true });
    expect(salaryStepsDue(at, { draftedAt: at, publishedAt: at })).toMatchObject({
      draft: false,
      publish: false,
    });
  });

  it('January works on December of the year before', () => {
    expect(salaryStepsDue(new Date('2026-12-31T18:30:00.000Z'), null).month).toBe('2026-12');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(scheduleFor('2026-12')).toEqual({ draftOn: '2027-01-01', publishOn: '2027-01-12' });
  });
});
