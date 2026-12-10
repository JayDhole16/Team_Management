import type { Db } from './index';

export function createRefreshTokenRepository(db: Db) {
  return {
    create: (data: {
      userId: string;
      tokenHash: string;
      tokenVersion: number;
      familyId: string;
      expiresAt: Date;
    }) => db.refreshToken.create({ data }),

    findByHash: (tokenHash: string) => db.refreshToken.findUnique({ where: { tokenHash } }),

    /** Returns 1 if this call revoked it, 0 if it was already revoked (reuse / race). */
    async revoke(id: string, now: Date): Promise<number> {
      const result = await db.refreshToken.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: now },
      });
      return result.count;
    },

    /** Replaced by a new token (refresh). Returns 1 if this call did it, 0 if it was revoked. */
    async rotate(id: string, now: Date): Promise<number> {
      const result = await db.refreshToken.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: now, rotatedAt: now },
      });
      return result.count;
    },

    /** True while a token of this sign-in is still usable (not revoked, not expired). */
    async familyActive(familyId: string, now: Date): Promise<boolean> {
      const count = await db.refreshToken.count({
        where: { familyId, revokedAt: null, expiresAt: { gt: now } },
      });
      return count > 0;
    },

    /** Logout: every token of that sign-in stops working. */
    async revokeFamily(familyId: string, now: Date): Promise<number> {
      const result = await db.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      return result.count;
    },

    async revokeAllForUser(userId: string, now: Date): Promise<number> {
      const result = await db.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      return result.count;
    },
  };
}
