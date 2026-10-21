import { dateOnlyToDb } from '../lib/clock';
import type { Db } from './index';

/** "End day" marks (one per employee and Asia/Kolkata calendar day). `day` is YYYY-MM-DD. */
export function createDayEndRepository(db: Db) {
  return {
    /** Ending the day again later the same day moves the time forward. */
    record: (userId: string, day: string, endedAt: Date) =>
      db.workDayEnd.upsert({
        where: { userId_day: { userId, day: dateOnlyToDb(day) } },
        create: { userId, day: dateOnlyToDb(day), endedAt },
        update: { endedAt },
      }),

    findForDay: (userId: string, day: string) =>
      db.workDayEnd.findUnique({ where: { userId_day: { userId, day: dateOnlyToDb(day) } } }),

    listForUsersOnDay: (userIds: string[], day: string) =>
      db.workDayEnd.findMany({ where: { userId: { in: userIds }, day: dateOnlyToDb(day) } }),
  };
}
