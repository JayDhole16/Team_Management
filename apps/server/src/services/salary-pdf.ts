// Phase 17: the salary slip / statement PDF, made on the server with pdf-lib (approved
// 2026-12-09). Built from the stored slip (its snapshot), never stored itself. Standard Helvetica
// covers WinAnsi only: anything else (e.g. Devanagari in a name) becomes "?" instead of failing.
//
// 2026-12-16: laid out like a standard Indian payslip (the format the user supplied): company
// heading, "Payslip for the month of ...", a boxed details table, Earnings (Master / Actual) beside
// Deductions, totals, net pay in figures and in words, and "system generated" with the print date.
// Only data the app has is shown (no bank account, PAN or UAN: the app does not store them).
import { readFile } from 'node:fs/promises';
import { salaryPdfFileName, type PaySlip, type WorkType } from '@lk/shared';
import {
  PDFDocument,
  rgb,
  StandardFonts,
  type Color,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { istDateString } from '../lib/clock';

/** The Leaders Key logo (apps/server/assets), read once; null if the file is missing. */
let logoBytes: Promise<Uint8Array | null> | undefined;
function loadLogo(): Promise<Uint8Array | null> {
  logoBytes ??= readFile(new URL('../../assets/logo.png', import.meta.url)).then(
    (b) => new Uint8Array(b),
    () => null,
  );
  return logoBytes;
}

const COMPANY = 'Leaders Key';
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 36;
const RIGHT = A4[0] - MARGIN;
const ROW = 17;

const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.4, 0.4, 0.45);
const LINE_COLOUR = rgb(0.55, 0.55, 0.6);
const HEAD_FILL = rgb(0.93, 0.94, 0.98);
const BRAND = rgb(0.11, 0.31, 0.85); // the website's blue
const RED = rgb(0.75, 0.1, 0.1);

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
/** A table amount like the payslip format: "18,500.00". */
export const pdfAmount = (rupees: number): string => inr2.format(rupees);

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

/** "12 Oct 2026, 10:50 AM" in India time (the print date at the bottom). */
export const pdfPrintDate = (at: Date): string =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  })
    .format(at)
    .replace(/\b(am|pm)\b/, (m) => m.toUpperCase());

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const tens = TENS[Math.floor(n / 10)] ?? '';
  return n % 10 ? `${tens} ${ONES[n % 10]}` : tens;
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : '', rest ? belowHundred(rest) : '']
    .filter(Boolean)
    .join(' ');
}

/**
 * Whole rupees in words, Indian system (crore, lakh, thousand), as on the payslip:
 * 35000 -> "Rupees Thirty Five Thousand Only"; 0 -> "Rupees Zero Only".
 */
export function rupeesInWords(rupees: number): string {
  let n = Math.max(0, Math.floor(rupees));
  if (n === 0) return 'Rupees Zero Only';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  n %= 10_000_000;
  const lakh = Math.floor(n / 100_000);
  n %= 100_000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  // Above 99 crore the crore count itself is said in the same system ("One Hundred Crore").
  if (crore) parts.push(`${rupeesInWords(crore).replace(/^Rupees | Only$/g, '')} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (n) parts.push(belowThousand(n));
  return `Rupees ${parts.join(' ')} Only`;
}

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

export interface PayRow {
  label: string;
  /** The full-month amount ("Master"); null when it has none (allowance, bonus, task). */
  master: number | null;
  /** What is paid ("Actual"); null for a task with no price. */
  actual: number | null;
}

export interface SlipTables {
  earnings: PayRow[];
  deductions: { label: string; amount: number }[];
  totalMaster: number | null;
  totalEarnings: number;
  totalDeductions: number;
  /** The slip's stored total (earnings - deductions, never below 0). */
  netPay: number;
}

/**
 * The earnings and deductions columns (pure, for tests). Master = what full attendance in the
 * days employed would pay (day rate x days employed); Actual = what the slip pays.
 */
export function slipTables(slip: PaySlip): SlipTables {
  const d = slip.details;
  const earnings: PayRow[] = [];
  let totalMaster: number | null = null;
  if (d.kind === 'SALARY') {
    totalMaster = Math.round(d.dayRate * d.employedDays);
    const leaveMaster = d.leavePay;
    earnings.push({
      label: 'Salary for days worked',
      master: totalMaster - leaveMaster,
      actual: d.workPay,
    });
    earnings.push({
      label: `Paid leave (${d.leaveDays} day${d.leaveDays === 1 ? '' : 's'})`,
      master: leaveMaster,
      actual: d.leavePay,
    });
    if (d.km !== null) {
      earnings.push({ label: 'Travelling allowance', master: null, actual: d.travelPay });
    }
  } else {
    for (const t of d.tasks) {
      earnings.push({
        label: `${pdfDay(istDateString(new Date(t.completedAt)))} - ${t.title}`,
        master: null,
        actual: t.price,
      });
    }
  }
  for (const line of slip.lines) {
    if (line.kind === 'BONUS') {
      earnings.push({ label: `Bonus: ${line.label}`, master: null, actual: line.amount });
    }
  }
  const deductions = slip.lines
    .filter((l) => l.kind === 'DEDUCTION')
    .map((l) => ({ label: l.label, amount: l.amount }));
  return {
    earnings,
    deductions,
    totalMaster,
    totalEarnings: earnings.reduce((s, r) => s + (r.actual ?? 0), 0),
    totalDeductions: deductions.reduce((s, r) => s + r.amount, 0),
    netPay: slip.total,
  };
}

// Earnings | Master | Actual || Deductions | Actual
const COL = {
  earn: MARGIN,
  master: 270, // right edge of Master
  actual: 345, // right edge of Actual
  split: 352,
  ded: 358,
  dedActual: RIGHT,
};

class Page {
  page: PDFPage;
  y: number;
  private readonly charset: Set<number>;

  constructor(
    private readonly doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
    readonly italic: PDFFont,
  ) {
    this.page = doc.addPage(A4);
    this.y = A4[1] - MARGIN;
    this.charset = new Set(font.getCharacterSet());
  }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.y = A4[1] - MARGIN;
  }

  fits(height: number): boolean {
    return this.y - height >= MARGIN + 40;
  }

  /** Cuts text to fit `width` (with "..."). */
  fit(text: string, font: PDFFont, size: number, width: number): string {
    let t = pdfSafe(text, this.charset);
    if (font.widthOfTextAtSize(t, size) <= width) return t;
    while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
    return `${t}...`;
  }

  draw(
    text: string,
    x: number,
    y: number,
    opts: {
      size?: number;
      font?: PDFFont;
      color?: Color;
      width?: number;
      align?: 'left' | 'right' | 'center';
    } = {},
  ) {
    const size = opts.size ?? 9.5;
    const font = opts.font ?? this.font;
    const t = this.fit(text, font, size, opts.width ?? A4[0]);
    const w = font.widthOfTextAtSize(t, size);
    const left = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
    this.page.drawText(t, { x: left, y, size, font, color: opts.color ?? INK });
  }

  line(x1: number, y1: number, x2: number, y2: number, thickness = 0.7) {
    this.page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness,
      color: LINE_COLOUR,
    });
  }

  box(x: number, top: number, width: number, height: number, fill?: Color) {
    this.page.drawRectangle({
      x,
      y: top - height,
      width,
      height,
      borderColor: LINE_COLOUR,
      borderWidth: 0.7,
      ...(fill ? { color: fill } : {}),
    });
  }
}

function drawHeading(p: Page, slip: PaySlip, title: string, logo: PDFImage | null) {
  const top = p.y;
  if (logo) {
    // The company logo, as on the website.
    const height = 40;
    const width = (logo.width / logo.height) * height;
    p.page.drawImage(logo, { x: MARGIN, y: top - height + 6, width, height });
  } else {
    // No logo file: a blue square with "LK".
    p.page.drawRectangle({ x: MARGIN, y: top - 30, width: 30, height: 30, color: BRAND });
    p.draw('LK', MARGIN + 15, top - 20, {
      size: 12,
      font: p.bold,
      color: rgb(1, 1, 1),
      align: 'center',
    });
  }
  p.draw(COMPANY.toUpperCase(), A4[0] / 2, top - 16, { size: 16, font: p.bold, align: 'center' });
  p.draw('Workforce system', A4[0] / 2, top - 28, { size: 8.5, color: MUTED, align: 'center' });
  p.y = top - 50;
  p.draw(title, A4[0] / 2, p.y, { size: 12, font: p.bold, align: 'center' });
  p.y -= 14;
  if (slip.status === 'DRAFT') {
    p.draw('DRAFT - not final', A4[0] / 2, p.y, {
      size: 10,
      font: p.bold,
      color: RED,
      align: 'center',
    });
    p.y -= 14;
  }
  p.y -= 4;
}

/** Two columns of label / value pairs in one box, like the payslip's top table. */
function drawDetails(p: Page, left: [string, string][], right: [string, string][]) {
  const rows = Math.max(left.length, right.length);
  const height = rows * 15 + 8;
  const top = p.y;
  const mid = A4[0] / 2 + 20;
  p.box(MARGIN, top, RIGHT - MARGIN, height);
  p.line(mid, top, mid, top - height);
  const column = (pairs: [string, string][], x: number, labelWidth: number, valueRight: number) => {
    pairs.forEach(([label, value], i) => {
      const y = top - 15 - i * 15;
      p.draw(label, x + 6, y, { width: labelWidth - 8 });
      p.draw(value, x + labelWidth, y, { width: valueRight - x - labelWidth - 6, font: p.bold });
    });
  };
  column(left, MARGIN, 105, mid);
  column(right, mid, 112, RIGHT);
  p.y = top - height - 12;
}

function tableHeader(p: Page) {
  const top = p.y;
  p.box(MARGIN, top, RIGHT - MARGIN, ROW + 2, HEAD_FILL);
  const y = top - 12.5;
  p.draw('Earnings', (COL.earn + COL.master - 70) / 2, y, { font: p.bold, align: 'center' });
  p.draw('Master', COL.master - 4, y, { font: p.bold, align: 'right' });
  p.draw('Actual', COL.actual - 4, y, { font: p.bold, align: 'right' });
  p.draw('Deductions', (COL.ded + COL.dedActual - 60) / 2, y, { font: p.bold, align: 'center' });
  p.draw('Actual', COL.dedActual - 6, y, { font: p.bold, align: 'right' });
  p.line(COL.split, top, COL.split, top - ROW - 2);
  p.y = top - ROW - 2;
}

function drawTables(p: Page, t: SlipTables) {
  tableHeader(p);
  let blockTop = p.y;
  const closeBlock = () => {
    p.box(MARGIN, blockTop, RIGHT - MARGIN, blockTop - p.y);
    p.line(COL.split, blockTop, COL.split, p.y);
  };
  const rows = Math.max(t.earnings.length, t.deductions.length, 1);
  for (let i = 0; i < rows; i++) {
    if (!p.fits(ROW * 3)) {
      closeBlock();
      p.newPage();
      tableHeader(p);
      blockTop = p.y;
    }
    const y = p.y - 12;
    const e = t.earnings[i];
    if (e) {
      p.draw(e.label, COL.earn + 6, y, { width: COL.master - 70 - COL.earn - 8 });
      if (e.master !== null) p.draw(pdfAmount(e.master), COL.master - 4, y, { align: 'right' });
      p.draw(e.actual === null ? 'No price' : pdfAmount(e.actual), COL.actual - 4, y, {
        align: 'right',
        ...(e.actual === null ? { color: MUTED } : {}),
      });
    }
    const d = t.deductions[i];
    if (d) {
      p.draw(d.label, COL.ded + 6, y, { width: COL.dedActual - 70 - COL.ded });
      p.draw(pdfAmount(d.amount), COL.dedActual - 6, y, { align: 'right' });
    }
    p.y -= ROW;
  }
  closeBlock();
  // Totals row.
  const top = p.y;
  p.box(MARGIN, top, RIGHT - MARGIN, ROW + 2);
  p.line(COL.split, top, COL.split, top - ROW - 2);
  const y = top - 12.5;
  p.draw('Total Earnings: INR', COL.earn + 6, y, { font: p.bold });
  if (t.totalMaster !== null)
    p.draw(pdfAmount(t.totalMaster), COL.master - 4, y, { align: 'right' });
  p.draw(pdfAmount(t.totalEarnings), COL.actual - 4, y, { font: p.bold, align: 'right' });
  p.draw('Total Deductions: INR', COL.ded + 6, y, { font: p.bold });
  p.draw(pdfAmount(t.totalDeductions), COL.dedActual - 6, y, { font: p.bold, align: 'right' });
  p.y = top - ROW - 2 - 16;
}

/** The slip as a PDF (A4). A draft says so in red under the title. */
export async function renderSlipPdf(
  slip: PaySlip,
  generatedAt: Date,
  extra: { department?: string | null } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const salary = slip.details.kind === 'SALARY';
  doc.setTitle(`${salary ? 'Salary slip' : 'Monthly statement'} ${slip.month}`);
  doc.setAuthor(COMPANY);
  doc.setCreationDate(generatedAt);
  const p = new Page(
    doc,
    await doc.embedFont(StandardFonts.Helvetica),
    await doc.embedFont(StandardFonts.HelveticaBold),
    await doc.embedFont(StandardFonts.HelveticaOblique),
  );

  const logoPng = await loadLogo();
  drawHeading(
    p,
    slip,
    `${salary ? 'Payslip' : 'Statement'} for the month of ${pdfMonth(slip.month)}`,
    logoPng ? await doc.embedPng(logoPng) : null,
  );

  const d = slip.details;
  const left: [string, string][] = [
    ['Name:', slip.name],
    ['Designation:', slip.jobRole ?? '-'],
    ['Department:', extra.department ?? '-'],
    ['Work type:', WORK_TYPE[slip.workType]],
  ];
  const right: [string, string][] = [];
  if (d.kind === 'SALARY') {
    const perDay =
      d.dayMinutes % 60 === 0
        ? `${d.dayMinutes / 60} h`
        : `${Math.floor(d.dayMinutes / 60)} h ${d.dayMinutes % 60} min`;
    left.push(['Hours a day:', perDay]);
    left.push(['Monthly salary:', pdfRupees(d.monthlySalary)]);
    right.push(['Pay period:', `${pdfDay(d.employedFrom)} - ${pdfDay(d.employedTo)}`]);
    right.push([
      'Working days:',
      `${d.workingDays}${d.holidays > 0 ? ` (after ${d.holidays} holiday${d.holidays === 1 ? '' : 's'})` : ''}`,
    ]);
    right.push(['Days employed:', String(d.employedDays)]);
    right.push(['Paid leave days:', String(d.leaveDays)]);
    right.push(['Hours worked:', pdfHours(d.workedSec)]);
    right.push(['Hours expected:', pdfHours(d.expectedSec)]);
  } else {
    left.push(['Paid:', 'per task']);
    right.push(['Pay period:', pdfMonth(slip.month)]);
    right.push(['Tasks completed:', String(d.tasks.length)]);
    right.push([
      'Time on tasks:',
      pdfHours(Math.floor(d.tasks.reduce((s, t) => s + t.trackedMs, 0) / 1000)),
    ]);
  }
  drawDetails(p, left, right);

  const tables = slipTables(slip);
  drawTables(p, tables);

  if (!p.fits(70)) p.newPage();
  p.draw('Net Pay for the month:', MARGIN, p.y, { size: 10.5 });
  p.draw(pdfAmount(tables.netPay), MARGIN + 122, p.y, { size: 10.5, font: p.bold });
  p.y -= 15;
  p.draw(`(${rupeesInWords(tables.netPay)})`, MARGIN, p.y, { font: p.italic });
  p.y -= 20;

  // How the numbers were made (plain words, so the employee can check them).
  const notes: string[] = [];
  if (d.kind === 'SALARY') {
    notes.push(
      `Day rate ${pdfRupeesExact(d.dayRate)} = monthly salary ${pdfRupees(d.monthlySalary)} / ${d.workingDays} working days (Mon-Sat, holidays left out).`,
      'Salary for days worked = days worked x day rate x share of the expected hours worked (at most 100%).',
    );
    if (d.km !== null) {
      notes.push(
        `Travelling allowance = ${d.km.toFixed(1)} km x ${pdfRupeesExact((d.kmRatePaise ?? 0) / 100)} per km.`,
      );
    }
  } else if (d.tasks.some((t) => t.price === null)) {
    notes.push('A task with no price set counts as Rs. 0.');
  }
  if (tables.totalEarnings - tables.totalDeductions < 0) {
    notes.push('Deductions are more than the earnings, so the net pay is 0.');
  }
  for (const note of notes) {
    if (!p.fits(14)) p.newPage();
    p.draw(note, MARGIN, p.y, { size: 8.5, color: MUTED, width: RIGHT - MARGIN });
    p.y -= 12;
  }

  p.y -= 6;
  p.line(MARGIN, p.y, RIGHT, p.y, 0.5);
  p.y -= 12;
  p.draw(
    `This is a system generated ${salary ? 'payslip' : 'statement'} and does not require a signature`,
    A4[0] / 2,
    p.y,
    { size: 8.5, color: MUTED, align: 'center' },
  );
  // Print date at the bottom of every page.
  for (const page of doc.getPages()) {
    page.drawText(`Print Date: ${pdfPrintDate(generatedAt)}`, {
      x: MARGIN,
      y: MARGIN - 10,
      size: 8.5,
      font: p.font,
      color: MUTED,
    });
  }
  return doc.save();
}
