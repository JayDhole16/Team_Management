import type { PaySlip } from '@lk/shared';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  pdfHours,
  pdfMonth,
  pdfRupees,
  pdfRupeesExact,
  pdfPrintDate,
  pdfSafe,
  renderSlipPdf,
  rupeesInWords,
  slipFileName,
  slipTables,
} from './salary-pdf';

const slip = (over: Partial<PaySlip> = {}): PaySlip => ({
  id: '00000000-0000-4000-8000-000000000001',
  userId: '00000000-0000-4000-8000-000000000002',
  name: 'Rahul Verma',
  jobRole: 'Frontend developer',
  workType: 'FIELD',
  month: '2026-11',
  kind: 'SALARY',
  status: 'PUBLISHED',
  details: {
    kind: 'SALARY',
    monthlySalary: 25_000,
    workingDays: 24,
    holidays: 1,
    employedFrom: '2026-11-01',
    employedTo: '2026-11-30',
    employedDays: 24,
    leaveDays: 1,
    workedSec: 184 * 3600,
    expectedSec: 184 * 3600,
    dayMinutes: 480,
    dayRate: 25_000 / 24,
    leavePay: 1_042,
    workPay: 23_958,
    km: 12.3,
    kmRatePaise: 350,
    travelPay: 43,
  },
  lines: [
    {
      id: '00000000-0000-4000-8000-000000000003',
      kind: 'DEDUCTION',
      label: 'Advance',
      amount: 500,
    },
  ],
  total: 24_543,
  calculatedAt: '2026-12-10T00:00:00.000Z',
  publishedAt: '2026-12-12T00:00:00.000Z',
  reopenedAt: null,
  ...over,
});

describe('salary PDF', () => {
  it('formats rupees with Indian grouping and "Rs."', () => {
    expect(pdfRupees(1_23_456)).toBe('Rs. 1,23,456');
    expect(pdfRupeesExact(3.5)).toBe('Rs. 3.50');
    expect(pdfMonth('2027-02')).toBe('February 2027');
    expect(pdfHours(3600 * 7 + 60 * 5)).toBe('7 h 5 min');
  });

  it('replaces what the font cannot draw', () => {
    const charset = new Set([...'Rahul ?'].map((c) => c.codePointAt(0) ?? 0));
    expect(pdfSafe('Rahul राहुल', charset)).toBe('Rahul ?????');
    expect(pdfSafe('Rahul\nRahul', charset)).toBe('Rahul Rahul');
  });

  it('makes a one-page A4 PDF, also for a name in Devanagari', async () => {
    const bytes = await renderSlipPdf(
      slip({ name: 'राहुल Verma' }),
      new Date('2026-12-12T00:00:00Z'),
    );
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('Salary slip 2026-11');
    const [page] = doc.getPages();
    expect(page?.getSize()).toEqual({ width: 595.28, height: 841.89 });
    // The company logo is drawn in the heading.
    expect(Buffer.from(bytes).toString('latin1')).toContain('/Subtype /Image');
  });

  it('a long statement continues on a second page', async () => {
    const tasks = Array.from({ length: 60 }, (_, i) => ({
      taskId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      title: `Task ${i} with a rather long title that has to be cut to fit the page width nicely`,
      completedAt: '2026-11-05T09:00:00.000Z',
      price: i % 3 === 0 ? null : 1000,
      trackedMs: 3_600_000,
    }));
    const bytes = await renderSlipPdf(
      slip({
        kind: 'STATEMENT',
        workType: 'FREELANCER',
        status: 'DRAFT',
        details: { kind: 'STATEMENT', tasks, tasksPay: 40_000 },
        lines: [],
        total: 40_000,
      }),
      new Date('2026-12-10T00:00:00Z'),
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });

  it('file names are ASCII', () => {
    expect(slipFileName({ kind: 'SALARY', month: '2026-11', name: 'Rahul Verma' })).toBe(
      'salary-slip-2026-11-rahul-verma.pdf',
    );
    expect(slipFileName({ kind: 'STATEMENT', month: '2026-11', name: 'राहुल' })).toBe(
      'statement-2026-11-employee.pdf',
    );
  });

  it('net pay in words, Indian system (like the payslip format)', () => {
    expect(rupeesInWords(35_000)).toBe('Rupees Thirty Five Thousand Only');
    expect(rupeesInWords(24_543)).toBe('Rupees Twenty Four Thousand Five Hundred Forty Three Only');
    expect(rupeesInWords(0)).toBe('Rupees Zero Only');
    expect(rupeesInWords(1_05_00_011)).toBe('Rupees One Crore Five Lakh Eleven Only');
    expect(rupeesInWords(100)).toBe('Rupees One Hundred Only');
    expect(rupeesInWords(1_00_00_00_000)).toBe('Rupees One Hundred Crore Only');
    expect(pdfPrintDate(new Date('2026-10-12T05:20:00Z'))).toBe('12 Oct 2026, 10:50 AM');
  });

  it('earnings (Master / Actual) and deductions add up to the net pay', () => {
    const t = slipTables(
      slip({
        lines: [
          {
            id: '00000000-0000-4000-8000-000000000003',
            kind: 'DEDUCTION',
            label: 'Advance',
            amount: 500,
          },
          {
            id: '00000000-0000-4000-8000-000000000004',
            kind: 'BONUS',
            label: 'Diwali',
            amount: 1000,
          },
        ],
        total: 25_543,
      }),
    );
    expect(t.earnings).toEqual([
      { label: 'Salary for days worked', master: 23_958, actual: 23_958 },
      { label: 'Paid leave (1 day)', master: 1_042, actual: 1_042 },
      { label: 'Travelling allowance', master: null, actual: 43 },
      { label: 'Bonus: Diwali', master: null, actual: 1000 },
    ]);
    // Master = day rate x days employed: the full month here.
    expect(t.totalMaster).toBe(25_000);
    expect(t.deductions).toEqual([{ label: 'Advance', amount: 500 }]);
    expect(t.totalEarnings - t.totalDeductions).toBe(t.netPay);
  });

  it('a statement lists each task; one with no price has no amount', () => {
    const t = slipTables(
      slip({
        kind: 'STATEMENT',
        workType: 'FREELANCER',
        details: {
          kind: 'STATEMENT',
          tasks: [
            {
              taskId: '00000000-0000-4000-8000-000000000010',
              title: 'Logo',
              completedAt: '2026-11-05T09:00:00.000Z',
              price: 2000,
              trackedMs: 0,
            },
            {
              taskId: '00000000-0000-4000-8000-000000000011',
              title: 'Banner',
              completedAt: '2026-11-06T09:00:00.000Z',
              price: null,
              trackedMs: 0,
            },
          ],
          tasksPay: 2000,
        },
        lines: [],
        total: 2000,
      }),
    );
    expect(t.totalMaster).toBeNull();
    expect(t.earnings.map((e) => [e.label, e.actual])).toEqual([
      ['5 Nov 2026 - Logo', 2000],
      ['6 Nov 2026 - Banner', null],
    ]);
    expect(t.totalEarnings).toBe(2000);
  });
});
