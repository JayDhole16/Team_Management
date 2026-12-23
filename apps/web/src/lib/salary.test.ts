import type { PayMonth, PaySlip } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import {
  breakdownRows,
  kmRateText,
  newDraftCount,
  parseKmRate,
  parseSalary,
  payMonthNote,
  slipStatus,
} from './salary';

const ID = '11111111-1111-4111-8111-111111111111';

const salarySlip = (over: Partial<PaySlip> = {}): PaySlip => ({
  id: ID,
  userId: ID,
  name: 'Farhan Ali',
  jobRole: null,
  workType: 'FIELD',
  month: '2026-11',
  kind: 'SALARY',
  status: 'DRAFT',
  details: {
    kind: 'SALARY',
    monthlySalary: 25_000,
    workingDays: 24,
    holidays: 1,
    employedFrom: '2026-11-16',
    employedTo: '2026-11-30',
    employedDays: 12,
    leaveDays: 1,
    workedSec: 44 * 3600,
    expectedSec: 88 * 3600,
    dayMinutes: 480,
    dayRate: 25_000 / 24,
    leavePay: 1_042,
    workPay: 5_729,
    km: 12.3,
    kmRatePaise: 350,
    travelPay: 43,
  },
  lines: [
    { id: ID, kind: 'BONUS', label: 'Diwali', amount: 500 },
    { id: ID, kind: 'DEDUCTION', label: 'Advance', amount: 1_000 },
  ],
  total: 6_314,
  calculatedAt: '2026-12-10T00:00:00.000Z',
  publishedAt: null,
  reopenedAt: null,
  ...over,
});

const month = (over: Partial<PayMonth> = {}): PayMonth => ({
  month: '2026-11',
  ended: true,
  draftOn: '2026-12-10',
  publishOn: '2026-12-12',
  draftedAt: null,
  publishedAt: null,
  slips: [],
  total: 0,
  noSalary: [],
  ...over,
});

const summary = (status: 'DRAFT' | 'PUBLISHED') => ({
  id: ID,
  userId: ID,
  name: 'Rahul',
  workType: 'OFFICE' as const,
  month: '2026-11',
  kind: 'SALARY' as const,
  status,
  total: 1000,
  reopenedAt: null,
});

describe('salary texts', () => {
  it('breakdown rows follow the formula, lines and the total', () => {
    const rows = breakdownRows(salarySlip());
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ['Monthly salary', '₹25,000'],
      ['Working days (Mon-Sat, minus 1 holiday)', '24'],
      ['Day rate (salary / working days)', '₹1,041.67'],
      ['Employed Mon, 16 Nov 2026 to Mon, 30 Nov 2026', '12 working days'],
      ['Paid leave days', '1'],
      ['Hours worked / expected (8 h a day)', '44h 0m / 88h 0m (50%)'],
      ['Paid leave (1 × day rate)', '₹1,042'],
      ['Work pay (days × day rate × share of hours)', '₹5,729'],
      ['Travelling allowance (12.3 km × ₹3.50)', '₹43'],
      ['Bonus: Diwali', '₹500'],
      ['Deduction: Advance', '− ₹1,000'],
      ['Total salary', '₹6,314'],
    ]);
    expect(rows.at(-1)?.strong).toBe(true);
  });

  it("a part-timer's slip names their own hours a day", () => {
    const slip = salarySlip();
    if (slip.details.kind !== 'SALARY') throw new Error('salary slip');
    const rows = breakdownRows({ ...slip, details: { ...slip.details, dayMinutes: 270 } });
    expect(rows.map((r) => r.label)).toContain('Hours worked / expected (4h 30m a day)');
    const four = breakdownRows({ ...slip, details: { ...slip.details, dayMinutes: 240 } });
    expect(four.map((r) => r.label)).toContain('Hours worked / expected (4 h a day)');
  });

  it('a statement lists tasks, unpriced as "No price set", in IST dates', () => {
    const rows = breakdownRows(
      salarySlip({
        kind: 'STATEMENT',
        workType: 'FREELANCER',
        details: {
          kind: 'STATEMENT',
          tasksPay: 1500,
          tasks: [
            // 20:00 UTC on 4 Nov is 5 Nov in India.
            {
              taskId: ID,
              title: 'Logo',
              completedAt: '2026-11-04T20:00:00.000Z',
              price: 1500,
              trackedMs: 5_400_000,
            },
            {
              taskId: ID,
              title: 'Banner',
              completedAt: '2026-11-06T09:00:00.000Z',
              price: null,
              trackedMs: 0,
            },
          ],
        },
        lines: [],
        total: 1500,
      }),
    );
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ['Logo (done Thu, 5 Nov 2026, 1h 30m)', '₹1,500'],
      ['Banner (done Fri, 6 Nov 2026, 0m)', 'No price set'],
      ['Tasks completed: 2', '₹1,500'],
      ['Total', '₹1,500'],
    ]);
  });

  it('status labels', () => {
    expect(slipStatus({ status: 'DRAFT', reopenedAt: null })).toEqual({
      label: 'Draft',
      tone: 'amber',
    });
    expect(slipStatus({ status: 'DRAFT', reopenedAt: '2026-12-13T00:00:00Z' }).label).toBe(
      'Being corrected',
    );
    expect(slipStatus({ status: 'PUBLISHED', reopenedAt: null }).label).toBe('Published');
  });

  it('the month note says what happens next', () => {
    expect(payMonthNote(month({ ended: false, month: '2026-12', draftOn: '2027-01-01' }))).toBe(
      'December 2026 is not over yet. Draft slips are made on Fri, 1 Jan 2027 at midnight.',
    );
    expect(payMonthNote(month())).toContain('You can make them now.');
    expect(payMonthNote(month({ slips: [summary('DRAFT')] }))).toBe(
      'Drafts: only you can see them. They are published to team members on Sat, 12 Dec 2026 at midnight.',
    );
    expect(payMonthNote(month({ slips: [summary('PUBLISHED')] }))).toContain('Published');
    expect(
      payMonthNote(month({ slips: [summary('DRAFT')], publishedAt: '2026-12-12T00:00:00Z' })),
    ).toBe('1 slip is a draft: publish when ready (only you can see drafts).');
  });

  it('a slip being corrected is not counted as a new draft (Publish all leaves it alone)', () => {
    const correcting = { ...summary('DRAFT'), reopenedAt: '2026-12-13T00:00:00Z' };
    expect(newDraftCount([summary('DRAFT'), correcting, summary('PUBLISHED')])).toBe(1);
    expect(newDraftCount([correcting])).toBe(0);
    expect(
      payMonthNote(
        month({
          slips: [correcting, summary('PUBLISHED')],
          draftedAt: '2026-12-10T00:00:00Z',
          publishedAt: '2026-12-12T00:00:00Z',
        }),
      ),
    ).toBe('1 slip is being corrected: open it and press Publish now when ready.');
  });

  it('monthly salary in whole rupees up to 1 crore; empty clears it', () => {
    expect(parseSalary('30,000')).toEqual({ ok: true, rupees: 30_000 });
    expect(parseSalary('₹ 1,00,00,000')).toEqual({ ok: true, rupees: 10_000_000 });
    expect(parseSalary('')).toEqual({ ok: true, rupees: null });
    for (const bad of ['10000001', '3.5', '-1', 'abc']) expect(parseSalary(bad).ok).toBe(false);
  });

  it('rate per km in rupees with paise', () => {
    expect(parseKmRate('3.5')).toEqual({ ok: true, paise: 350 });
    expect(parseKmRate('₹ 12.25')).toEqual({ ok: true, paise: 1225 });
    expect(parseKmRate('0')).toEqual({ ok: true, paise: 0 });
    expect(parseKmRate('1000')).toEqual({ ok: true, paise: 100_000 });
    for (const bad of ['', '1000.01', '3.555', '-1', 'abc'])
      expect(parseKmRate(bad).ok).toBe(false);
    expect(kmRateText(350)).toBe('3.50');
  });
});
