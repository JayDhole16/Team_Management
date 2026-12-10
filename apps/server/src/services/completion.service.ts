import {
  COMPLETION_TASK_LIMIT,
  type CompletionQuery,
  type CompletionResult,
  type CompletionViewer,
} from '@lk/shared';
import type { User } from '../generated/prisma/client';
import { taskScopeWhere, type CompletionTaskRow } from '../repositories/task.repository';
import { buildCompletion, type CompletionRow } from './completion';
import type { ServiceContext } from './context';
import { trackedForTasks } from './task-time.service';
import { resolveTaskViewer, type TaskViewer } from './viewer';

function toRow(task: CompletionTaskRow): CompletionRow {
  // The person doing it decides the department; an unsent task goes by its job role.
  const role = task.assignee ? task.assignee.jobRole : task.jobRole;
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    projectId: task.projectId,
    projectTitle: task.project?.title ?? null,
    projectCreatedAt: task.project?.createdAt ?? null,
    projectManagerName: task.project?.manager?.name ?? null,
    assigneeId: task.assigneeId,
    assigneeName: task.assignee?.name ?? null,
    departmentId: role?.departmentId ?? null,
    department: role?.department?.name ?? null,
    createdAt: task.createdAt,
    assignedAt: task.assignedAt,
    completedAt: task.completedAt,
  };
}

const VIEWER_NAME: Record<TaskViewer['kind'], CompletionViewer> = {
  owner: 'OWNER',
  manager: 'MANAGER',
  employee: 'EMPLOYEE',
};

/**
 * GET /completion (Phase 14). The owner sees every task, a sub-admin their scope, an employee
 * their own tasks; the scope is decided here, on the server, on every request. Filters only
 * narrow that scope (an id outside it matches nothing).
 *
 * Every task in scope is read once (a few fields each) and filtered in memory, so the filter
 * choices can come from the whole scope. Fine for this company's size (about 50 people).
 */
export async function getCompletion(
  ctx: ServiceContext,
  user: User,
  query: CompletionQuery,
): Promise<CompletionResult> {
  const viewer = await resolveTaskViewer(ctx, user);
  const rows = (await ctx.data.repos.tasks.listForCompletion(taskScopeWhere(viewer))).map(toRow);
  const built = buildCompletion(rows, query, {
    limit: COMPLETION_TASK_LIMIT,
    team: viewer.kind !== 'employee',
  });
  // Phase 15: the hours per task (only the listed ones; an employee sees their own time).
  const tracked = await trackedForTasks(
    ctx.data.repos,
    built.tasks.map((t) => t.id),
    ctx.clock(),
    viewer.kind === 'employee' ? user.id : undefined,
  );
  return {
    viewer: VIEWER_NAME[viewer.kind],
    ...built,
    tasks: built.tasks.map((t) => ({ ...t, trackedMs: tracked(t.id) })),
  };
}
