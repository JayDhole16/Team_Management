import type { Db } from './index';

/** Phase 13: departments (groups of job roles) and their sub-admins. */
export function createDepartmentRepository(db: Db) {
  return {
    /** Every department with its job roles, active employee count and sub-admins. */
    listWithDetails: () =>
      db.department.findMany({
        orderBy: { name: 'asc' },
        include: {
          jobRoles: {
            select: {
              id: true,
              _count: { select: { users: { where: { role: 'EMPLOYEE', status: 'ACTIVE' } } } },
            },
          },
          managers: {
            where: { user: { status: 'ACTIVE' } },
            select: { userId: true, user: { select: { name: true } } },
            orderBy: { user: { name: 'asc' } },
          },
        },
      }),

    findById: (id: string) => db.department.findUnique({ where: { id } }),

    /** Case-insensitive, so "Graphics" and "graphics" cannot both exist. */
    findByNameInsensitive: (name: string) =>
      db.department.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } }),

    count: () => db.department.count(),

    create: (name: string) => db.department.create({ data: { name } }),

    update: (id: string, data: { name?: string; archivedAt?: Date | null }) =>
      db.department.update({ where: { id }, data }),

    /** Active employees whose job role is in this department. */
    countJobRoles: (departmentId: string) => db.jobRole.count({ where: { departmentId } }),

    countActiveEmployees: (departmentId: string) =>
      db.user.count({ where: { role: 'EMPLOYEE', status: 'ACTIVE', jobRole: { departmentId } } }),

    /** The departments a user is a sub-admin of, archived ones left out. */
    managedBy: (userId: string) =>
      db.departmentManager.findMany({
        where: { userId, department: { archivedAt: null } },
        select: { department: { select: { id: true, name: true } } },
        orderBy: { department: { name: 'asc' } },
      }),

    /** Every grant of this user (archived departments too), for the owner's edits. */
    grantsOf: (userId: string) =>
      db.departmentManager.findMany({ where: { userId }, select: { departmentId: true } }),

    async addGrants(userId: string, departmentIds: string[], byUserId: string, at: Date) {
      if (departmentIds.length === 0) return;
      await db.departmentManager.createMany({
        data: departmentIds.map((departmentId) => ({
          userId,
          departmentId,
          grantedById: byUserId,
          grantedAt: at,
        })),
        skipDuplicates: true,
      });
    },

    async removeGrants(userId: string, departmentIds?: string[]): Promise<number> {
      const { count } = await db.departmentManager.deleteMany({
        where: { userId, ...(departmentIds ? { departmentId: { in: departmentIds } } : {}) },
      });
      return count;
    },

    /** Everyone holding a grant on this department, archived or not (access changes). */
    grantHoldersOf: (departmentId: string) =>
      db.departmentManager.findMany({ where: { departmentId }, select: { userId: true } }),

    /** Active sub-admins of a department (push, sockets). */
    managerIdsOf: async (departmentId: string): Promise<string[]> =>
      (
        await db.departmentManager.findMany({
          where: { departmentId, user: { status: 'ACTIVE' }, department: { archivedAt: null } },
          select: { userId: true },
        })
      ).map((m) => m.userId),
  };
}
