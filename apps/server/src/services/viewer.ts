import type { User } from '../generated/prisma/client';
import type { TaskViewer } from '../lib/viewer';
import type { ServiceContext } from './context';

export { mayEditSentTask, mayReadOriginal, type TaskViewer, type WorkViewer } from '../lib/viewer';

/**
 * For routes open to every signed-in user (GET /completion): a sub-admin is recognised by their
 * grants, read from the database on every request, so a revoke works at once.
 */
export async function resolveTaskViewer(ctx: ServiceContext, user: User): Promise<TaskViewer> {
  if (user.role === 'OWNER') return { kind: 'owner', userId: user.id };
  const managed = await ctx.data.repos.departments.managedBy(user.id);
  if (managed.length === 0) return { kind: 'employee', userId: user.id };
  return { kind: 'manager', userId: user.id, departmentIds: managed.map((m) => m.department.id) };
}
