import type { FieldLocationStatus, FieldPointKind } from '../generated/prisma/client';
import { dateOnlyToDb } from '../lib/clock';
import type { Db } from './index';

/**
 * Phase 15: field workers' location points. Coordinates are read only by the owner's visits
 * view (services/field.service.ts); never logged. `day` arguments are IST dates (YYYY-MM-DD).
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
