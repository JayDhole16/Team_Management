import type { AllowlistKind, RestrictionMode } from '../generated/prisma/client';
import type { Db } from './index';

/** The single restricted-mode settings row (id 1) and the allowlist. */
export function createRestrictionRepository(db: Db) {
  return {
    getSettings: () => db.restrictionSettings.findUnique({ where: { id: 1 } }),

    /**
     * Inside a transaction: serialises owner changes to the mode and the list, so two edits
     * cannot together leave blocking on with an empty list. A no-op when the row is missing.
     */
    lockSettings: () => db.$executeRaw`SELECT 1 FROM restriction_settings WHERE id = 1 FOR UPDATE`,

    /** Creates the row if it is missing (the seed normally creates it). */
    setMode: (mode: RestrictionMode, byUserId: string) =>
      db.restrictionSettings.upsert({
        where: { id: 1 },
        create: { id: 1, mode, updatedById: byUserId },
        update: { mode, updatedById: byUserId },
      }),

    /** Seed only: returns false when the row already existed. */
    async createSettingsIfMissing(mode: RestrictionMode): Promise<boolean> {
      const { count } = await db.restrictionSettings.createMany({
        data: [{ id: 1, mode }],
        skipDuplicates: true,
      });
      return count === 1;
    },

    listEntries: () =>
      db.allowlistEntry.findMany({
        orderBy: [{ kind: 'asc' }, { label: 'asc' }, { value: 'asc' }],
      }),

    listEnabledValues: (kind: AllowlistKind) =>
      db.allowlistEntry
        .findMany({
          where: { kind, enabled: true },
          select: { value: true },
          orderBy: { value: 'asc' },
        })
        .then((rows) => rows.map((r) => r.value)),

    countEnabled: (kind: AllowlistKind) =>
      db.allowlistEntry.count({ where: { kind, enabled: true } }),

    findEntry: (id: string) => db.allowlistEntry.findUnique({ where: { id } }),

    createEntry: (data: { kind: AllowlistKind; value: string; label: string }) =>
      db.allowlistEntry.create({ data }),

    createEntries: (data: { kind: AllowlistKind; value: string; label: string }[]) =>
      db.allowlistEntry.createMany({ data, skipDuplicates: true }),

    updateEntry: (id: string, data: { label?: string; enabled?: boolean }) =>
      db.allowlistEntry.update({ where: { id }, data }),

    deleteEntry: (id: string) => db.allowlistEntry.delete({ where: { id } }),
  };
}
