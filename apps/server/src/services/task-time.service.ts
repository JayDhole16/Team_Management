// Phase 15: freelancers' "Working on: <task>" and the hours per task it gives. The time itself
// is calculated in services/hours.ts (`taskTrackedMs`), inside the session's counted time only.
import type { WorkingOn, WorkingOnBody } from '@lk/shared';
import type { User } from '../generated/prisma/client';
import { AppError, conflict, notFound, rateLimited } from '../lib/errors';
import type { Repos } from '../repositories';
import type { ServiceContext } from './context';
import { lockedWorkType } from './field.service';
import { taskTrackedMs } from './hours';

export const notFreelancer = () =>
  new AppError(403, 'NOT_FREELANCER', '"Working on" is only for freelancers.');

/**
 * Counted time per task in whole ms (0 when none). With `userId`, only that person's time: an
 * employee sees their own time on a task, the owner and sub-admins everyone's.
 */
export async function trackedForTasks(
  repos: Repos,
  taskIds: readonly string[],
  now: Date,
  userId?: string,
): Promise<(taskId: string) => number> {
  const totals =
    taskIds.length === 0
      ? new Map<string, number>()
      : taskTrackedMs(await repos.taskTime.listForTasks(taskIds, userId), now);
  return (taskId) => Math.floor(totals.get(taskId) ?? 0);
}

/** What a freelancer works on now (only inside the open session) and what they may pick. */
export async function getWorkingOn(ctx: ServiceContext, user: User): Promise<WorkingOn> {
  if (user.workType !== 'FREELANCER') throw notFreelancer();
  const { repos } = ctx.data;
  const now = ctx.clock();
  const [open, session, tasks] = await Promise.all([
    repos.taskTime.findOpen(user.id),
    repos.sessions.findOpen(user.id),
    repos.tasks.list({ assigneeId: user.id, status: { in: ['PENDING', 'IN_PROGRESS'] } }),
  ]);
  // An entry of an earlier session ended with it (a break or End day): nothing is current.
  const current = open && session && open.sessionId === session.id ? open : null;
  const tracked = current ? await trackedForTasks(repos, [current.taskId], now, user.id) : null;
  return {
    current:
      current && tracked
        ? {
            taskId: current.taskId,
            title: current.task.title,
            since: current.startedAt.toISOString(),
            trackedMs: tracked(current.taskId),
          }
        : null,
    sessionOpen: session !== null,
    choices: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      projectTitle: t.project?.title ?? null,
    })),
  };
}

/**
 * Pick the task the freelancer works on now (or none). Needs an open session; the task must be
 * their own and Pending or In progress. Picking a Pending task starts it (a normal status change
 * with its event row). The old entry ends now; all in one transaction.
 */
export async function setWorkingOn(
  ctx: ServiceContext,
  user: User,
  body: WorkingOnBody,
): Promise<WorkingOn> {
  if (user.workType !== 'FREELANCER') throw notFreelancer();
  if (ctx.limiters.workingOn.isBlocked(user.id)) throw rateLimited();
  // Counted before any await, so parallel requests cannot all slip under the limit.
  ctx.limiters.workingOn.recordFailure(user.id);
  const now = ctx.clock();

  const started = await ctx.data.transaction(async (repos) => {
    // Assigning, completing or blocking the task takes this same lock first (task.service.ts),
    // so the task read below cannot change hands before the entry is written.
    await repos.sessions.lockUser(user.id);
    if ((await lockedWorkType(repos, user)) !== 'FREELANCER') throw notFreelancer();
    if (body.taskId === null) {
      await repos.taskTime.closeOpenForUser(user.id, now);
      return null;
    }
    const session = await repos.sessions.findOpen(user.id);
    if (!session) {
      throw conflict('Start your day (or resume) first, then pick a task.', 'NO_OPEN_SESSION');
    }
    const task = await repos.tasks.findById(body.taskId);
    // Someone else's task looks exactly like a missing one.
    if (!task || task.assigneeId !== user.id) throw notFound('Task');
    if (task.status !== 'PENDING' && task.status !== 'IN_PROGRESS') {
      throw conflict('Only a pending or in-progress task can be picked.', 'TASK_NOT_OPEN');
    }
    const open = await repos.taskTime.findOpen(user.id);
    if (open && open.taskId === task.id && open.sessionId === session.id) return null; // again
    await repos.taskTime.closeOpenForUser(user.id, now);
    await repos.taskTime.create({
      userId: user.id,
      taskId: task.id,
      sessionId: session.id,
      startedAt: now,
    });
    if (task.status !== 'PENDING') return null;
    const row = await repos.tasks.updateGuarded(
      task.id,
      { status: 'PENDING', assigneeId: user.id },
      { status: 'IN_PROGRESS', blockedReason: null, completedAt: null },
    );
    if (!row) {
      throw conflict(
        'This task was changed in the meantime. Reload and try again.',
        'TASK_CHANGED',
      );
    }
    await repos.tasks.addEvent({
      taskId: task.id,
      fromStatus: 'PENDING',
      toStatus: 'IN_PROGRESS',
      byUserId: user.id,
      note: null,
      at: now,
    });
    return task.id;
  });
  if (started) {
    ctx.bus.emit('task:status-changed', {
      taskId: started,
      assigneeId: user.id,
      from: 'PENDING',
      to: 'IN_PROGRESS',
      at: now.toISOString(),
    });
  }
  return getWorkingOn(ctx, user);
}
