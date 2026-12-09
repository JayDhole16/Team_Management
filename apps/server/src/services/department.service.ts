import type {
  CreateDepartmentBody,
  Department,
  Employee,
  JobRole,
  PatchDepartmentBody,
  PatchJobRoleBody,
  SetManagedDepartmentsBody,
  TeamAccess,
} from '@lk/shared';
import { AppError, badRequest, notFound } from '../lib/errors';
import { isUniqueViolation, type Repos } from '../repositories';
import type { ServiceContext } from './context';
import { toEmployee } from './mappers';

/**
 * Phase 13 (decided 2026-12-09): departments group job roles, an employee's department
 * follows from their job role, and the owner makes employees sub-admins of one or more
 * departments. Every change is audited.
 */

/** Starting departments, created by the seed once (when there is none yet). */
export const DEFAULT_DEPARTMENTS: readonly { name: string; jobRoleKeys: readonly string[] }[] = [
  {
    name: 'Development',
    jobRoleKeys: ['frontend_developer', 'backend_developer', 'ai_developer', 'fullstack_developer'],
  },
  { name: 'Graphics', jobRoleKeys: ['graphic_designer'] },
  { name: 'Editing', jobRoleKeys: ['editor'] },
];

const departmentExists = () =>
  new AppError(409, 'DEPARTMENT_EXISTS', 'A department with this name already exists.');

export async function listDepartments(ctx: ServiceContext): Promise<Department[]> {
  const rows = await ctx.data.repos.departments.listWithDetails();
  return rows.map((d) => ({
    id: d.id,
    name: d.name,
    archived: d.archivedAt !== null,
    jobRoleIds: d.jobRoles.map((r) => r.id),
    employeeCount: d.jobRoles.reduce((sum, r) => sum + r._count.users, 0),
    managers: d.managers.map((m) => ({ userId: m.userId, name: m.user.name })),
  }));
}

async function findDepartment(ctx: ServiceContext, id: string): Promise<Department> {
  const found = (await listDepartments(ctx)).find((d) => d.id === id);
  if (!found) throw notFound('Department');
  return found;
}

export async function createDepartment(
  ctx: ServiceContext,
  ownerId: string,
  body: CreateDepartmentBody,
): Promise<Department> {
  const now = ctx.clock();
  const { repos } = ctx.data;
  if (await repos.departments.findByNameInsensitive(body.name)) throw departmentExists();
  const created = await ctx.data
    .transaction(async (tx) => {
      const dept = await tx.departments.create(body.name);
      await tx.audit.record({
        actorUserId: ownerId,
        action: 'department.created',
        entity: 'department',
        entityId: dept.id,
        meta: { name: dept.name },
        at: now,
      });
      return dept;
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw departmentExists();
      throw err;
    });
  return findDepartment(ctx, created.id);
}

/** The users holding a grant on this department (archived or not). */
async function grantHolders(repos: Repos, departmentId: string): Promise<string[]> {
  return (await repos.departments.grantHoldersOf(departmentId)).map((g) => g.userId);
}

/**
 * Rename, archive or bring back. Archiving is refused while active employees are in the
 * department (move their job roles first); its sub-admins lose that access until it is back.
 */
export async function updateDepartment(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: PatchDepartmentBody,
): Promise<Department> {
  const now = ctx.clock();
  const { repos } = ctx.data;
  const before = await repos.departments.findById(id);
  if (!before) throw notFound('Department');

  const data: { name?: string; archivedAt?: Date | null } = {};
  const changes: Record<string, { from: string | boolean; to: string | boolean }> = {};
  if (body.name !== undefined && body.name !== before.name) {
    const other = await repos.departments.findByNameInsensitive(body.name);
    if (other && other.id !== id) throw departmentExists();
    data.name = body.name;
    changes.name = { from: before.name, to: body.name };
  }
  const wasArchived = before.archivedAt !== null;
  if (body.archived !== undefined && body.archived !== wasArchived) {
    // Its job roles first: otherwise new employees could still join an archived department.
    if (body.archived && (await repos.departments.countJobRoles(id)) > 0) {
      throw new AppError(
        409,
        'DEPARTMENT_NOT_EMPTY',
        'This department still has job roles. Move them to another department first.',
      );
    }
    data.archivedAt = body.archived ? now : null;
    changes.archived = { from: wasArchived, to: body.archived };
  }
  if (Object.keys(changes).length === 0) return findDepartment(ctx, id);

  await ctx.data
    .transaction(async (tx) => {
      await tx.departments.update(id, data);
      await tx.audit.record({
        actorUserId: ownerId,
        action: 'department.updated',
        entity: 'department',
        entityId: id,
        meta: { changes },
        at: now,
      });
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw departmentExists();
      throw err;
    });
  // Archive or bring back changes what they may see; a rename changes "Your departments".
  if (changes.archived || changes.name) {
    for (const userId of await grantHolders(repos, id)) {
      ctx.bus.emit('team:access-changed', { userId });
    }
  }
  return findDepartment(ctx, id);
}

async function assertUsableDepartment(repos: Repos, departmentId: string): Promise<void> {
  const dept = await repos.departments.findById(departmentId);
  if (!dept || dept.archivedAt !== null) {
    throw badRequest('Choose a department that exists and is not archived.', 'UNKNOWN_DEPARTMENT');
  }
}

/** Owner: rename a job role or move it (with its employees) to another department. */
export async function updateJobRole(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: PatchJobRoleBody,
): Promise<JobRole> {
  const now = ctx.clock();
  const { repos } = ctx.data;
  const before = await repos.jobRoles.findById(id);
  if (!before) throw notFound('Job role');
  if (body.departmentId) await assertUsableDepartment(repos, body.departmentId);

  const data: { label?: string; departmentId?: string | null } = {};
  const changes: Record<string, { from: string | null; to: string | null }> = {};
  if (body.label !== undefined && body.label !== before.label) {
    data.label = body.label;
    changes.label = { from: before.label, to: body.label };
  }
  if (body.departmentId !== undefined && body.departmentId !== before.departmentId) {
    data.departmentId = body.departmentId;
    changes.departmentId = { from: before.departmentId, to: body.departmentId };
  }
  if (Object.keys(changes).length === 0) return before;
  return ctx.data.transaction(async (tx) => {
    const updated = await tx.jobRoles.update(id, data);
    await tx.audit.record({
      actorUserId: ownerId,
      action: 'job_role.updated',
      entity: 'job_role',
      entityId: id,
      meta: { changes },
      at: now,
    });
    return updated;
  });
}

/**
 * Owner: the full list of departments an employee is a sub-admin of. Active employees only;
 * archived departments cannot be added. The change works at the employee's next request.
 */
export async function setManagedDepartments(
  ctx: ServiceContext,
  ownerId: string,
  userId: string,
  body: SetManagedDepartmentsBody,
): Promise<Employee> {
  const now = ctx.clock();
  const result = await ctx.data.transaction(async (repos) => {
    // A Remove of the same employee at the same moment waits (or this waits for it).
    await repos.users.lockRow(userId);
    const user = await repos.users.findEmployeeRow(userId);
    if (!user || user.role !== 'EMPLOYEE') throw notFound('Employee');
    if (user.status !== 'ACTIVE') {
      throw new AppError(409, 'EMPLOYEE_REMOVED', 'Bring this employee back first.');
    }
    const current = new Set(user.managedDepartments.map((m) => m.departmentId));
    const target = new Set(body.departmentIds);
    const added = body.departmentIds.filter((id) => !current.has(id));
    const removed = [...current].filter((id) => !target.has(id));
    for (const id of added) await assertUsableDepartment(repos, id);
    if (added.length === 0 && removed.length === 0) {
      return { employee: toEmployee(user, [...current].sort()), changed: false };
    }
    await repos.departments.addGrants(userId, added, ownerId, now);
    if (removed.length > 0) await repos.departments.removeGrants(userId, removed);
    // No access left: their phones stop getting team alerts (they cannot unsubscribe from
    // the team pages any more).
    const pushRemoved =
      target.size === 0 ? await repos.pushSubscriptions.deleteAllForUser(userId) : 0;
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'employee.sub_admin_changed',
      entity: 'user',
      entityId: userId,
      meta: { added, removed, pushSubscriptionsRemoved: pushRemoved },
      at: now,
    });
    return { employee: toEmployee(user, [...target].sort()), changed: true };
  });
  if (result.changed) ctx.bus.emit('team:access-changed', { userId });
  return result.employee;
}

/** GET /me/team: the departments the signed-in employee is a sub-admin of. */
export async function teamAccess(ctx: ServiceContext, userId: string): Promise<TeamAccess> {
  const rows = await ctx.data.repos.departments.managedBy(userId);
  return { departments: rows.map((r) => r.department) };
}

/** Seed: the starting departments and their job roles, only when there is no department yet. */
export async function seedDepartments(repos: Repos): Promise<'created' | 'exists'> {
  if ((await repos.departments.count()) > 0) return 'exists';
  for (const d of DEFAULT_DEPARTMENTS) {
    const dept = await repos.departments.create(d.name);
    for (const key of d.jobRoleKeys) await repos.jobRoles.setDepartmentIfNone(key, dept.id);
  }
  return 'created';
}
