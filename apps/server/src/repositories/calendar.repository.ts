import { dateOnlyToDb } from '../lib/clock';
import type { Db } from './index';

/** Phase 16: company holidays and paid leave. `day` is YYYY-MM-DD (Asia/Kolkata). */
export function createHolidayRepository(db: Db) {
  return {
    findByDay: (day: string) => db.holiday.findUnique({ where: { day: dateOnlyToDb(day) } }),

    findById: (id: string) => db.holiday.findUnique({ where: { id } }),

    /** From `from` to `to`, both included, oldest first. */
    listBetween: (from: string, to: string) =>
      db.holiday.findMany({
        where: { day: { gte: dateOnlyToDb(from), lte: dateOnlyToDb(to) } },
        orderBy: { day: 'asc' },
      }),

    create: (data: { day: string; name: string; createdById: string }) =>
      db.holiday.create({ data: { ...data, day: dateOnlyToDb(data.day) } }),

    rename: (id: string, name: string) => db.holiday.update({ where: { id }, data: { name } }),

    delete: (id: string) => db.holiday.delete({ where: { id } }),
  };
}

export function createPaidLeaveRepository(db: Db) {
  return {
    has: async (userId: string, day: string) =>
      (await db.paidLeave.count({ where: { userId, day: dateOnlyToDb(day) } })) > 0,

    listBetween: (userId: string, from: string, to: string) =>
      db.paidLeave.findMany({
        where: { userId, day: { gte: dateOnlyToDb(from), lte: dateOnlyToDb(to) } },
        orderBy: { day: 'asc' },
      }),

    /** Adds the days that are not there yet; returns how many were added. */
    async addMany(userId: string, days: string[], createdById: string): Promise<number> {
      const { count } = await db.paidLeave.createMany({
        data: days.map((day) => ({ userId, day: dateOnlyToDb(day), createdById })),
        skipDuplicates: true,
      });
      return count;
    },

    /**
     * A holiday added on `day` replaces the paid leave there (decided 2026-12-11). Returns the
     * employees whose leave was removed.
     */
    async removeOnDay(day: string): Promise<string[]> {
      const rows = await db.paidLeave.findMany({
        where: { day: dateOnlyToDb(day) },
        select: { userId: true },
      });
      if (rows.length === 0) return [];
      await db.paidLeave.deleteMany({ where: { day: dateOnlyToDb(day) } });
      return rows.map((r) => r.userId);
    },

    async remove(userId: string, day: string): Promise<number> {
      const { count } = await db.paidLeave.deleteMany({
        where: { userId, day: dateOnlyToDb(day) },
      });
      return count;
    },
  };
}
