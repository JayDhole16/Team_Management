import type {
  Project,
  ProjectCreateBody,
  ProjectDetail,
  ProjectManagerBody,
  ProjectPatchBody,
  ProjectTasksBody,
  Task,
  TaskCreateBody,
  TaskStatusCounts,
} from '@lk/shared';
import type { TaskStatus } from '../generated/prisma/client';
import { badRequest, notFound } from '../lib/errors';
import type { Repos } from '../repositories';
import { projectScopeWhere } from '../repositories/project.repository';
import type { ServiceContext } from './context';
import { emptyTaskCounts, toProject, toTask } from './mappers';
import { trackedForTasks } from './task-time.service';
import type { WorkViewer } from './viewer';

/** Every job role id that is set must exist. */
export async function assertJobRolesExist(
  repos: Repos,
  ids: readonly (string | null | undefined)[],
): Promise<void> {
  for (const id of new Set(ids)) {
    if (id && !(await repos.jobRoles.findById(id))) {
      throw badRequest('Unknown job role', 'UNKNOWN_JOB_ROLE');
    }
  }
}

function countStatuses(
  rows: readonly { status: TaskStatus; assigneeId: string | null }[],
): TaskStatusCounts {
  const counts = emptyTaskCounts();
  for (const row of rows) {
    // An unsent task is always PENDING; count it separately so the owner sees what is left.
    counts[row.assigneeId === null ? 'UNASSIGNED' : row.status] += 1;
  }
  return counts;
}

/** Outside the viewer's projects it looks exactly like a missing one. */
async function findProject(repos: Repos, viewer: WorkViewer, id: string) {
  const project = await repos.projects.findIn(id, projectScopeWhere(viewer));
  if (!project) throw notFound('Project');
  return project;
}

/** The whole project, every task included (a sub-admin's project too, decided 2026-12-10). */
async function projectDetail(
  repos: Repos,
  viewer: WorkViewer,
  id: string,
  now: Date,
): Promise<ProjectDetail> {
  const project = await findProject(repos, viewer, id);
  const tasks = await repos.tasks.listByProject(id);
  // Phase 15: the counted "Working on" time per task.
  const tracked = await trackedForTasks(
    repos,
    tasks.map((t) => t.id),
    now,
  );
  return {
    ...toProject(project, countStatuses(tasks), viewer),
    tasks: tasks.map((t) => toTask(t, viewer, tracked(t.id))),
  };
}

/** Phase 14: the owner's and the project's sub-admin's pages refresh (`task:changed`). */
function announceWork(ctx: ServiceContext, taskId: string | null, projectId: string): void {
  ctx.bus.emit('work:changed', { taskId, projectId, userIds: [], at: ctx.clock().toISOString() });
}

/**
 * The owner or a sub-admin saves a reviewed project (from the AI breakdown, or typed by hand
 * when the AI is offline) with its unsent tasks, in one transaction. A sub-admin's project is
 * theirs to run (Phase 14).
 */
export async function createProject(
  ctx: ServiceContext,
  viewer: WorkViewer,
  body: ProjectCreateBody,
): Promise<ProjectDetail> {
  const now = ctx.clock();
  await assertJobRolesExist(
    ctx.data.repos,
    body.tasks.map((t) => t.jobRoleId),
  );
  const detail = await ctx.data.transaction(async (repos) => {
    const project = await repos.projects.create({
      title: body.title,
      briefOriginal: body.briefOriginal || null,
      summaryTechnical: body.summaryTechnical,
      createdById: viewer.userId,
      managerId: viewer.kind === 'manager' ? viewer.userId : null,
      createdAt: now,
    });
    for (const [index, task] of body.tasks.entries()) {
      await repos.tasks.create({
        ...task,
        projectId: project.id,
        createdById: viewer.userId,
        // Explicit and 1 ms apart: the database's now() is the same for the whole
        // transaction, and the project page lists tasks in the order they were written.
        createdAt: new Date(now.getTime() + index),
      });
    }
    return projectDetail(repos, viewer, project.id, now);
  });
  announceWork(ctx, null, detail.id);
  return detail;
}

export async function listProjects(ctx: ServiceContext, viewer: WorkViewer): Promise<Project[]> {
  const projects = await ctx.data.repos.projects.list(projectScopeWhere(viewer));
  const rows = await ctx.data.repos.tasks.statusesForProjects(projects.map((p) => p.id));
  return projects.map((project) =>
    toProject(project, countStatuses(rows.filter((r) => r.projectId === project.id)), viewer),
  );
}

export function getProject(
  ctx: ServiceContext,
  viewer: WorkViewer,
  id: string,
): Promise<ProjectDetail> {
  return projectDetail(ctx.data.repos, viewer, id, ctx.clock());
}

export async function updateProject(
  ctx: ServiceContext,
  viewer: WorkViewer,
  id: string,
  patch: ProjectPatchBody,
): Promise<ProjectDetail> {
  await findProject(ctx.data.repos, viewer, id);
  await ctx.data.transaction(async (repos) => {
    await repos.projects.update(id, patch);
    // A sub-admin's change is kept on record (which fields, not the text).
    if (viewer.kind === 'manager') {
      await repos.audit.record({
        actorUserId: viewer.userId,
        action: 'project.edited_by_sub_admin',
        entity: 'project',
        entityId: id,
        meta: { fields: Object.keys(patch) },
        at: ctx.clock(),
      });
    }
  });
  announceWork(ctx, null, id);
  return projectDetail(ctx.data.repos, viewer, id, ctx.clock());
}

/** The owner or the project's sub-admin adds a task by hand. It starts unsent. */
export async function addProjectTask(
  ctx: ServiceContext,
  viewer: WorkViewer,
  projectId: string,
  body: TaskCreateBody,
): Promise<Task> {
  await findProject(ctx.data.repos, viewer, projectId);
  await assertJobRolesExist(ctx.data.repos, [body.jobRoleId]);
  const task = await ctx.data.repos.tasks.create({
    ...body,
    projectId,
    createdById: viewer.userId,
    createdAt: ctx.clock(),
  });
  announceWork(ctx, task.id, projectId);
  return toTask(task, viewer, 0);
}

/**
 * Several reviewed tasks at once (the AI's plan for a project that has none, e.g. one made from a
 * client's request): all are saved or none, unsent, in the order they were written.
 */
export async function addProjectTasks(
  ctx: ServiceContext,
  viewer: WorkViewer,
  projectId: string,
  body: ProjectTasksBody,
): Promise<ProjectDetail> {
  const now = ctx.clock();
  await findProject(ctx.data.repos, viewer, projectId);
  await assertJobRolesExist(
    ctx.data.repos,
    body.tasks.map((t) => t.jobRoleId),
  );
  const detail = await ctx.data.transaction(async (repos) => {
    for (const [index, task] of body.tasks.entries()) {
      await repos.tasks.create({
        ...task,
        projectId,
        createdById: viewer.userId,
        // 1 ms apart, as in createProject: the page lists tasks in the order written.
        createdAt: new Date(now.getTime() + index),
      });
    }
    return projectDetail(repos, viewer, projectId, now);
  });
  announceWork(ctx, null, projectId);
  return detail;
}

/**
 * Phase 14, owner only: give a project to a sub-admin (an active employee with access to at
 * least one department that is not archived), or take it back (`null`). Audited. Both the old
 * and the new sub-admin's pages refresh.
 */
export async function setProjectManager(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: ProjectManagerBody,
): Promise<ProjectDetail> {
  const owner = { kind: 'owner', userId: ownerId } as const;
  const now = ctx.clock();
  const { before, detail } = await ctx.data.transaction(async (repos) => {
    const project = await findProject(repos, owner, id);
    if (body.managerId !== null && body.managerId !== project.managerId) {
      // Locks the employee's row, so a Remove at the same moment cannot interleave.
      await repos.users.lockRow(body.managerId);
      const user = await repos.users.findById(body.managerId);
      const grants = user ? await repos.departments.managedBy(user.id) : [];
      if (!user || user.role !== 'EMPLOYEE' || user.status !== 'ACTIVE' || grants.length === 0) {
        throw badRequest('Choose a team member with sub-admin access.', 'INVALID_MANAGER');
      }
    }
    if (body.managerId !== project.managerId) {
      await repos.projects.update(id, { managerId: body.managerId });
      await repos.audit.record({
        actorUserId: ownerId,
        action: 'project.manager_changed',
        entity: 'project',
        entityId: id,
        meta: { from: project.managerId, to: body.managerId },
        at: now,
      });
    }
    return {
      before: project.managerId,
      detail: await projectDetail(repos, owner, id, ctx.clock()),
    };
  });
  for (const userId of new Set([before, body.managerId])) {
    if (userId && before !== body.managerId) ctx.bus.emit('team:access-changed', { userId });
  }
  return detail;
}
