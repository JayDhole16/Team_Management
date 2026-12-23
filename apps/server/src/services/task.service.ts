import {
  canEmployeeSetStatus,
  type AssignBody,
  type DirectTaskBody,
  type MyTask,
  type Task,
  type TaskListQuery,
  type TaskPatchBody,
  type TaskPriceBody,
  type TaskStatusBody,
} from '@lk/shared';
import type { Prisma } from '../generated/prisma/client';
import { AppError, badRequest, conflict, notFound } from '../lib/errors';
import type { Repos } from '../repositories';
import { taskScopeWhere } from '../repositories/task.repository';
import type { ServiceContext } from './context';
import { toMyTask, toTask } from './mappers';
import { assertJobRolesExist } from './project.service';
import { trackedForTasks } from './task-time.service';
import { mayEditSentTask, type WorkViewer } from './viewer';

/** The board shows every open task, plus at most this many completed ones (newest first). */
export const COMPLETED_TASK_LIMIT = 500;

const changedMeanwhile = () =>
  conflict('This task was changed in the meantime. Reload and try again.', 'TASK_CHANGED');

/**
 * Phase 15: the counted "Working on" time of one task, in whole ms. With `userId` only that
 * employee's own time (their My tasks view).
 */
async function trackedOne(ctx: ServiceContext, taskId: string, userId?: string): Promise<number> {
  return (await trackedForTasks(ctx.data.repos, [taskId], ctx.clock(), userId))(taskId);
}

/** Outside the viewer's scope (Phase 14) it looks exactly like a missing task. */
async function findTask(repos: Repos, viewer: WorkViewer, id: string) {
  const task = await repos.tasks.findIn(id, taskScopeWhere(viewer));
  if (!task) throw notFound('Task');
  return task;
}

/**
 * Tasks go only to active employees (never the owner, never a removed account). A sub-admin
 * sends only to themselves and to employees of their departments (Phase 14); anyone else gets
 * the same answer as an unknown id. Called inside the transaction, so a Remove or a job-role
 * move that already committed is seen.
 */
async function findAssignableEmployee(repos: Repos, viewer: WorkViewer, id: string) {
  const invalid =
    viewer.kind === 'owner'
      ? badRequest('Choose an active team member.', 'INVALID_ASSIGNEE')
      : badRequest('Choose an active team member of your departments.', 'INVALID_ASSIGNEE');
  const user = await repos.users.findById(id);
  if (!user || user.role !== 'EMPLOYEE' || user.status !== 'ACTIVE') throw invalid;
  if (
    viewer.kind === 'manager' &&
    id !== viewer.userId &&
    !(await repos.users.findTeamMember(viewer.departmentIds, id))
  ) {
    throw invalid;
  }
  return user;
}

/** Task board: sent tasks only (unsent ones live on their project page), within the scope. */
export async function listTasks(
  ctx: ServiceContext,
  viewer: WorkViewer,
  query: TaskListQuery,
): Promise<Task[]> {
  const where: Prisma.TaskWhereInput = {
    AND: [
      taskScopeWhere(viewer),
      {
        assigneeId: query.assigneeId ?? { not: null },
        ...(query.jobRoleId ? { jobRoleId: query.jobRoleId } : {}),
        ...(query.projectId ? { projectId: query.projectId } : {}),
      },
    ],
  };
  const { repos } = ctx.data;
  const open =
    query.status === 'COMPLETED'
      ? []
      : await repos.tasks.list({
          ...where,
          status: query.status ?? { not: 'COMPLETED' },
        });
  const completed =
    query.status && query.status !== 'COMPLETED'
      ? []
      : await repos.tasks.list({ ...where, status: 'COMPLETED' }, COMPLETED_TASK_LIMIT);
  const rows = [...open, ...completed];
  const tracked = await trackedForTasks(
    repos,
    rows.map((t) => t.id),
    ctx.clock(),
  );
  return rows.map((t) => toTask(t, viewer, tracked(t.id)));
}

/** The employee's own tasks, each with their own "Working on" time (not an earlier assignee's). */
export async function listMyTasks(ctx: ServiceContext, userId: string): Promise<MyTask[]> {
  const rows = await ctx.data.repos.tasks.list({ assigneeId: userId });
  const tracked = await trackedForTasks(
    ctx.data.repos,
    rows.map((t) => t.id),
    ctx.clock(),
    userId,
  );
  return rows.map((t) => toMyTask(t, tracked(t.id)));
}

/**
 * O-3: the owner (or, Phase 14, a sub-admin inside their departments) sends one task, already
 * translated or typed by hand, to one employee.
 */
export async function createDirectTask(
  ctx: ServiceContext,
  viewer: WorkViewer,
  body: DirectTaskBody,
): Promise<Task> {
  const now = ctx.clock();
  const task = await ctx.data.transaction(async (repos) => {
    const employee = await findAssignableEmployee(repos, viewer, body.assigneeId);
    const created = await repos.tasks.create({
      title: body.title,
      descriptionTechnical: body.descriptionTechnical,
      descriptionOriginal: body.textOriginal,
      jobRoleId: employee.jobRoleId,
      priority: body.priority,
      source: 'DIRECT',
      assigneeId: body.assigneeId,
      assignedAt: now,
      createdById: viewer.userId,
      createdAt: now,
    });
    await repos.tasks.addEvent({
      taskId: created.id,
      fromStatus: null,
      toStatus: 'PENDING',
      byUserId: viewer.userId,
      at: now,
    });
    return created;
  });
  ctx.bus.emit('task:assigned', {
    taskId: task.id,
    assigneeId: body.assigneeId,
    previousAssigneeId: null,
    at: now.toISOString(),
  });
  return toTask(task, viewer, 0);
}

/**
 * The owner (or a sub-admin, in scope) edits a task that is not completed yet. A task the owner
 * sent is edited only by the owner (2026-12-21). If the owner sends it while a sub-admin is
 * saving, the assignee guard below refuses the save.
 */
export async function updateTask(
  ctx: ServiceContext,
  viewer: WorkViewer,
  id: string,
  patch: TaskPatchBody,
): Promise<Task> {
  const task = await findTask(ctx.data.repos, viewer, id);
  if (task.status === 'COMPLETED') {
    throw conflict('A completed task cannot be changed.', 'TASK_COMPLETED');
  }
  if (!mayEditSentTask(viewer, task.events.length > 0)) {
    throw new AppError(
      403,
      'OWNER_TASK',
      'The owner sent this task, so only the owner can edit it.',
    );
  }
  await assertJobRolesExist(ctx.data.repos, [patch.jobRoleId]);
  const updated = await ctx.data.transaction(async (repos) => {
    const row = await repos.tasks.updateGuarded(
      id,
      { status: task.status, assigneeId: task.assigneeId },
      patch,
    );
    if (!row) throw changedMeanwhile();
    // A change to work an employee already has, or any change by a sub-admin, is kept on
    // record (which fields, not the text).
    if (task.assigneeId !== null || viewer.kind === 'manager') {
      await repos.audit.record({
        actorUserId: viewer.userId,
        action: task.assigneeId !== null ? 'task.edited_after_sending' : 'task.edited_by_sub_admin',
        entity: 'task',
        entityId: id,
        meta: { fields: Object.keys(patch), assigneeId: task.assigneeId },
        at: ctx.clock(),
      });
    }
    return row;
  });
  ctx.bus.emit('work:changed', {
    taskId: id,
    projectId: task.projectId,
    userIds: [],
    at: ctx.clock().toISOString(),
  });
  return toTask(updated, viewer, await trackedOne(ctx, id));
}

/**
 * Phase 15, owner only (the route): a task's price in rupees for a freelancer, or none. Any
 * status (the price may be agreed after the work). Audited without the amount.
 */
export async function setTaskPrice(
  ctx: ServiceContext,
  viewer: WorkViewer,
  id: string,
  body: TaskPriceBody,
): Promise<Task> {
  const task = await findTask(ctx.data.repos, viewer, id);
  if (task.price === body.price) return toTask(task, viewer, await trackedOne(ctx, id));
  const updated = await ctx.data.transaction(async (repos) => {
    const row = await repos.tasks.updateGuarded(
      id,
      { status: task.status, assigneeId: task.assigneeId },
      { price: body.price },
    );
    if (!row) throw changedMeanwhile();
    await repos.audit.record({
      actorUserId: viewer.userId,
      action: 'task.price_changed',
      entity: 'task',
      entityId: id,
      // Never the amount (like salaries): only whether there was one and is one now.
      meta: { hadPrice: task.price !== null, hasPrice: body.price !== null },
      at: ctx.clock(),
    });
    return row;
  });
  ctx.bus.emit('work:changed', {
    taskId: id,
    projectId: task.projectId,
    userIds: [],
    at: ctx.clock().toISOString(),
  });
  return toTask(updated, viewer, await trackedOne(ctx, id));
}

/** Only unsent tasks can be deleted; a sent task is part of an employee's history. */
export async function deleteTask(
  ctx: ServiceContext,
  viewer: WorkViewer,
  id: string,
): Promise<void> {
  const task = await findTask(ctx.data.repos, viewer, id);
  const alreadySent = () =>
    conflict(
      'This task was already sent to a team member, so it cannot be deleted.',
      'TASK_ASSIGNED',
    );
  if (task.assigneeId !== null) throw alreadySent();
  await ctx.data.transaction(async (repos) => {
    if (!(await repos.tasks.deleteUnassigned(id))) throw alreadySent();
    // A sub-admin's delete is kept on record (the title, not the description).
    if (viewer.kind === 'manager') {
      await repos.audit.record({
        actorUserId: viewer.userId,
        action: 'task.deleted_by_sub_admin',
        entity: 'task',
        entityId: id,
        meta: { title: task.title, projectId: task.projectId },
        at: ctx.clock(),
      });
    }
  });
  // The task is gone: its writer is named here, the project's sub-admin is looked up.
  ctx.bus.emit('work:changed', {
    taskId: id,
    projectId: task.projectId,
    userIds: [task.createdById],
    at: ctx.clock().toISOString(),
  });
}

/**
 * O-2: send a task to an employee, or move it to another one (decided 2026-10-20). Either
 * way it starts again as Pending, and the change is logged. A sub-admin may do this for any
 * task in their scope, to themselves or an employee of their departments (Phase 14).
 */
export async function assignTask(
  ctx: ServiceContext,
  viewer: WorkViewer,
  id: string,
  body: AssignBody,
): Promise<Task> {
  const now = ctx.clock();
  const task = await findTask(ctx.data.repos, viewer, id);
  if (task.status === 'COMPLETED') {
    throw conflict('A completed task cannot be sent again.', 'TASK_COMPLETED');
  }
  if (task.assigneeId === body.assigneeId) {
    return toTask(task, viewer, await trackedOne(ctx, id)); // a repeated click
  }

  // Phase 15: a price was agreed with the person it is taken from; the owner sets it again.
  const clearPrice = task.assigneeId !== null && task.price !== null;
  const updated = await ctx.data.transaction(async (repos) => {
    // The one it is taken from: the same lock "Working on" takes first, so a pick in flight
    // either finishes before (and its entry is closed below) or sees the task gone.
    if (task.assigneeId !== null) await repos.sessions.lockUser(task.assigneeId);
    await findAssignableEmployee(repos, viewer, body.assigneeId);
    const row = await repos.tasks.updateGuarded(
      id,
      { status: task.status, assigneeId: task.assigneeId },
      {
        assigneeId: body.assigneeId,
        status: 'PENDING',
        blockedReason: null,
        assignedAt: now,
        ...(clearPrice ? { price: null } : {}),
      },
    );
    if (!row) throw changedMeanwhile();
    if (clearPrice) {
      await repos.audit.record({
        actorUserId: viewer.userId,
        action: 'task.price_changed',
        entity: 'task',
        entityId: id,
        // Never the amount.
        meta: { hadPrice: true, hasPrice: false, reason: 'reassigned' },
        at: now,
      });
    }
    await repos.tasks.addEvent({
      taskId: id,
      fromStatus: task.assigneeId === null ? null : task.status,
      toStatus: 'PENDING',
      byUserId: viewer.userId,
      note: task.assigneeId === null ? null : 'Reassigned',
      at: now,
    });
    // Phase 15: the one it was taken from is no longer working on it.
    if (task.assigneeId !== null) await repos.taskTime.closeOpenForTask(id, now);
    return row;
  });
  ctx.bus.emit('task:assigned', {
    taskId: id,
    assigneeId: body.assigneeId,
    previousAssigneeId: task.assigneeId,
    at: now.toISOString(),
  });
  return toTask(updated, viewer, await trackedOne(ctx, id));
}

/** E-3: only the assigned employee changes the status (decided 2026-10-20). */
export async function setTaskStatus(
  ctx: ServiceContext,
  userId: string,
  id: string,
  body: TaskStatusBody,
): Promise<MyTask> {
  const now = ctx.clock();
  const task = await ctx.data.repos.tasks.findById(id);
  // Someone else's task looks exactly like a missing one.
  if (!task || task.assigneeId !== userId) throw notFound('Task');
  if (task.status === body.status) return toMyTask(task, await trackedOne(ctx, id, userId)); // again
  if (!canEmployeeSetStatus(task.status, body.status)) {
    throw conflict('This status change is not possible.', 'INVALID_STATUS_CHANGE');
  }
  const reason = body.status === 'BLOCKED' ? (body.reason ?? null) : null;

  const updated = await ctx.data.transaction(async (repos) => {
    // The same lock "Working on" takes first: a pick in flight cannot open an entry on a task
    // that this change completes or blocks.
    await repos.sessions.lockUser(userId);
    const row = await repos.tasks.updateGuarded(
      id,
      { status: task.status, assigneeId: userId },
      {
        status: body.status,
        blockedReason: reason,
        completedAt: body.status === 'COMPLETED' ? now : null,
      },
    );
    if (!row) throw changedMeanwhile();
    await repos.tasks.addEvent({
      taskId: id,
      fromStatus: task.status,
      toStatus: body.status,
      byUserId: userId,
      note: reason,
      at: now,
    });
    // Phase 15: a completed or blocked task is no longer what a freelancer works on.
    if (body.status === 'COMPLETED' || body.status === 'BLOCKED') {
      await repos.taskTime.closeOpenForTask(id, now);
    }
    return row;
  });
  ctx.bus.emit('task:status-changed', {
    taskId: id,
    assigneeId: userId,
    from: task.status,
    to: body.status,
    at: now.toISOString(),
  });
  return toMyTask(updated, await trackedOne(ctx, id, userId));
}
