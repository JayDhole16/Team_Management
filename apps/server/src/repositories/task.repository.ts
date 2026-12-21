import type { Prisma, TaskStatus } from '../generated/prisma/client';
import type { TaskViewer } from '../lib/viewer';
import type { Db } from './index';

/**
 * What every task read returns: the project summary, the assignee's and the writer's name, and
 * whether the owner ever sent it (`events`: at most one row; the owner's only events are sends).
 */
export const taskInclude = {
  project: { select: { id: true, title: true, summaryTechnical: true, managerId: true } },
  assignee: { select: { name: true, workType: true } },
  createdBy: { select: { name: true, role: true } },
  events: { where: { byUser: { role: 'OWNER' } }, select: { id: true }, take: 1 },
} satisfies Prisma.TaskInclude;

export type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

/**
 * Phase 14: the tasks a viewer may see (and, for the owner and a sub-admin, change). One
 * `where`, so every list and every lookup by id uses the same rule; outside it is a 404.
 */
export function taskScopeWhere(viewer: TaskViewer): Prisma.TaskWhereInput {
  switch (viewer.kind) {
    case 'owner':
      return {};
    case 'employee':
      return { assigneeId: viewer.userId };
    case 'manager':
      return {
        OR: [
          // Their direct tasks. Tasks they wrote in a project follow the project: when the owner
          // takes it back or gives it to someone else, they leave with it (security review).
          { createdById: viewer.userId, projectId: null },
          { assigneeId: viewer.userId },
          { assignee: { jobRole: { departmentId: { in: [...viewer.departmentIds] } } } },
          // A project the owner gave them: the whole project (decided 2026-12-10).
          { project: { managerId: viewer.userId } },
        ],
      };
  }
}

/** Just what the Completion page needs, for every task in a viewer's scope. */
const completionSelect = {
  id: true,
  title: true,
  status: true,
  priority: true,
  projectId: true,
  assigneeId: true,
  createdAt: true,
  assignedAt: true,
  completedAt: true,
  project: {
    select: { title: true, createdAt: true, manager: { select: { name: true } } },
  },
  assignee: {
    select: {
      name: true,
      jobRole: { select: { departmentId: true, department: { select: { name: true } } } },
    },
  },
  jobRole: { select: { departmentId: true, department: { select: { name: true } } } },
} satisfies Prisma.TaskSelect;

export type CompletionTaskRow = Prisma.TaskGetPayload<{ select: typeof completionSelect }>;

export function createTaskRepository(db: Db) {
  return {
    create: (data: Prisma.TaskUncheckedCreateInput): Promise<TaskRow> =>
      db.task.create({ data, include: taskInclude }),

    findById: (id: string): Promise<TaskRow | null> =>
      db.task.findUnique({ where: { id }, include: taskInclude }),

    /** The task, only when it is inside this `where` (a viewer's scope). */
    findIn: (id: string, scope: Prisma.TaskWhereInput): Promise<TaskRow | null> =>
      db.task.findFirst({ where: { AND: [{ id }, scope] }, include: taskInclude }),

    /**
     * Updates only while the task still has `expected` status and assignee, so two
     * concurrent changes cannot both win. Returns null when the guard did not match.
     */
    async updateGuarded(
      id: string,
      expected: { status: TaskStatus; assigneeId: string | null },
      data: Prisma.TaskUncheckedUpdateManyInput,
    ): Promise<TaskRow | null> {
      const { count } = await db.task.updateMany({ where: { id, ...expected }, data });
      if (count === 0) return null;
      return db.task.findUnique({ where: { id }, include: taskInclude });
    },

    /** Deletes the task only while it is unsent. Returns whether it was deleted. */
    /**
     * Phase 14: who should hear that a task or project changed (`task:changed`), besides the
     * owner: the task's writer, the project's sub-admin, the employees doing it (its assignee and
     * any `employeeIds`, e.g. the one it was taken from) and their departments. Ids only.
     */
    async changeAudience(target: {
      taskId: string | null;
      projectId: string | null;
      employeeIds: readonly string[];
    }): Promise<{ userIds: string[]; departmentIds: string[] }> {
      const task = target.taskId
        ? await db.task.findUnique({
            where: { id: target.taskId },
            select: {
              createdById: true,
              assigneeId: true,
              project: { select: { managerId: true } },
            },
          })
        : null;
      const project =
        target.projectId && !task?.project
          ? await db.project.findUnique({
              where: { id: target.projectId },
              select: { managerId: true },
            })
          : null;
      const present = (v: string | null | undefined): v is string => typeof v === 'string';
      const employeeIds = [...new Set([...target.employeeIds, task?.assigneeId].filter(present))];
      const people = employeeIds.length
        ? await db.user.findMany({
            where: { id: { in: employeeIds } },
            select: { jobRole: { select: { departmentId: true } } },
          })
        : [];
      return {
        userIds: [
          ...new Set(
            [
              task?.createdById,
              task?.project?.managerId ?? project?.managerId,
              ...employeeIds,
            ].filter(present),
          ),
        ],
        departmentIds: [...new Set(people.map((p) => p.jobRole?.departmentId).filter(present))],
      };
    },

    async deleteUnassigned(id: string): Promise<boolean> {
      const { count } = await db.task.deleteMany({ where: { id, assigneeId: null } });
      return count > 0;
    },

    list: (where: Prisma.TaskWhereInput, take?: number): Promise<TaskRow[]> =>
      db.task.findMany({
        where,
        include: taskInclude,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        ...(take ? { take } : {}),
      }),

    /** Tasks of a project in the order they were created. */
    listByProject: (projectId: string): Promise<TaskRow[]> =>
      db.task.findMany({
        where: { projectId },
        include: taskInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),

    /** Just enough to count tasks per project and status. */
    statusesForProjects: (projectIds: string[]) =>
      db.task.findMany({
        where: { projectId: { in: projectIds } },
        select: { projectId: true, status: true, assigneeId: true },
      }),

    /** Every task in a viewer's scope, with only the Completion page's fields. */
    listForCompletion: (scope: Prisma.TaskWhereInput): Promise<CompletionTaskRow[]> =>
      db.task.findMany({ where: scope, select: completionSelect }),

    addEvent: (data: Prisma.TaskStatusEventUncheckedCreateInput) =>
      db.taskStatusEvent.create({ data }),

    listEvents: (taskId: string) =>
      db.taskStatusEvent.findMany({ where: { taskId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] }),
  };
}
