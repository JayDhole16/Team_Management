import type { Prisma, UserRole, UserStatus } from '../generated/prisma/client';
import type { Db } from './index';

/** The owner's employee view: the departments the employee is a sub-admin of. */
export const employeeInclude = {
  managedDepartments: { select: { departmentId: true }, orderBy: { departmentId: 'asc' } },
} satisfies Prisma.UserInclude;
export type EmployeeRow = Prisma.UserGetPayload<{ include: typeof employeeInclude }>;

/** What a sub-admin sees of an employee (Phase 13): no phone, device mode or face data. */
const teamMemberSelect = {
  id: true,
  name: true,
  email: true,
  jobRoleId: true,
  jobRole: {
    select: { label: true, departmentId: true, department: { select: { name: true } } },
  },
} satisfies Prisma.UserSelect;
export type TeamMemberRow = Prisma.UserGetPayload<{ select: typeof teamMemberSelect }>;

/** Active employees whose job role is in one of these departments. */
const inDepartments = (departmentIds: readonly string[]): Prisma.UserWhereInput => ({
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  jobRole: { departmentId: { in: [...departmentIds] } },
});

export function createUserRepository(db: Db) {
  return {
    findById: (id: string) => db.user.findUnique({ where: { id } }),

    /** `email` must already be lowercased. */
    findByEmail: (email: string) => db.user.findUnique({ where: { email } }),

    create: (data: Prisma.UserUncheckedCreateInput) => db.user.create({ data }),

    update: (id: string, data: Prisma.UserUncheckedUpdateInput) =>
      db.user.update({ where: { id }, data }),

    list: (filter: {
      role: UserRole;
      jobRoleId?: string;
      departmentId?: string;
      status?: UserStatus;
    }) => {
      const { departmentId, ...rest } = filter;
      return db.user.findMany({
        where: { ...rest, ...(departmentId ? { jobRole: { departmentId } } : {}) },
        include: employeeInclude,
        orderBy: { name: 'asc' },
      });
    },

    /** One user with the owner's employee view fields. */
    findEmployeeRow: (id: string): Promise<EmployeeRow | null> =>
      db.user.findUnique({ where: { id }, include: employeeInclude }),

    /** The department of a user's job role (the salary slip PDF), or null. */
    departmentNameOf: async (id: string): Promise<string | null> =>
      (
        await db.user.findUnique({
          where: { id },
          select: { jobRole: { select: { department: { select: { name: true } } } } },
        })
      )?.jobRole?.department?.name ?? null,

    /** Phase 13: active employees of these departments, for a sub-admin. */
    listTeamMembers: (departmentIds: readonly string[], departmentId?: string) =>
      db.user.findMany({
        where: {
          AND: [
            inDepartments(departmentIds),
            ...(departmentId ? [{ jobRole: { departmentId } }] : []),
          ],
        },
        select: teamMemberSelect,
        orderBy: { name: 'asc' },
      }),

    /** Phase 13: one active employee, only when they are in one of these departments. */
    findTeamMember: (departmentIds: readonly string[], id: string) =>
      db.user.findFirst({
        where: { AND: [inDepartments(departmentIds), { id }] },
        select: teamMemberSelect,
      }),

    /** Field visits (2026-12-11): the active field workers of a sub-admin's departments. */
    listTeamFieldWorkers: (departmentIds: readonly string[]) =>
      db.user.findMany({
        where: { AND: [inDepartments(departmentIds), { workType: 'FIELD' }] },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),

    /** Phase 13: the ids of the active employees of these departments. */
    teamMemberIds: async (departmentIds: readonly string[]): Promise<string[]> =>
      (await db.user.findMany({ where: inDepartments(departmentIds), select: { id: true } })).map(
        (u) => u.id,
      ),

    /**
     * Serialises face enrolments (registration, re-scan) until the transaction ends, so two at
     * the same moment cannot both pass the duplicate-face check. Only meaningful in `transaction`.
     */
    async lockFaceEnrollment(): Promise<void> {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('lk:face-enrollment'))`;
    },

    /**
     * Phase 13: holds this user's row until the transaction ends, so a sub-admin grant and a
     * Remove (or Bring back) of the same employee cannot interleave. Only meaningful in
     * `transaction`.
     */
    async lockRow(id: string): Promise<void> {
      await db.$executeRaw`SELECT 1 FROM users WHERE id = ${id}::uuid FOR UPDATE`;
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
        select: {
          id: true,
          name: true,
          workType: true,
          jobRole: { select: { label: true, departmentId: true } },
        },
        orderBy: { name: 'asc' },
      }),
  };
}
