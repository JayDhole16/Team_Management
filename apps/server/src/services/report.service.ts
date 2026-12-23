import type { DayInfo, HoursQuery, MonthHours, TodayHours, TodayHoursQuery } from '@lk/shared';
import type { User } from '../generated/prisma/client';
import { badRequest, forbidden, notFound } from '../lib/errors';
import type { ServiceContext } from './context';
import { deriveDayStatus } from './day-status';
import {
  dailyTotals,
  istDayRange,
  istMonthRange,
  istMonthString,
  monthTotals,
  todayTotals,
  type HoursInput,
} from './hours';
import { toWorkSession } from './mappers';

/**
 * Owner: any employee (userId required). Employee: themselves, and (Phase 13) a sub-admin also
 * the active employees of their departments; anyone else is 404 for a sub-admin and 403 for
 * other employees. Enforced here, on the server, not just in the UI.
 */
async function resolveTarget(
  ctx: ServiceContext,
  viewer: User,
  userId: string | undefined,
): Promise<string> {
  if (viewer.role === 'EMPLOYEE') {
    if (userId === undefined || userId === viewer.id) return viewer.id;
    const managed = await ctx.data.repos.departments.managedBy(viewer.id);
    if (managed.length === 0) throw forbidden();
    const ids = managed.map((m) => m.department.id);
    if (!(await ctx.data.repos.users.findTeamMember(ids, userId))) throw notFound('Team member');
    return userId;
  }
  if (!userId) throw badRequest('userId is required', 'USER_ID_REQUIRED');
  const user = await ctx.data.repos.users.findById(userId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  return userId;
}

async function loadMonth(ctx: ServiceContext, userId: string, month: string, now: Date) {
  return loadRange(ctx, userId, istMonthRange(month), now);
}

/** The sessions overlapping `range`, with all their heartbeats and gaps. */
async function loadRange(
  ctx: ServiceContext,
  userId: string,
  range: { start: Date; end: Date },
  now: Date,
) {
  const repos = ctx.data.repos;
  const sessions = await repos.sessions.listOverlapping(userId, range.start, range.end);
  const ids = sessions.map((s) => s.id);
  const [heartbeats, gaps] = await Promise.all([
    repos.heartbeats.listForSessions(ids),
    repos.sessionGaps.listForSessions(ids),
  ]);
  const input: HoursInput = {
    sessions,
    heartbeats,
    gaps,
    now,
    idleCapSec: ctx.env.SESSION_AUTOCLOSE_AFTER_SEC,
  };
  return { sessions, input };
}

/**
 * Phase 16: counted work time on one IST day (the same numbers as the month report, from
 * services/hours.ts), with the sessions that touched the day. Reads only that day's sessions and
 * their heartbeats (the working-day job calls it every 30 s).
 */
export async function countedOnDay(ctx: ServiceContext, userId: string, day: string, now: Date) {
  const { sessions, input } = await loadRange(ctx, userId, istDayRange(day), now);
  const total = dailyTotals(day.slice(0, 7), input).find((d) => d.date === day);
  return { countedMs: (total?.workedSec ?? 0) * 1000, sessions };
}

/**
 * Phase 17: counted time per IST day of a month (the same numbers as the month report, from
 * services/hours.ts), for the salary slip.
 */
export async function monthDayTotals(
  ctx: ServiceContext,
  userId: string,
  month: string,
  now: Date,
): Promise<{ date: string; workedSec: number }[]> {
  const { input } = await loadMonth(ctx, userId, month, now);
  return dailyTotals(month, input).map((d) => ({ date: d.date, workedSec: d.workedSec }));
}

/** O-5 / E-5: month total, per-day breakdown and sessions. */
export async function monthHours(
  ctx: ServiceContext,
  viewer: User,
  query: HoursQuery,
): Promise<MonthHours> {
  const now = ctx.clock();
  const userId = await resolveTarget(ctx, viewer, query.userId);
  const month = query.month ?? istMonthString(now);
  const { sessions, input } = await loadMonth(ctx, userId, month, now);
  const totals = monthTotals(month, input);
  const rows = new Map(sessions.map((s) => [s.id, s]));
  return {
    userId,
    month,
    totalSec: totals.totalSec,
    idleSec: totals.idleSec,
    workDays: totals.workDays,
    days: totals.days,
    sessions: totals.sessions.flatMap(({ session, workedSec, idleSec, gaps }) => {
      const row = rows.get(session.id);
      if (!row) return [];
      return [
        {
          ...toWorkSession(row),
          workedSec,
          idleSec,
          gaps: gaps.map((g) => ({ from: g.fromAt.toISOString(), to: g.toAt.toISOString() })),
        },
      ];
    }),
  };
}

/**
 * Today's totals, the open session and the Start day / End day state of one employee. Used by
 * the reports, the desktop agent's config and End day.
 */
export async function loadToday(ctx: ServiceContext, userId: string, now: Date) {
  const { sessions, input } = await loadMonth(ctx, userId, istMonthString(now), now);
  const totals = todayTotals(input);
  const mark = await ctx.data.repos.dayEnds.findForDay(userId, totals.date);
  const open = sessions.find((s) => s.endedAt === null) ?? null;
  const status = deriveDayStatus({ now, sessions, dayEndedAt: mark?.endedAt ?? null });
  const day: DayInfo = {
    status,
    endedAt: status === 'ENDED' && mark ? mark.endedAt.toISOString() : null,
    todaySec: totals.todaySec,
  };
  return { totals, openSession: open ? toWorkSession(open) : null, day };
}

/** Today and this month (IST), plus the open session for the timer and the day state. */
export async function todayHours(
  ctx: ServiceContext,
  viewer: User,
  query: TodayHoursQuery,
): Promise<TodayHours> {
  const now = ctx.clock();
  const userId = await resolveTarget(ctx, viewer, query.userId);
  const { totals, openSession, day } = await loadToday(ctx, userId, now);
  return { userId, ...totals, openSession, day, serverTime: now.toISOString() };
}
