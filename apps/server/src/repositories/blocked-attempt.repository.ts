import type { AllowlistKind } from '../generated/prisma/client';
import type { Db } from './index';

export interface BlockedAttemptInput {
  userId: string;
  deviceId: string;
  kind: AllowlistKind;
  value: string;
  label: string | null;
  /** WIN_APP: who signed the program. */
  publisher: string | null;
  /** Asia/Kolkata day, as a DATE value (midnight UTC). */
  day: Date;
  blocked: boolean;
  count: number;
  firstAt: Date;
  lastAt: Date;
}

export function createBlockedAttemptRepository(db: Db) {
  return {
    /**
     * The agent sends running totals per day, so the larger count wins and a retried report
     * never double counts.
     */
    upsertTotal: (a: BlockedAttemptInput) => db.$executeRaw`
      INSERT INTO blocked_attempts
        (id, user_id, device_id, kind, value, label, publisher, day, blocked, count, first_at,
         last_at)
      VALUES
        (gen_random_uuid(), ${a.userId}::uuid, ${a.deviceId}::uuid, ${a.kind}::"AllowlistKind",
         ${a.value}, ${a.label}, ${a.publisher}, ${a.day}::date, ${a.blocked}, ${a.count},
         ${a.firstAt}, ${a.lastAt})
      ON CONFLICT (device_id, kind, value, day, blocked) DO UPDATE SET
        count = GREATEST(blocked_attempts.count, EXCLUDED.count),
        first_at = LEAST(blocked_attempts.first_at, EXCLUDED.first_at),
        last_at = GREATEST(blocked_attempts.last_at, EXCLUDED.last_at),
        label = COALESCE(EXCLUDED.label, blocked_attempts.label),
        publisher = COALESCE(EXCLUDED.publisher, blocked_attempts.publisher)`,

    /** The items already stored for one computer and day ("KIND|value|blocked"). */
    async keysForDeviceDay(deviceId: string, day: Date): Promise<Set<string>> {
      const rows = await db.blockedAttempt.findMany({
        where: { deviceId, day },
        select: { kind: true, value: true, blocked: true },
      });
      return new Set(rows.map((r) => `${r.kind}|${r.value}|${String(r.blocked)}`));
    },

    /** Rows from `fromDay` on (DATE), newest first, with the employee's name. */
    listSince: (fromDay: Date, userId?: string) =>
      db.blockedAttempt.findMany({
        where: { day: { gte: fromDay }, ...(userId ? { userId } : {}) },
        include: { user: { select: { id: true, name: true } } },
        orderBy: { lastAt: 'desc' },
        take: 5000,
      }),

    async deleteBefore(day: Date): Promise<number> {
      const { count } = await db.blockedAttempt.deleteMany({ where: { day: { lt: day } } });
      return count;
    },
  };
}
