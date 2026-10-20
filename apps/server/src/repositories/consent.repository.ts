import type { Db } from './index';

export function createConsentRepository(db: Db) {
  return {
    create: async (data: { userId: string; consentVersion: string; acceptedAt: Date }) =>
      db.consentRecord.create({ data }),

    hasVersion: async (userId: string, consentVersion: string) =>
      (await db.consentRecord.count({ where: { userId, consentVersion } })) > 0,
  };
}
