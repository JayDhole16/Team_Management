// Phase 17: the salary slip / statement PDF, made on the server with pdf-lib (approved
// 2026-12-09). Built from the stored slip (its snapshot), never stored itself. Standard Helvetica
// covers WinAnsi only: anything else (e.g. Devanagari in a name) becomes "?" instead of failing.
import { expectedHoursLabel, salaryPdfFileName, type PaySlip, type WorkType } from '@lk/shared';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { istDateString } from '../lib/clock';

const COMPANY = 'Leaders Key';
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 50;
const LINE = 18;

const WORK_TYPE: Record<WorkType, string> = {
  OFFICE: 'Office worker',
  FIELD: 'Field worker',
  FREELANCER: 'Freelancer',
};

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole rupees with Indian grouping: "Rs. 1,23,456" (the PDF font has no ₹ sign). */
export const pdfRupees = (rupees: number): string => `Rs. ${inr.format(rupees)}`;
/** With paise: "Rs. 1,000.50". */
export const pdfRupeesExact = (rupees: number): string => `Rs. ${inr2.format(rupees)}`;

/** YYYY-MM-DD -> "1 Feb 2027". */
export const pdfDay = (day: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00.000Z`));

/** YYYY-MM -> "February 2027". */
export const pdfMonth = (month: string): string =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00.000Z`),
  );

export const pdfHours = (sec: number): string =>
  `${Math.floor(sec / 3600)} h ${Math.floor((sec % 3600) / 60)} min`;

/** Keeps only characters the font can draw; the rest become "?" (line breaks become spaces). */
export function pdfSafe(text: string, charset: ReadonlySet<number>): string {
  let out = '';
  for (const ch of text.replace(/\s+/g, ' ')) {
    const code = ch.codePointAt(0) ?? 63;
    out += charset.has(code) ? ch : '?';
  }
  return out;
}

/** The download name: ASCII only (shared with the web). */
export const slipFileName = salaryPdfFileName;

class Writer {
  private page: PDFPage;
  private y: number;
  private readonly charset: Set<number>;

  constructor(
    private readonly doc: PDFDocument,
    private readonly font: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.page = doc.addPage(A4);
    this.y = A4[1] - MARGIN;
    this.charset = new Set(font.getCharacterSet());
  }

  private room(height: number) {
    if (this.y - height < MARGIN) {
      this.page = this.doc.addPage(A4);
      this.y = A4[1] - MARGIN;
    }
  }

  /** Cuts text to fit `width` (with "..."). */
  private fit(text: string, font: PDFFont, size: number, width: number): string {
    let t = pdfSafe(text, this.charset);
    if (font.widthOfTextAtSize(t, size) <= width) return t;
    while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
    return `${t}...`;
  }

  text(text: string, opts: { size?: number; bold?: boolean; color?: [number, number, number] }) {
    const size = opts.size ?? 11;
    const font = opts.bold ? this.bold : this.font;
    this.room(size + 6);
    this.page.drawText(this.fit(text, font, size, A4[0] - 2 * MARGIN), {
      x: MARGIN,
      y: this.y - size,
      size,
      font,
      color: rgb(...(opts.color ?? [0.1, 0.1, 0.1])),
    });
    this.y -= size + 8;
  }

  /** A label on the left, a value right-aligned. */
  row(label: string, value: string, opts: { bold?: boolean } = {}) {
    const size = 11;
    const font = opts.bold ? this.bold : this.font;
    this.room(LINE);
    const right = A4[0] - MARGIN;
    const v = this.fit(value, font, size, 180);
    const vw = font.widthOfTextAtSize(v, size);
    this.page.drawText(this.fit(label, font, size, right - MARGIN - vw - 16), {
      x: MARGIN,
      y: this.y - size,
      size,
      font,
    });
    this.page.drawText(v, { x: right - vw, y: this.y - size, size, font });
    this.y -= LINE;
  }

  rule() {
    this.room(10);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y - 3 },
      end: { x: A4[0] - MARGIN, y: this.y - 3 },
      thickness: 0.7,
      color: rgb(0.6, 0.6, 0.6),
    });
    this.y -= 12;
  }

  gap(h = 8) {
    this.y -= h;
  }
}

/** The slip as a PDF (A4). A draft says so in red at the top. */
export async function renderSlipPdf(slip: PaySlip, generatedAt: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const salary = slip.details.kind === 'SALARY';
  doc.setTitle(`${salary ? 'Salary slip' : 'Monthly statement'} ${slip.month}`);
  doc.setAuthor(COMPANY);
  doc.setCreationDate(generatedAt);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, font, bold);

  w.text(COMPANY, { size: 20, bold: true });
  w.text(`${salary ? 'Salary slip' : 'Monthly statement'} - ${pdfMonth(slip.month)}`, {
    size: 14,
    bold: true,
  });
  if (slip.status === 'DRAFT') {
    w.text('DRAFT - not final', { size: 11, bold: true, color: [0.75, 0.1, 0.1] });
  }
  w.gap();
  w.row('Name', slip.name);
  if (slip.jobRole) w.row('Job role', slip.jobRole);
  w.row('Work type', WORK_TYPE[slip.workType]);
  w.row('Month', pdfMonth(slip.month));
  w.rule();

  const d = slip.details;
  if (d.kind === 'SALARY') {
    w.row('Monthly salary', pdfRupees(d.monthlySalary));
    w.row(
      `Working days (Mon-Sat${d.holidays > 0 ? `, minus ${d.holidays} holiday${d.holidays === 1 ? '' : 's'}` : ''})`,
      String(d.workingDays),
    );
    w.row('Day rate (salary / working days)', pdfRupeesExact(d.dayRate));
    w.row(
      `Employed ${pdfDay(d.employedFrom)} to ${pdfDay(d.employedTo)}`,
      `${d.employedDays} days`,
    );
    w.row('Paid leave days', String(d.leaveDays));
    w.row(
      expectedHoursLabel(d.dayMinutes),
      `${pdfHours(d.workedSec)} / ${pdfHours(d.expectedSec)}`,
    );
    w.rule();
    w.row(`Paid leave (${d.leaveDays} x day rate)`, pdfRupees(d.leavePay));
    w.row('Work pay (days x day rate x share of hours, at most 100%)', pdfRupees(d.workPay));
    if (d.km !== null) {
      w.row(
        `Travelling allowance (${d.km.toFixed(1)} km x ${pdfRupeesExact((d.kmRatePaise ?? 0) / 100)})`,
        pdfRupees(d.travelPay),
      );
    }
  } else {
    if (d.tasks.length === 0) w.text('No tasks completed this month.', { size: 11 });
    for (const t of d.tasks) {
      w.row(
        `${pdfDay(istDateString(new Date(t.completedAt)))} - ${t.title} (${pdfHours(Math.floor(t.trackedMs / 1000))})`,
        t.price === null ? 'No price set' : pdfRupees(t.price),
      );
    }
    w.rule();
    w.row(`Tasks completed: ${d.tasks.length}`, pdfRupees(d.tasksPay));
  }
  for (const line of slip.lines) {
    w.row(
      `${line.kind === 'BONUS' ? 'Bonus' : 'Deduction'}: ${line.label}`,
      line.kind === 'BONUS' ? pdfRupees(line.amount) : `- ${pdfRupees(line.amount)}`,
    );
  }
  w.rule();
  w.row(salary ? 'Total salary' : 'Total', pdfRupees(slip.total), { bold: true });
  w.gap(24);
  w.text(`Made by the Leaders Key workforce system on ${pdfDay(istDateString(generatedAt))}.`, {
    size: 9,
    color: [0.4, 0.4, 0.4],
  });
  return doc.save();
}
