// Phase 16: company holidays (owner page) and paid leave per employee (owner only). On these
// days there are no working-day rules; Phase 17 leaves holidays out of the working days and
// pays the leave days.
import type {
  Holiday,
  HolidayAddResult,
  HolidayBody,
  HolidayRenameBody,
  PaidLeaveAddResult,
  PaidLeaveList,
  PaidLeaveRangeBody,
  PaidLeaveSkipReason,
} from '@lk/shared';
import type { Holiday as HolidayRow } from '../generated/prisma/client';
import { dbDateToString, istDateString } from '../lib/clock';
import { conflict, notFound } from '../lib/errors';
import { isUniqueViolation } from '../repositories';
import type { ServiceContext } from './context';
import { daysBetween, isSunday } from './workday-rules';

const toHoliday = (row: HolidayRow): Holiday => ({
  id: row.id,
  day: dbDateToString(row.day),
  name: row.name,
});

const yearOf = (ctx: ServiceContext, year: number | undefined) =>
  year ?? Number(istDateString(ctx.clock()).slice(0, 4));

export async function listHolidays(ctx: ServiceContext, year?: number): Promise<Holiday[]> {
  const y = yearOf(ctx, year);
  const rows = await ctx.data.repos.holidays.listBetween(`${y}-01-01`, `${y}-12-31`);
  return rows.map(toHoliday);
}

/**
 * One holiday per date (409 HOLIDAY_EXISTS). Audited. The holiday replaces paid leave already on
 * that day (decided 2026-12-11), so Phase 17 counts the day once, as the holiday. Removing the
 * holiday later does not bring the leave back.
 */
export async function addHoliday(
  ctx: ServiceContext,
  ownerId: string,
  body: HolidayBody,
): Promise<HolidayAddResult> {
  const now = ctx.clock();
  try {
    const { row, removed } = await ctx.data.transaction(async (repos) => {
      const created = await repos.holidays.create({
        day: body.day,
        name: body.name,
        createdById: ownerId,
      });
      await repos.audit.record({
        actorUserId: ownerId,
        action: 'holiday.added',
        entity: 'holiday',
        entityId: created.id,
        meta: { day: body.day, name: body.name },
        at: now,
      });
      const userIds = await repos.paidLeaves.removeOnDay(body.day);
      for (const userId of userIds) {
        await repos.audit.record({
          actorUserId: ownerId,
          action: 'paid_leave.removed_for_holiday',
          entity: 'user',
          entityId: userId,
          meta: { day: body.day, holidayId: created.id },
          at: now,
        });
      }
      return { row: created, removed: userIds.length };
    });
    return { ...toHoliday(row), paidLeaveRemoved: removed };
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw conflict('There is already a holiday on that date.', 'HOLIDAY_EXISTS');
    }
    throw err;
  }
}

export async function renameHoliday(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: HolidayRenameBody,
): Promise<Holiday> {
  const now = ctx.clock();
  const row = await ctx.data.transaction(async (repos) => {
    const before = await repos.holidays.findById(id);
    if (!before) throw notFound('Holiday');
    const updated = await repos.holidays.rename(id, body.name);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'holiday.renamed',
      entity: 'holiday',
      entityId: id,
      meta: { day: dbDateToString(before.day), from: before.name, to: body.name },
      at: now,
    });
    return updated;
  });
  return toHoliday(row);
}

export async function removeHoliday(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<{ ok: true }> {
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    const before = await repos.holidays.findById(id);
    if (!before) throw notFound('Holiday');
    await repos.holidays.delete(id);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'holiday.removed',
      entity: 'holiday',
      entityId: id,
      meta: { day: dbDateToString(before.day), name: before.name },
      at: now,
    });
  });
  return { ok: true };
}

/** An employee who can have paid leave: not the owner (404), not a freelancer (409). */
async function leaveEmployee(ctx: ServiceContext, userId: string) {
  const user = await ctx.data.repos.users.findById(userId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  if (user.status !== 'ACTIVE') {
    throw conflict('This team member was removed. Bring them back first.', 'EMPLOYEE_NOT_ACTIVE');
  }
  if (user.workType === 'FREELANCER') {
    throw conflict('Freelancers have no paid leave.', 'NO_PAID_LEAVE_FOR_FREELANCERS');
  }
  return user;
}

export async function listPaidLeave(
  ctx: ServiceContext,
  userId: string,
  year?: number,
): Promise<PaidLeaveList> {
  const user = await ctx.data.repos.users.findById(userId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  const y = yearOf(ctx, year);
  const rows = await ctx.data.repos.paidLeaves.listBetween(userId, `${y}-01-01`, `${y}-12-31`);
  return { year: y, days: rows.map((r) => dbDateToString(r.day)) };
}

/**
 * Adds every working day from `from` to `to`: Sundays and company holidays are not working days
 * (Phase 17 pays Mon-Sat minus holidays), so they are skipped and listed. Audited.
 */
export async function addPaidLeave(
  ctx: ServiceContext,
  ownerId: string,
  userId: string,
  body: PaidLeaveRangeBody,
): Promise<PaidLeaveAddResult> {
  await leaveEmployee(ctx, userId);
  const now = ctx.clock();
  return ctx.data.transaction(async (repos) => {
    const holidays = new Set(
      (await repos.holidays.listBetween(body.from, body.to)).map((h) => dbDateToString(h.day)),
    );
    const already = new Set(
      (await repos.paidLeaves.listBetween(userId, body.from, body.to)).map((r) =>
        dbDateToString(r.day),
      ),
    );
    const added: string[] = [];
    const skipped: { day: string; reason: PaidLeaveSkipReason }[] = [];
    for (const day of daysBetween(body.from, body.to)) {
      if (isSunday(day)) skipped.push({ day, reason: 'SUNDAY' });
      else if (holidays.has(day)) skipped.push({ day, reason: 'HOLIDAY' });
      else if (already.has(day)) skipped.push({ day, reason: 'ALREADY' });
      else added.push(day);
    }
    await repos.paidLeaves.addMany(userId, added, ownerId);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'paid_leave.added',
      entity: 'user',
      entityId: userId,
      meta: { from: body.from, to: body.to, days: added },
      at: now,
    });
    return { added, skipped };
  });
}

export async function removePaidLeave(
  ctx: ServiceContext,
  ownerId: string,
  userId: string,
  day: string,
): Promise<{ ok: true }> {
  const user = await ctx.data.repos.users.findById(userId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    if ((await repos.paidLeaves.remove(userId, day)) === 0) throw notFound('Paid leave day');
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'paid_leave.removed',
      entity: 'user',
      entityId: userId,
      meta: { day },
      at: now,
    });
  });
  return { ok: true };
}
