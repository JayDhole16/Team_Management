import type { AwayReason, BreakKind, BreakRequestStatus, Prisma } from '../generated/prisma/client';
import { dateOnlyToDb } from '../lib/clock';
import type { Db } from './index';

/** Phase 16: breaks, extra-break requests and the once-a-day marks. `day` is YYYY-MM-DD (IST). */
export function createWorkBreakRepository(db: Db) {
  return {
    // Not findUnique: `userId` is unique only among open breaks (partial index).
    findOpen: (userId: string) => db.workBreak.findFirst({ where: { userId, endedAt: null } }),

    listForDay: (userId: string, day: string) =>
      db.workBreak.findMany({
        where: { userId, day: dateOnlyToDb(day) },
        orderBy: { startedAt: 'asc' },
      }),

    create: (data: {
      userId: string;
      day: string;
      kind: BreakKind;
      plannedMin: number | null;
      startedAt: Date;
      awayReason?: AwayReason | null;
    }) => db.workBreak.create({ data: { ...data, day: dateOnlyToDb(data.day) } }),

    /** The break the auto-close started for a silent agent at `startedAt` (2026-12-11). */
    findSilentAt: (userId: string, startedAt: Date) =>
      db.workBreak.findFirst({ where: { userId, awayReason: 'AGENT_SILENT', startedAt } }),

    /** Its agent was only offline and its saved heartbeats reopened the session. */
    delete: (id: string) => db.workBreak.delete({ where: { id } }),

    /** Its session was extended by saved heartbeats: the break starts later. */
    findById: (id: string) => db.workBreak.findUnique({ where: { id } }),

    /**
     * Its session was extended by saved heartbeats: the break starts later, and its reminder and
     * overrun are due again from the new start (code review 2026-12-11).
     */
    moveStart: (id: string, startedAt: Date) =>
      db.workBreak.update({
        where: { id },
        data: { startedAt, remindedAt: null, overrunAlertedAt: null, overrunAlertId: null },
      }),

    /** A leaving break whose approved request closed meanwhile: a plain Away break instead. */
    replan: (id: string, kind: BreakKind, plannedMin: number) =>
      db.workBreak.update({ where: { id }, data: { kind, plannedMin } }),

    linkOverrunAlert: (id: string, overrunAlertId: string) =>
      db.workBreak.update({ where: { id }, data: { overrunAlertId } }),

    /** Ends the break if it is still running. Returns rows changed. */
    async closeIfOpen(id: string, endedAt: Date): Promise<number> {
      const { count } = await db.workBreak.updateMany({
        where: { id, endedAt: null },
        data: { endedAt },
      });
      return count;
    },

    /** Every running break (the working-day job). */
    listOpen: () => db.workBreak.findMany({ where: { endedAt: null } }),

    /** Guarded, so the reminder is sent once even with two servers or a slow job. */
    async markReminded(id: string, at: Date): Promise<boolean> {
      const { count } = await db.workBreak.updateMany({
        where: { id, endedAt: null, remindedAt: null },
        data: { remindedAt: at },
      });
      return count > 0;
    },

    async markOverrunAlerted(id: string, at: Date): Promise<boolean> {
      const { count } = await db.workBreak.updateMany({
        where: { id, endedAt: null, overrunAlertedAt: null },
        data: { overrunAlertedAt: at },
      });
      return count > 0;
    },
  };
}

export const OPEN_REQUEST_STATUSES: BreakRequestStatus[] = ['PENDING', 'APPROVED'];

export function createBreakRequestRepository(db: Db) {
  return {
    findById: (id: string) => db.breakRequest.findUnique({ where: { id } }),

    /** The user's waiting or approved (not yet used) request. */
    findOpen: (userId: string) =>
      db.breakRequest.findFirst({ where: { userId, status: { in: OPEN_REQUEST_STATUSES } } }),

    listForDay: (userId: string, day: string) =>
      db.breakRequest.findMany({
        where: { userId, day: dateOnlyToDb(day) },
        orderBy: { requestedAt: 'asc' },
      }),

    countForDay: (userId: string, day: string) =>
      db.breakRequest.count({ where: { userId, day: dateOnlyToDb(day) } }),

    create: (data: { userId: string; day: string; minutes: number; requestedAt: Date }) =>
      db.breakRequest.create({ data: { ...data, day: dateOnlyToDb(data.day) } }),

    linkAlert: (id: string, alertId: string) =>
      db.breakRequest.update({ where: { id }, data: { alertId } }),

    /**
     * Moves a request on only from the status it is expected to have, so an answer, a cancel
     * and End day at the same moment cannot both win. Returns rows changed.
     */
    async transition(
      id: string,
      from: BreakRequestStatus[],
      data: Prisma.BreakRequestUncheckedUpdateManyInput,
    ): Promise<number> {
      const { count } = await db.breakRequest.updateMany({
        where: { id, status: { in: from } },
        data,
      });
      return count;
    },

    /** Open requests of a user (End day, Remove employee) or of days before `beforeDay`. */
    listOpen: (where: { userId?: string; beforeDay?: string }) =>
      db.breakRequest.findMany({
        where: {
          status: { in: OPEN_REQUEST_STATUSES },
          ...(where.userId ? { userId: where.userId } : {}),
          ...(where.beforeDay ? { day: { lt: dateOnlyToDb(where.beforeDay) } } : {}),
        },
      }),
  };
}

export type DayMarkField = 'eightHoursAt' | 'overNineAt' | 'shortAlertedAt';

export function createDayMarkRepository(db: Db) {
  return {
    find: (userId: string, day: string) =>
      db.workDayMark.findUnique({ where: { userId_day: { userId, day: dateOnlyToDb(day) } } }),

    /**
     * Sets one mark if it is not set yet. True when this call set it (the notice or alert may
     * go out); false when it was already set (sent before).
     */
    async claim(userId: string, day: string, field: DayMarkField, at: Date): Promise<boolean> {
      const key = { userId_day: { userId, day: dateOnlyToDb(day) } };
      await db.workDayMark.upsert({
        where: key,
        create: { userId, day: dateOnlyToDb(day) },
        update: {},
      });
      const { count } = await db.workDayMark.updateMany({
        where: { userId, day: dateOnlyToDb(day), [field]: null },
        data: { [field]: at },
      });
      return count > 0;
    },
  };
}
