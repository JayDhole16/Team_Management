import type { Db } from './index';

export function createConsentRepository(db: Db) {
  return {
    create: async (data: { userId: string; consentVersion: string; acceptedAt: Date }) =>
      db.consentRecord.create({ data }),

    hasVersion: async (userId: string, consentVersion: string) =>
      (await db.consentRecord.count({ where: { userId, consentVersion } })) > 0,

    /** Every version this user accepted (compare with `consentAtLeast` from @lk/shared). */
    versionsOf: async (userId: string): Promise<string[]> =>
      (
        await db.consentRecord.findMany({
          where: { userId },
          select: { consentVersion: true },
          distinct: ['consentVersion'],
        })
      ).map((r) => r.consentVersion),

    /** Phase 18: which of these users accepted one of `versions`. */
    usersWithAnyOf: async (
      userIds: readonly string[],
      versions: readonly string[],
    ): Promise<Set<string>> => {
      if (userIds.length === 0) return new Set();
      const rows = await db.consentRecord.findMany({
        where: { userId: { in: [...userIds] }, consentVersion: { in: [...versions] } },
        select: { userId: true },
        distinct: ['userId'],
      });
      return new Set(rows.map((r) => r.userId));
    },

    /** When this user first accepted one of `versions`; null when never. */
    firstAcceptedOf: async (userId: string, versions: readonly string[]): Promise<Date | null> =>
      (
        await db.consentRecord.findFirst({
          where: { userId, consentVersion: { in: [...versions] } },
          orderBy: { acceptedAt: 'asc' },
          select: { acceptedAt: true },
        })
      )?.acceptedAt ?? null,
  };
}
