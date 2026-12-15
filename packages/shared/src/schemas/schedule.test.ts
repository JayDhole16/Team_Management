import { describe, expect, it } from 'vitest';
import { describeAlert } from './alerts';
import { InviteBodySchema } from './codes';
import { EmployeePatchBodySchema } from './employees';
import { expectedHoursLabel, SALARY_DRAFT_DAY, SalaryDetailsSchema } from './salary';
import {
  dayPlanFor,
  FULL_TIME,
  hoursWords,
  scheduleLabel,
  workdayAlertText,
  workdayAlertTitle,
  workdayNoticeText,
  WorkScheduleSchema,
} from './workday';

// Full time / part time, salary with the invite, drafts on the 1st (client change of 2026-12-15).

const PART = {
  employmentType: 'PART_TIME',
  dayMinutes: 270,
  lunchBreaks: 1,
  teaBreaks: 2,
} as const;
const ROLE = '6f1c2c55-6a55-4c1b-9d55-0d6b0c0a0a10';

describe('WorkScheduleSchema', () => {
  it('full time has nothing else; part time needs hours a day and the breaks', () => {
    expect(WorkScheduleSchema.safeParse(FULL_TIME).success).toBe(true);
    expect(WorkScheduleSchema.safeParse({ ...FULL_TIME, dayMinutes: 240 }).success).toBe(false);
    expect(WorkScheduleSchema.safeParse(PART).success).toBe(true);
    expect(
      WorkScheduleSchema.safeParse({ employmentType: 'PART_TIME', dayMinutes: 240 }).success,
    ).toBe(false);
  });

  it('part time is 1h to 7h 45m in 15-minute steps, Lunch 0-2, Tea 0-4', () => {
    const ok = (over: object) => WorkScheduleSchema.safeParse({ ...PART, ...over }).success;
    expect(ok({ dayMinutes: 60 })).toBe(true);
    expect(ok({ dayMinutes: 465 })).toBe(true);
    expect(ok({ dayMinutes: 45 })).toBe(false);
    expect(ok({ dayMinutes: 480 })).toBe(false);
    expect(ok({ dayMinutes: 250 })).toBe(false);
    expect(ok({ lunchBreaks: 0, teaBreaks: 0 })).toBe(true);
    expect(ok({ lunchBreaks: 3 })).toBe(false);
    expect(ok({ teaBreaks: 5 })).toBe(false);
    expect(ok({ teaBreaks: -1 })).toBe(false);
  });
});

describe('dayPlanFor', () => {
  it('full time is unchanged: 8 hours, 9 at most, 1 Lunch and 2 Tea (1 hour)', () => {
    expect(dayPlanFor(FULL_TIME)).toEqual({
      targetMinutes: 480,
      maxMinutes: 540,
      lunchBreaks: 1,
      teaBreaks: 2,
      allowanceMinutes: 60,
    });
  });

  it("part time: their hours, an hour more at most, and the breaks' minutes", () => {
    expect(dayPlanFor(PART)).toEqual({
      targetMinutes: 270,
      maxMinutes: 330,
      lunchBreaks: 1,
      teaBreaks: 2,
      allowanceMinutes: 60,
    });
    expect(dayPlanFor({ ...PART, lunchBreaks: 0, teaBreaks: 1 }).allowanceMinutes).toBe(15);
    expect(dayPlanFor({ ...PART, lunchBreaks: 0, teaBreaks: 0 }).allowanceMinutes).toBe(0);
  });

  it('the at-work limit leaves room for all their breaks (security review 2026-12-15)', () => {
    // 7h 45m with 2 Lunch + 4 Tea (2 hours of breaks): not "past" before 9h 45m.
    const long = dayPlanFor({ ...PART, dayMinutes: 465, lunchBreaks: 2, teaBreaks: 4 });
    expect(long).toMatchObject({ allowanceMinutes: 120, maxMinutes: 585 });
    // Under an hour of breaks: still their hours + 1 hour.
    expect(dayPlanFor({ ...PART, lunchBreaks: 0, teaBreaks: 1 }).maxMinutes).toBe(330);
  });
});

describe('texts', () => {
  it('hours and schedule labels', () => {
    expect(hoursWords(480)).toBe('8 hours');
    expect(hoursWords(60)).toBe('1 hour');
    expect(hoursWords(270)).toBe('4h 30m');
    expect(scheduleLabel(FULL_TIME)).toBe('Full time');
    expect(scheduleLabel(PART)).toBe('Part time, 4h 30m a day · 1 Lunch break and 2 Tea breaks');
    expect(scheduleLabel({ ...PART, lunchBreaks: 0, teaBreaks: 0 })).toBe(
      'Part time, 4h 30m a day · no breaks',
    );
  });

  it('alerts name the full-time hours unless a target is given', () => {
    expect(workdayAlertTitle('DAY_OVER_9H')).toBe('Day past 9 hours');
    // DAY_OVER_9H carries the limit itself (their hours + 1 hour, or + their breaks if longer).
    expect(workdayAlertTitle('DAY_OVER_9H', 300)).toBe('Day past 5 hours');
    expect(workdayAlertText('DAY_SHORT', 400)).toBe('day ended short: 6h 40m worked (under 8h)');
    expect(workdayAlertText('DAY_SHORT', 200, 240)).toContain('under 4h');
    expect(workdayAlertText('DAY_OVER_9H', 300, 300)).toContain('more than 5 hours');
    expect(workdayAlertText('DAY_OVER_9H', 500)).toContain('more than 9 hours');
    const alert = {
      kind: 'WORKDAY',
      employeeName: 'Rahul',
      idleReason: null,
      message: null,
      workdayKind: 'DAY_OVER_9H',
      workdayMinutes: 300,
      workdayTargetMinutes: 300,
    } as const;
    expect(describeAlert(alert)).toContain('more than 5 hours');
  });

  it("notices carry the employee's own hours (null: full time, from an older server)", () => {
    expect(workdayNoticeText({ kind: 'EIGHT_HOURS', minutes: null }).title).toBe(
      'Your 8 hours are done',
    );
    expect(workdayNoticeText({ kind: 'EIGHT_HOURS', minutes: 270 }).title).toBe(
      'Your 4h 30m are done',
    );
    expect(workdayNoticeText({ kind: 'DAY_OVER_9H', minutes: null }).title).toContain('9 hours');
    expect(workdayNoticeText({ kind: 'DAY_OVER_9H', minutes: 330 }).title).toContain('5h 30m');
  });
});

describe('InviteBodySchema with the schedule and salary', () => {
  const office = { workType: 'OFFICE', deviceMode: 'PERSONAL' } as const;
  const field = { workType: 'FIELD' } as const;
  const ok = (body: object) => InviteBodySchema.safeParse(body).success;

  it('Office and Field workers can be part time and get a salary', () => {
    expect(ok({ ...office, schedule: PART, monthlySalary: 20_000 })).toBe(true);
    expect(ok({ ...field, schedule: PART, monthlySalary: 20_000, kmRatePaise: 350 })).toBe(true);
    expect(ok({ ...office })).toBe(true);
  });

  it('a field salary needs the rate per km, and only field workers have one', () => {
    expect(ok({ ...field, monthlySalary: 20_000 })).toBe(false);
    expect(ok({ ...field, kmRatePaise: 350 })).toBe(false);
    expect(ok({ ...field, monthlySalary: 20_000, kmRatePaise: 0 })).toBe(true);
    expect(ok({ ...office, monthlySalary: 20_000, kmRatePaise: 350 })).toBe(false);
  });

  it('a freelancer is never part time and has no salary', () => {
    const free = { workType: 'FREELANCER', deviceMode: 'PERSONAL' } as const;
    expect(ok({ ...free, schedule: FULL_TIME })).toBe(true);
    expect(ok({ ...free, schedule: PART })).toBe(false);
    expect(ok({ ...free, monthlySalary: 10_000 })).toBe(false);
  });

  it('rejects bad amounts and unknown fields', () => {
    expect(ok({ ...office, monthlySalary: -1 })).toBe(false);
    expect(ok({ ...office, monthlySalary: 1.5 })).toBe(false);
    expect(ok({ ...office, presetJobRoleId: ROLE, salary: 5 })).toBe(false);
  });
});

describe('salary', () => {
  it('drafts are made on the 1st', () => {
    expect(SALARY_DRAFT_DAY).toBe(1);
  });

  it('older slip details read as 8 hours a day', () => {
    const details = {
      kind: 'SALARY',
      monthlySalary: 25_000,
      workingDays: 24,
      holidays: 1,
      employedFrom: '2026-11-01',
      employedTo: '2026-11-30',
      employedDays: 24,
      leaveDays: 0,
      workedSec: 0,
      expectedSec: 0,
      dayRate: 1_000,
      leavePay: 0,
      workPay: 0,
      km: null,
      kmRatePaise: null,
      travelPay: 0,
    };
    const parsed = SalaryDetailsSchema.safeParse(details);
    expect(parsed.success && parsed.data.kind === 'SALARY' && parsed.data.dayMinutes).toBe(480);
    expect(expectedHoursLabel(480)).toBe('Hours worked / expected (8 h a day)');
    expect(expectedHoursLabel(270)).toBe('Hours worked / expected (4h 30m a day)');
  });

  it('the owner can change the schedule on the employee page', () => {
    expect(EmployeePatchBodySchema.safeParse({ schedule: PART }).success).toBe(true);
    expect(EmployeePatchBodySchema.safeParse({ schedule: { employmentType: 'X' } }).success).toBe(
      false,
    );
  });
});
