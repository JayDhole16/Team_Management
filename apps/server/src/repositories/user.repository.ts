import type { Prisma, UserRole, UserStatus } from '../generated/prisma/client';
import type { Db } from './index';

export function createUserRepository(db: Db) {
  return {
    findById: (id: string) => db.user.findUnique({ where: { id } }),

    /** `email` must already be lowercased. */
    findByEmail: (email: string) => db.user.findUnique({ where: { email } }),

    create: (data: Prisma.UserUncheckedCreateInput) => db.user.create({ data }),

    update: (id: string, data: Prisma.UserUncheckedUpdateInput) =>
      db.user.update({ where: { id }, data }),

    list: (filter: { role: UserRole; jobRoleId?: string; status?: UserStatus }) =>
      db.user.findMany({ where: filter, orderBy: { name: 'asc' } }),

    /**
     * Serialises face enrolments (registration, re-scan) until the transaction ends, so two at
     * the same moment cannot both pass the duplicate-face check. Only meaningful in `transaction`.
     */
    async lockFaceEnrollment(): Promise<void> {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('lk:face-enrollment'))`;
    },

    /** Active employees with a face template, for the duplicate-face check. */
    listActiveFaceTemplates: () =>
      db.user.findMany({
        where: { role: 'EMPLOYEE', status: 'ACTIVE', faceTemplate: { not: null } },
        select: { id: true, faceTemplate: true, faceModelVersion: true },
      }),

    countByRole: (role: UserRole) => db.user.count({ where: { role } }),

    /** Active employees for the live board (name and role label only). */
    listActiveEmployeesBrief: (ids?: string[]) =>
      db.user.findMany({
        where: { role: 'EMPLOYEE', status: 'ACTIVE', ...(ids ? { id: { in: ids } } : {}) },
        select: { id: true, name: true, jobRole: { select: { label: true } } },
        orderBy: { name: 'asc' },
      }),
  };
}
