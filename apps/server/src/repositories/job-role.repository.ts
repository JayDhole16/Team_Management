import type { Db } from './index';

export function createJobRoleRepository(db: Db) {
  return {
    list: () => db.jobRole.findMany({ orderBy: { label: 'asc' } }),

    findById: (id: string) => db.jobRole.findUnique({ where: { id } }),

    create: (data: { key: string; label: string; departmentId?: string | null }) =>
      db.jobRole.create({ data }),

    update: (id: string, data: { label?: string; departmentId?: string | null }) =>
      db.jobRole.update({ where: { id }, data }),

    /** Idempotent: creates the role if missing. An existing role keeps the owner's label
     *  (Phase 13: the owner can rename roles). */
    upsertByKey: (key: string, label: string) =>
      db.jobRole.upsert({ where: { key }, create: { key, label }, update: {} }),

    /** Seed: puts a role into a department, only when it has none yet. */
    async setDepartmentIfNone(key: string, departmentId: string): Promise<void> {
      await db.jobRole.updateMany({ where: { key, departmentId: null }, data: { departmentId } });
    },
  };
}
