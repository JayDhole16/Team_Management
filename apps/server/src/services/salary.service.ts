// Phase 17: salary slips (Office and Field workers) and monthly statements (freelancers).
// Owner only, except an employee's own published slips (enforced by the routes and here).
// Amounts never go into logs or the audit log: audit rows say what changed, never how much.
import {
  PAY_LINES_MAX,
  PAY_TOTAL_MAX,
  PaySlipDetailsSchema,
  type EmployeeSalary,
  type EmployeeSalaryBody,
  type MySalaryEntry,
  type PayLineBody,
  type PayMonth,
  type PayMonthActionResult,
  type PaySkipReason,
  type PaySlip,
  type PaySlipDetails,
  type PaySlipSummary,
} from '@lk/shared';
import type { User } from '../generated/prisma/client';
import { dateOnlyToDb, dbDateToString, istDateString } from '../lib/clock';
import { AppError, conflict, notFound } from '../lib/errors';
import { isUniqueViolation, type Repos } from '../repositories';
import type { PaySlipRow } from '../repositories/salary.repository';
import type { ServiceContext } from './context';
import { planOf } from './schedule';
import { monthKmDays } from './field.service';
import { istDayRange, istMonthRange, istMonthString } from './hours';
import { monthDayTotals } from './report.service';
import {
  calculateSalary,
  calculateStatement,
  detailsPay,
  employedRange,
  monthBounds,
  salaryStepsDue,
  scheduleFor,
  shiftMonth,
  slipTotal,
} from './salary-calc';
import { renderSlipPdf, slipFileName } from './salary-pdf';
import { trackedForTasks } from './task-time.service';

const slipLocked = () =>
  conflict('This slip is published and locked. Unlock it first to change it.', 'SLIP_LOCKED');

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const tooLarge = () =>
  conflict('The total would be above Rs. 100 crore. Check the amounts.', 'TOTAL_TOO_LARGE');

/** The stored snapshot; a mismatch is a server error (logged with the slip id only). */
function detailsOf(row: { id: string; details: unknown }): PaySlipDetails {
  const parsed = PaySlipDetailsSchema.safeParse(row.details);
  if (!parsed.success)
    throw new Error(`pay slip ${row.id}: stored details do not match the schema`);
  return parsed.data;
}

function toPaySlip(row: PaySlipRow): PaySlip {
  return {
    id: row.id,
    userId: row.userId,
    name: row.user.name,
    jobRole: row.user.jobRole?.label ?? null,
    workType: row.user.workType,
    month: row.month,
    kind: row.kind,
    status: row.status,
    details: detailsOf(row),
    lines: row.lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      label: l.label,
      amount: l.amountRupees,
    })),
    total: row.totalRupees,
    calculatedAt: row.calculatedAt.toISOString(),
    publishedAt: iso(row.publishedAt),
    reopenedAt: iso(row.reopenedAt),
  };
}

function toSummary(row: PaySlipRow): PaySlipSummary {
  return {
    id: row.id,
    userId: row.userId,
    name: row.user.name,
    workType: row.user.workType,
    month: row.month,
    kind: row.kind,
    status: row.status,
    total: row.totalRupees,
    reopenedAt: iso(row.reopenedAt),
  };
}

async function employeeOr404(repos: Repos, userId: string) {
  const user = await repos.salaries.findEmployee(userId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  return user;
}

/** Slips are made only for months that are over (IST). */
function assertEnded(ctx: ServiceContext, month: string) {
  if (month >= istMonthString(ctx.clock())) {
    throw conflict('Slips can be made only after the month has ended.', 'MONTH_NOT_ENDED');
  }
}

// ---- Settings -------------------------------------------------------------------------------

export async function getEmployeeSalary(
  ctx: ServiceContext,
  userId: string,
): Promise<EmployeeSalary> {
  const user = await employeeOr404(ctx.data.repos, userId);
  return {
    userId,
    monthlySalary: user.salary?.monthlyRupees ?? null,
    kmRatePaise: user.salary?.kmRatePaise ?? null,
    updatedAt: iso(user.salary?.updatedAt ?? null),
  };
}

/**
 * Owner only. Freelancers are paid per task (409). A field worker's salary comes with their own
 * rate per km (decided 2026-12-11; 0 allowed); others have none. Audited without the amounts.
 */
export async function setEmployeeSalary(
  ctx: ServiceContext,
  ownerId: string,
  userId: string,
  body: EmployeeSalaryBody,
): Promise<EmployeeSalary> {
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    const user = await employeeOr404(repos, userId);
    if (user.workType === 'FREELANCER' && body.monthlySalary !== null) {
      throw conflict(
        'Freelancers are paid per task, not a monthly salary.',
        'FREELANCER_NO_SALARY',
      );
    }
    const rate = body.kmRatePaise ?? null;
    if (body.monthlySalary !== null && user.workType === 'FIELD' && rate === null) {
      throw conflict('Enter the travelling allowance per km too (0 if none).', 'KM_RATE_REQUIRED');
    }
    if (user.workType !== 'FIELD' && rate !== null) {
      throw conflict('A rate per km is only for field workers.', 'KM_RATE_FIELD_ONLY');
    }
    if (body.monthlySalary === null) await repos.salaries.remove(userId);
    else {
      await repos.salaries.upsert(
        userId,
        { monthlyRupees: body.monthlySalary, kmRatePaise: rate },
        ownerId,
      );
    }
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'salary.changed',
      entity: 'user',
      entityId: userId,
      // Never the amounts.
      meta: {
        hadSalary: user.salary !== null,
        hasSalary: body.monthlySalary !== null,
        hasKmRate: body.monthlySalary !== null && rate !== null,
      },
      at: now,
    });
  });
  return getEmployeeSalary(ctx, userId);
}

// ---- Calculation ------------------------------------------------------------------------------

type Employee = NonNullable<Awaited<ReturnType<Repos['salaries']['findEmployee']>>>;
type Computed = PaySlipDetails | 'NOT_EMPLOYED' | 'NO_SALARY' | 'TOO_LARGE';

/** The removal day (IST) while the employee is removed; a brought-back employee has none. */
const removedOn = (user: Employee) =>
  user.status === 'DEACTIVATED' && user.deactivatedAt ? istDateString(user.deactivatedAt) : null;

/** What the employee's slip or statement for `month` says now (inputs read from the database). */
async function compute(ctx: ServiceContext, user: Employee, month: string): Promise<Computed> {
  const { repos } = ctx.data;
  const now = ctx.clock();
  const joining = dbDateToString(user.joiningDate);
  const removed = removedOn(user);
  if (!employedRange(month, joining, removed)) return 'NOT_EMPLOYED';

  if (user.workType === 'FREELANCER') {
    const range = istMonthRange(month);
    const tasks = await repos.salaries.completedTasks(user.id, range.start, range.end);
    const tracked = await trackedForTasks(
      repos,
      tasks.map((t) => t.id),
      now,
      user.id,
    );
    const statement = calculateStatement(
      tasks.map((t) => ({
        taskId: t.id,
        title: t.title,
        completedAt: (t.completedAt ?? now).toISOString(),
        price: t.price,
        trackedMs: tracked(t.id),
      })),
    );
    return statement.tasksPay > PAY_TOTAL_MAX ? 'TOO_LARGE' : statement;
  }
  const field = user.workType === 'FIELD';
  // A field worker's pay terms are the salary and their own rate per km (someone switched to
  // Field later has no rate yet: listed under "No salary entered" until the owner adds it).
  if (!user.salary || (field && user.salary.kmRatePaise === null)) return 'NO_SALARY';
  const { first, last } = monthBounds(month);
  const [holidays, leaves, daily, kmDays] = await Promise.all([
    repos.holidays.listBetween(first, last),
    repos.paidLeaves.listBetween(user.id, first, last),
    monthDayTotals(ctx, user.id, month, now),
    field ? monthKmDays(repos, user.id, month) : Promise.resolve(null),
  ]);
  const details = calculateSalary({
    month,
    monthlySalary: user.salary.monthlyRupees,
    holidays: holidays.map((h) => dbDateToString(h.day)),
    joiningDate: joining,
    removedOn: removed,
    leaveDays: leaves.map((l) => dbDateToString(l.day)),
    dailyWorkedSec: daily,
    kmByDay: kmDays ? kmDays.map((d) => ({ date: d.date, km: d.km })) : null,
    kmRatePaise: field ? (user.salary.kmRatePaise ?? 0) : null,
    // A part-timer's own hours a day (2026-12-15); the setting when the slip is made or
    // recalculated, for the whole month.
    dayMinutes: planOf(user).targetMinutes,
  });
  if (!details) return 'NOT_EMPLOYED';
  return detailsPay(details) > PAY_TOTAL_MAX ? 'TOO_LARGE' : details;
}

/** Employees who worked for the company at some point in the month. */
async function employedIn(repos: Repos, month: string) {
  const { first, last } = monthBounds(month);
  return repos.salaries.listEmployedBetween(dateOnlyToDb(last), istDayRange(first).start);
}

type Skipped = PayMonthActionResult['skipped'][number];

/**
 * Makes the missing slips of the month. Never touches existing ones. One employee's error does
 * not stop the others: they are reported as skipped with reason ERROR (no details, no amounts).
 */
async function createMissing(
  ctx: ServiceContext,
  month: string,
): Promise<{ created: number; skipped: Skipped[] }> {
  const { repos } = ctx.data;
  const employees = await employedIn(repos, month);
  let created = 0;
  const skipped: Skipped[] = [];
  for (const user of employees) {
    try {
      if (await repos.paySlips.findFor(user.id, month)) continue;
      const details = await compute(ctx, user, month);
      if (details === 'TOO_LARGE') {
        skipped.push({ userId: user.id, name: user.name, reason: 'TOO_LARGE' });
        continue;
      }
      // NO_SALARY: listed as "No salary entered" on the Salary page.
      if (typeof details === 'string') continue;
      // Slips for months with data (2026-12-11): no statement when no task was completed.
      if (details.kind === 'STATEMENT' && details.tasks.length === 0) continue;
      try {
        await repos.paySlips.create({
          userId: user.id,
          month,
          kind: details.kind,
          details,
          totalRupees: slipTotal(details, []).total,
          calculatedAt: ctx.clock(),
        });
        created += 1;
      } catch (err) {
        // Made meanwhile by a parallel run: fine.
        if (!isUniqueViolation(err)) throw err;
      }
    } catch {
      skipped.push({ userId: user.id, name: user.name, reason: 'ERROR' });
    }
  }
  return { created, skipped };
}

type RecalcResult = 'OK' | Exclude<Computed, PaySlipDetails> | 'BELOW_ZERO';

/**
 * Recalculates one draft from the current data; the owner's lines stay. Refused (nothing
 * changes) when the deductions would now take the total below 0. Audited when `actorId` is given.
 */
async function recalcDraft(
  ctx: ServiceContext,
  slipId: string,
  actorId: string | null,
): Promise<RecalcResult> {
  const slip = await ctx.data.repos.paySlips.findById(slipId);
  if (!slip) throw notFound('Slip');
  if (slip.status !== 'DRAFT') throw slipLocked();
  const user = await ctx.data.repos.salaries.findEmployee(slip.userId);
  if (!user) throw notFound('Team member');
  const details = await compute(ctx, user, slip.month);
  if (typeof details === 'string') return details;
  return ctx.data.transaction(async (repos): Promise<RecalcResult> => {
    await repos.paySlips.lock(slipId);
    const lines = await repos.paySlips.linesOf(slipId);
    const { total, unclamped } = slipTotal(
      details,
      lines.map((l) => ({ kind: l.kind, amount: l.amountRupees })),
    );
    if (unclamped < 0) return 'BELOW_ZERO';
    if (total > PAY_TOTAL_MAX) return 'TOO_LARGE';
    const ok = await repos.paySlips.updateDraft(slipId, {
      kind: details.kind,
      details,
      totalRupees: total,
      calculatedAt: ctx.clock(),
    });
    if (!ok) throw slipLocked();
    if (actorId) {
      await repos.audit.record({
        actorUserId: actorId,
        action: 'pay_slip.recalculated',
        entity: 'pay_slip',
        entityId: slipId,
        meta: {},
        at: ctx.clock(),
      });
    }
    return 'OK';
  });
}

// ---- Owner: months ------------------------------------------------------------------------------

export async function payMonthOverview(ctx: ServiceContext, month: string): Promise<PayMonth> {
  const { repos } = ctx.data;
  const [slips, step, employees] = await Promise.all([
    repos.paySlips.listForMonth(month),
    repos.payMonths.find(month),
    employedIn(repos, month),
  ]);
  const withSlip = new Set(slips.map((s) => s.userId));
  return {
    month,
    ended: month < istMonthString(ctx.clock()),
    ...scheduleFor(month),
    draftedAt: iso(step?.draftedAt ?? null),
    publishedAt: iso(step?.publishedAt ?? null),
    slips: slips.map(toSummary),
    total: slips.reduce((s, r) => s + r.totalRupees, 0),
    noSalary: employees
      .filter(
        (u) =>
          u.workType !== 'FREELANCER' &&
          (!u.salary || (u.workType === 'FIELD' && u.salary.kmRatePaise === null)) &&
          !withSlip.has(u.id),
      )
      .map((u) => ({ userId: u.id, name: u.name, workType: u.workType })),
  };
}

/** "Make draft slips" (the owner, any month that has ended; also the job on the 1st). */
export async function makeDrafts(
  ctx: ServiceContext,
  actorId: string | null,
  month: string,
): Promise<PayMonthActionResult> {
  assertEnded(ctx, month);
  const { created, skipped } = await createMissing(ctx, month);
  await ctx.data.repos.audit.record({
    actorUserId: actorId,
    action: 'pay_month.drafted',
    entity: 'pay_month',
    entityId: null,
    meta: { month, created, skipped: skipped.length },
    at: ctx.clock(),
  });
  return { created, recalculated: 0, published: 0, skipped };
}

/** Recalculates every draft of the month and makes the missing slips. Published ones stay. */
export async function recalculateMonth(
  ctx: ServiceContext,
  ownerId: string,
  month: string,
): Promise<PayMonthActionResult> {
  assertEnded(ctx, month);
  let recalculated = 0;
  const skipped: Skipped[] = [];
  for (const draft of await ctx.data.repos.paySlips.listDrafts(month)) {
    let reason: PaySkipReason | null = null;
    try {
      const result = await recalcDraft(ctx, draft.id, null);
      if (result === 'OK') recalculated += 1;
      else reason = result;
    } catch (err) {
      // Published or deleted meanwhile: nothing to report.
      if (!(err instanceof AppError)) reason = 'ERROR';
    }
    // An out-of-date draft stays as it was: the owner sees the name and decides (fix or delete).
    if (reason) skipped.push({ userId: draft.userId, name: draft.user.name, reason });
  }
  const made = await createMissing(ctx, month);
  skipped.push(...made.skipped);
  await ctx.data.repos.audit.record({
    actorUserId: ownerId,
    action: 'pay_month.recalculated',
    entity: 'pay_month',
    meta: { month, created: made.created, recalculated, skipped: skipped.length },
    at: ctx.clock(),
  });
  return { created: made.created, recalculated, published: 0, skipped };
}

/** Publishes every draft of the month (inside a transaction); returns who to notify. */
async function publishDrafts(repos: Repos, month: string, at: Date) {
  const published: string[] = [];
  // A slip the owner unlocked to correct is published again only by its own Publish button.
  for (const draft of await repos.paySlips.listNewDrafts(month)) {
    if (await repos.paySlips.publish(draft.id, at)) published.push(draft.userId);
  }
  return published;
}

function announce(ctx: ServiceContext, userIds: readonly string[], month: string) {
  for (const userId of userIds) ctx.bus.emit('salary:published', { userId, month });
}

/** The owner's "Publish all drafts" (any time after the month ended; the job does it on the 12th). */
export async function publishMonth(
  ctx: ServiceContext,
  ownerId: string,
  month: string,
): Promise<PayMonthActionResult> {
  assertEnded(ctx, month);
  const now = ctx.clock();
  const userIds = await ctx.data.transaction(async (repos) => {
    const published = await publishDrafts(repos, month, now);
    // After the 1st's drafts, the 12th's automatic step has nothing left to do. Before them it
    // must still run (the drafts the 1st makes would otherwise never be published).
    if ((await repos.payMonths.find(month))?.draftedAt) {
      await repos.payMonths.claim(month, 'publishedAt', now);
    }
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'pay_month.published',
      entity: 'pay_month',
      meta: { month, published: published.length },
      at: now,
    });
    return published;
  });
  announce(ctx, userIds, month);
  return { created: 0, recalculated: 0, published: userIds.length, skipped: [] };
}

/**
 * The salary job (every minute): for last month, drafts from 00:00 IST on the 1st and
 * publishing from 00:00 IST on the 12th, each once (pay_months). Safe to run twice or in
 * parallel: slips are unique per employee and month, and each step is claimed in the database.
 */
export async function runSalarySchedule(
  ctx: ServiceContext,
): Promise<{ month: string; created: number; published: number; failed: string[] }> {
  const now = ctx.clock();
  const month = shiftMonth(istMonthString(now), -1);
  const due = salaryStepsDue(now, await ctx.data.repos.payMonths.find(month));
  let created = 0;
  let failed: string[] = [];
  if (due.draft) {
    const made = await createMissing(ctx, month);
    created = made.created;
    failed = made.skipped.filter((s) => s.reason === 'ERROR').map((s) => s.userId);
    // With a failure the step stays open, so the next run tries those employees again.
    if (failed.length === 0 && (await ctx.data.repos.payMonths.claim(month, 'draftedAt', now))) {
      await ctx.data.repos.audit.record({
        actorUserId: null,
        action: 'pay_month.drafted',
        entity: 'pay_month',
        meta: { month, created, automatic: true },
        at: now,
      });
    }
  }
  let userIds: string[] = [];
  if (due.publish) {
    userIds = await ctx.data.transaction(async (repos) => {
      if (!(await repos.payMonths.claim(month, 'publishedAt', now))) return [];
      const published = await publishDrafts(repos, month, now);
      await repos.audit.record({
        actorUserId: null,
        action: 'pay_month.published',
        entity: 'pay_month',
        meta: { month, published: published.length, automatic: true },
        at: now,
      });
      return published;
    });
    announce(ctx, userIds, month);
  }
  return { month, created, published: userIds.length, failed };
}

// ---- Owner: one slip ----------------------------------------------------------------------------

async function slipOr404(repos: Repos, id: string): Promise<PaySlipRow> {
  const slip = await repos.paySlips.findById(id);
  if (!slip) throw notFound('Slip');
  return slip;
}

export async function getSlip(ctx: ServiceContext, id: string): Promise<PaySlip> {
  return toPaySlip(await slipOr404(ctx.data.repos, id));
}

export async function listEmployeeSlips(
  ctx: ServiceContext,
  userId: string,
): Promise<PaySlipSummary[]> {
  await employeeOr404(ctx.data.repos, userId);
  return (await ctx.data.repos.paySlips.listForUser(userId)).map(toSummary);
}

export async function recalculateSlip(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<PaySlip> {
  const result = await recalcDraft(ctx, id, ownerId);
  if (result === 'BELOW_ZERO') {
    throw conflict(
      'The new pay is less than the deductions on this slip. Remove a deduction first.',
      'TOTAL_BELOW_ZERO',
    );
  }
  if (result === 'NO_SALARY') {
    throw conflict(
      'Enter the monthly salary (for a field worker also the rate per km) on the Team member page first.',
      'NO_SALARY',
    );
  }
  if (result === 'NOT_EMPLOYED') {
    throw conflict('This person did not work for the company in that month.', 'NOT_EMPLOYED');
  }
  if (result === 'TOO_LARGE') throw tooLarge();
  return getSlip(ctx, id);
}

/** A bonus or deduction line, on a draft only. A deduction may not take the total below 0. */
export async function addPayLine(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: PayLineBody,
): Promise<PaySlip> {
  await ctx.data.transaction(async (repos) => {
    await repos.paySlips.lock(id);
    const slip = await slipOr404(repos, id);
    if (slip.status !== 'DRAFT') throw slipLocked();
    if (slip.lines.length >= PAY_LINES_MAX) {
      throw conflict(`At most ${PAY_LINES_MAX} lines on one slip.`, 'TOO_MANY_LINES');
    }
    const lines = [
      ...slip.lines.map((l) => ({ kind: l.kind, amount: l.amountRupees })),
      { kind: body.kind, amount: body.amount },
    ];
    const { total, unclamped } = slipTotal(detailsOf(slip), lines);
    if (unclamped < 0) {
      throw conflict('The deductions would take the total below Rs. 0.', 'TOTAL_BELOW_ZERO');
    }
    if (total > PAY_TOTAL_MAX) throw tooLarge();
    await repos.paySlips.addLine({
      slipId: id,
      kind: body.kind,
      label: body.label,
      amountRupees: body.amount,
      createdById: ownerId,
    });
    await repos.paySlips.updateDraft(id, { totalRupees: total });
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'pay_slip.line_added',
      entity: 'pay_slip',
      entityId: id,
      meta: { kind: body.kind }, // never the amount
      at: ctx.clock(),
    });
  });
  return getSlip(ctx, id);
}

export async function removePayLine(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  lineId: string,
): Promise<PaySlip> {
  await ctx.data.transaction(async (repos) => {
    await repos.paySlips.lock(id);
    const slip = await slipOr404(repos, id);
    if (slip.status !== 'DRAFT') throw slipLocked();
    const line = slip.lines.find((l) => l.id === lineId);
    if (!line) throw notFound('Line');
    const rest = slip.lines
      .filter((l) => l.id !== lineId)
      .map((l) => ({ kind: l.kind, amount: l.amountRupees }));
    const { total, unclamped } = slipTotal(detailsOf(slip), rest);
    if (unclamped < 0) {
      throw conflict(
        'Without this line the deductions would take the total below Rs. 0. Remove a deduction first.',
        'TOTAL_BELOW_ZERO',
      );
    }
    if (total > PAY_TOTAL_MAX) throw tooLarge();
    await repos.paySlips.removeLine(lineId);
    await repos.paySlips.updateDraft(id, { totalRupees: total });
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'pay_slip.line_removed',
      entity: 'pay_slip',
      entityId: id,
      meta: { kind: line.kind },
      at: ctx.clock(),
    });
  });
  return getSlip(ctx, id);
}

/** A draft can be deleted ("Recalculate all" makes it again while the person is eligible). */
export async function deleteDraftSlip(ctx: ServiceContext, ownerId: string, id: string) {
  await ctx.data.transaction(async (repos) => {
    await repos.paySlips.lock(id);
    const slip = await slipOr404(repos, id);
    if (slip.status !== 'DRAFT' || slip.firstPublishedAt !== null) {
      throw conflict(
        'A slip that was published once cannot be deleted; correct it instead.',
        'SLIP_LOCKED',
      );
    }
    await repos.paySlips.deleteDraft(id);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'pay_slip.deleted',
      entity: 'pay_slip',
      entityId: id,
      meta: { month: slip.month, userId: slip.userId },
      at: ctx.clock(),
    });
  });
  return { ok: true as const };
}

export async function publishSlip(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<PaySlip> {
  const now = ctx.clock();
  const slip = await ctx.data.transaction(async (repos) => {
    await repos.paySlips.lock(id);
    const row = await slipOr404(repos, id);
    if (row.status !== 'DRAFT')
      throw conflict('This slip is already published.', 'ALREADY_PUBLISHED');
    await repos.paySlips.publish(id, now);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'pay_slip.published',
      entity: 'pay_slip',
      entityId: id,
      meta: { month: row.month, again: row.firstPublishedAt !== null },
      at: now,
    });
    return row;
  });
  announce(ctx, [slip.userId], slip.month);
  return getSlip(ctx, id);
}

/**
 * The owner reopens a published slip to correct it (decided 2026-12-11). Until it is published
 * again the employee sees "being corrected" without amounts or the PDF. Audited.
 */
export async function unlockSlip(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<PaySlip> {
  const now = ctx.clock();
  const slip = await ctx.data.transaction(async (repos) => {
    await repos.paySlips.lock(id);
    const row = await slipOr404(repos, id);
    if (row.status !== 'PUBLISHED') throw conflict('This slip is not published.', 'NOT_PUBLISHED');
    await repos.paySlips.unlock(id, now);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'pay_slip.unlocked',
      entity: 'pay_slip',
      entityId: id,
      meta: { month: row.month },
      at: now,
    });
    return row;
  });
  // An open My salary page stops showing the old amounts.
  ctx.bus.emit('salary:changed', { userId: slip.userId, month: slip.month });
  return getSlip(ctx, id);
}

/** The PDF with the employee's department (read now: the slip itself does not store it). */
async function pdfOf(ctx: ServiceContext, slip: PaySlip) {
  const department = await ctx.data.repos.users.departmentNameOf(slip.userId);
  return {
    bytes: await renderSlipPdf(slip, ctx.clock(), { department }),
    fileName: slipFileName(slip),
  };
}

export async function slipPdf(ctx: ServiceContext, id: string) {
  const slip = await getSlip(ctx, id);
  return pdfOf(ctx, slip);
}

// ---- Employee: My salary ------------------------------------------------------------------------

export async function mySalary(ctx: ServiceContext, user: User): Promise<MySalaryEntry[]> {
  const rows = await ctx.data.repos.paySlips.listVisibleToEmployee(user.id);
  return rows.map((r) => {
    const correcting = r.status !== 'PUBLISHED';
    return {
      id: r.id,
      month: r.month,
      kind: r.kind,
      correcting,
      total: correcting ? null : r.totalRupees,
      publishedAt: correcting ? null : iso(r.publishedAt),
    };
  });
}

/** Their own published slip only: anyone else's, a draft or one being corrected is 404. */
async function myPublished(ctx: ServiceContext, user: User, id: string): Promise<PaySlip> {
  const row = await ctx.data.repos.paySlips.findById(id);
  if (!row || row.userId !== user.id || row.status !== 'PUBLISHED') throw notFound('Slip');
  return toPaySlip(row);
}

export const mySalarySlip = myPublished;

export async function mySalaryPdf(ctx: ServiceContext, user: User, id: string) {
  const slip = await myPublished(ctx, user, id);
  return pdfOf(ctx, slip);
}
