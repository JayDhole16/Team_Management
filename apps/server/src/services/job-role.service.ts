import type { CreateJobRoleBody, JobRole } from '@lk/shared';
import { AppError, badRequest } from '../lib/errors';
import { isUniqueViolation } from '../repositories';
import type { ServiceContext } from './context';

export { DEFAULT_JOB_ROLES } from '../lib/default-job-roles';

export function listJobRoles(ctx: ServiceContext): Promise<JobRole[]> {
  return ctx.data.repos.jobRoles.list();
}

export async function createJobRole(
  ctx: ServiceContext,
  ownerId: string,
  body: CreateJobRoleBody,
): Promise<JobRole> {
  const now = ctx.clock();
  if (body.departmentId) {
    const dept = await ctx.data.repos.departments.findById(body.departmentId);
    if (!dept || dept.archivedAt !== null) {
      throw badRequest(
        'Choose a department that exists and is not archived.',
        'UNKNOWN_DEPARTMENT',
      );
    }
  }
  return ctx.data
    .transaction(async (repos) => {
      const role = await repos.jobRoles.create(body);
      await repos.audit.record({
        actorUserId: ownerId,
        action: 'job_role.created',
        entity: 'job_role',
        entityId: role.id,
        meta: { key: role.key, departmentId: role.departmentId },
        at: now,
      });
      return role;
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) {
        throw new AppError(409, 'JOB_ROLE_EXISTS', 'A job role with this key already exists.');
      }
      throw err;
    });
}
