import {
  expectedHoursLabel,
  KM_RATE_MAX_PAISE,
  SALARY_MAX,
  type PayMonth,
  type PaySkipReason,
  type PaySlip,
  type PaySlipKind,
  type PaySlipStatus,
} from '@lk/shared';
import { formatRupees } from './tasks';
import { formatDay, formatHours, formatMonth, istDate } from './time';

// Phase 17: texts for the Salary pages and My salary (pure, unit-tested).

const EXACT = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 1041.666 -> "₹1,041.67" (day rate, rate per km). */
export const formatRupeesExact = (rupees: number): string => EXACT.format(rupees);

export const SLIP_KIND_LABEL: Record<PaySlipKind, string> = {
  SALARY: 'Salary slip',
  STATEMENT: 'Monthly statement',
};

export function slipStatus(slip: { status: PaySlipStatus; reopenedAt: string | null }): {
  label: string;
  tone: 'amber' | 'green';
} {
  if (slip.status === 'PUBLISHED') return { label: 'Published', tone: 'green' };
  return { label: slip.reopenedAt ? 'Being corrected' : 'Draft', tone: 'amber' };
}

type SlipState = { status: PaySlipStatus; reopenedAt: string | null };

/**
 * Drafts never published. "Publish all" and the 12th publish only these; a slip being corrected
 * is published again by its own Publish button.
 */
export const newDraftCount = (slips: readonly SlipState[]): number =>
  slips.filter((s) => s.status === 'DRAFT' && !s.reopenedAt).length;

/** The line under the month on the owner's Salary page. */
export function payMonthNote(m: PayMonth): string {
  if (!m.ended) {
    return `${formatMonth(m.month)} is not over yet. Draft slips are made on ${formatDay(m.draftOn)} at midnight.`;
  }
  const drafts = newDraftCount(m.slips);
  const correcting = m.slips.filter((s) => s.status === 'DRAFT' && s.reopenedAt).length;
  if (m.slips.length === 0) {
    return m.draftedAt
      ? 'No slips for this month. Enter salaries, then press Recalculate all.'
      : `Draft slips are made on ${formatDay(m.draftOn)} at midnight. You can make them now.`;
  }
  if (drafts === 0 && correcting === 0) {
    return 'Published: team members can see their slips and download the PDF.';
  }
  if (drafts === 0) {
    return `${correcting} ${correcting === 1 ? 'slip is' : 'slips are'} being corrected: open it and press Publish now when ready.`;
  }
  if (m.publishedAt) {
    return `${drafts} ${drafts === 1 ? 'slip is a draft' : 'slips are drafts'}: publish when ready (only you can see drafts).`;
  }
  return `Drafts: only you can see them. They are published to team members on ${formatDay(m.publishOn)} at midnight.`;
}

/** Why "Make draft slips" or "Recalculate all" left someone out. */
export const SKIP_REASON_TEXT: Record<PaySkipReason, string> = {
  NO_SALARY: 'no monthly salary entered now; their draft was kept as it was',
  NOT_EMPLOYED: 'not employed in this month any more; their draft was kept as it was',
  TOO_LARGE: 'the pay is above Rs. 100 crore; check the amounts',
  BELOW_ZERO: 'the deductions are now more than the pay; their draft was kept as it was',
  ERROR: 'could not be calculated; try again',
};

/** "30,000" -> 30000; empty -> null (no salary). Whole rupees, 0 to 1 crore. */
export function parseSalary(text: string): { ok: true; rupees: number | null } | { ok: false } {
  const clean = text.replace(/[\s,₹]/g, '');
  if (clean === '') return { ok: true, rupees: null };
  if (!/^\d+$/.test(clean)) return { ok: false };
  const rupees = Number(clean);
  return rupees <= SALARY_MAX ? { ok: true, rupees } : { ok: false };
}

export interface BreakdownRow {
  label: string;
  value: string;
  strong?: boolean;
}

/** The rows of a slip, the same order as the PDF. */
export function breakdownRows(slip: PaySlip): BreakdownRow[] {
  const d = slip.details;
  const rows: BreakdownRow[] = [];
  if (d.kind === 'SALARY') {
    const holidays =
      d.holidays > 0 ? `, minus ${d.holidays} ${d.holidays === 1 ? 'holiday' : 'holidays'}` : '';
    const share =
      d.expectedSec > 0 ? Math.min(100, Math.floor((d.workedSec / d.expectedSec) * 100)) : 0;
    rows.push(
      { label: 'Monthly salary', value: formatRupees(d.monthlySalary) },
      { label: `Working days (Mon-Sat${holidays})`, value: String(d.workingDays) },
      { label: 'Day rate (salary / working days)', value: formatRupeesExact(d.dayRate) },
      {
        label: `Employed ${formatDay(d.employedFrom)} to ${formatDay(d.employedTo)}`,
        value: `${d.employedDays} working ${d.employedDays === 1 ? 'day' : 'days'}`,
      },
      { label: 'Paid leave days', value: String(d.leaveDays) },
      {
        label: expectedHoursLabel(d.dayMinutes),
        value: `${formatHours(d.workedSec)} / ${formatHours(d.expectedSec)} (${share}%)`,
      },
      { label: `Paid leave (${d.leaveDays} × day rate)`, value: formatRupees(d.leavePay) },
      { label: 'Work pay (days × day rate × share of hours)', value: formatRupees(d.workPay) },
    );
    if (d.km !== null) {
      rows.push({
        label: `Travelling allowance (${d.km.toFixed(1)} km × ${formatRupeesExact((d.kmRatePaise ?? 0) / 100)})`,
        value: formatRupees(d.travelPay),
      });
    }
  } else {
    for (const t of d.tasks) {
      rows.push({
        label: `${t.title} (done ${formatDay(istDate(Date.parse(t.completedAt)))}, ${formatHours(Math.floor(t.trackedMs / 1000))})`,
        value: t.price === null ? 'No price set' : formatRupees(t.price),
      });
    }
    rows.push({
      label: `Tasks completed: ${d.tasks.length}`,
      value: formatRupees(d.tasksPay),
    });
  }
  for (const line of slip.lines) {
    rows.push({
      label: `${line.kind === 'BONUS' ? 'Bonus' : 'Deduction'}: ${line.label}`,
      value: line.kind === 'BONUS' ? formatRupees(line.amount) : `− ${formatRupees(line.amount)}`,
    });
  }
  rows.push({
    label: slip.kind === 'SALARY' ? 'Total salary' : 'Total',
    value: formatRupees(slip.total),
    strong: true,
  });
  return rows;
}

/** "3.50" -> 350 paise; up to 2 decimals, Rs. 0 to Rs. 1,000 a km. */
export function parseKmRate(text: string): { ok: true; paise: number } | { ok: false } {
  const clean = text.replace(/[\s₹]/g, '').replace(/^Rs\.?/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return { ok: false };
  const paise = Math.round(Number(clean) * 100);
  return paise <= KM_RATE_MAX_PAISE ? { ok: true, paise } : { ok: false };
}

/** 350 -> "3.50" (the rate field's text). */
export const kmRateText = (paise: number): string => (paise / 100).toFixed(2);
