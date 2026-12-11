import type { FieldLocationStatus, FieldPointKind } from '../generated/prisma/client';
import { dateOnlyToDb } from '../lib/clock';
import type { Db } from './index';

/**
 * Phase 15: field workers' location points (TRACK points since 2026-12-11). Coordinates are read
 * by the visits views (services/field.service.ts); never logged. `day` arguments are IST dates
 * (YYYY-MM-DD).
 */
export function createFieldPointRepository(db: Db) {
  return {
    create: (data: {
      userId: string;
      sessionId: string | null;
      kind: FieldPointKind;
      at: Date;
      day: string;
      locationStatus: FieldLocationStatus;
      lat: number | null;
      lng: number | null;
      accuracyM: number | null;
      placeName: string | null;
    }) => db.fieldPoint.create({ data: { ...data, day: dateOnlyToDb(data.day) } }),

    /** Tracked points of one request, in one statement. */
    createTrack: (
      rows: {
        userId: string;
        sessionId: string;
        at: Date;
        day: string;
        lat: number;
        lng: number;
        accuracyM: number;
      }[],
    ) =>
      db.fieldPoint.createMany({
        data: rows.map((r) => ({
          ...r,
          day: dateOnlyToDb(r.day),
          kind: 'TRACK' as const,
          locationStatus: 'OK' as const,
          placeName: null,
        })),
      }),

    /** The newest tracked point of a session (a later one must be newer, and far enough). */
    lastTrack: (sessionId: string) =>
      db.fieldPoint.findFirst({
        where: { sessionId, kind: 'TRACK' },
        orderBy: { at: 'desc' },
        select: { at: true, lat: true, lng: true },
      }),

    /** A session closed at an earlier time than now: its tracked points after that go. */
    async deleteTrackAfter(sessionId: string, endedAt: Date): Promise<number> {
      const result = await db.fieldPoint.deleteMany({
        where: { sessionId, kind: 'TRACK', at: { gt: endedAt } },
      });
      return result.count;
    },

    /** Tracked points of an employee on an IST day (the daily cap). */
    countTrackForDay: (userId: string, day: string) =>
      db.fieldPoint.count({ where: { userId, day: dateOnlyToDb(day), kind: 'TRACK' } }),

    /** One employee's points of the IST days [fromDay, toDay], oldest first. */
    listForUserDays: (userId: string, fromDay: string, toDay: string) =>
      db.fieldPoint.findMany({
        where: { userId, day: { gte: dateOnlyToDb(fromDay), lte: dateOnlyToDb(toDay) } },
        orderBy: { at: 'asc' },
      }),

    /** For the check-in limits: today's check-ins, newest first. */
    listCheckInsForDay: (userId: string, day: string) =>
      db.fieldPoint.findMany({
        where: { userId, day: dateOnlyToDb(day), kind: 'CHECK_IN' },
        orderBy: { at: 'desc' },
        select: { at: true },
      }),

    /** How many Start day and End day points this employee has on an IST day. */
    countStartEndForDay: (userId: string, day: string) =>
      db.fieldPoint.count({
        where: { userId, day: dateOnlyToDb(day), kind: { in: ['START', 'END'] } },
      }),

    /** 13-month retention: deletes the points taken before `at` (indexed column). */
    async deleteBefore(at: Date): Promise<number> {
      const result = await db.fieldPoint.deleteMany({ where: { at: { lt: at } } });
      return result.count;
    },
  };
}
