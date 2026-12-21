import { z } from 'zod';
import { TaskPrioritySchema } from './ai';
import { IdSchema, safeText } from './common';

export const TaskStatusSchema = z.enum(['PENDING', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

/** Board / tab order. */
export const TASK_STATUSES: readonly TaskStatus[] = [
  'PENDING',
  'IN_PROGRESS',
  'BLOCKED',
  'COMPLETED',
];

/** AI_BREAKDOWN: from the AI breakdown of a brief. MANUAL: typed by the owner inside a
 *  project. DIRECT: a direct task to one employee, without a project. */
export const TaskSourceSchema = z.enum(['AI_BREAKDOWN', 'MANUAL', 'DIRECT']);
export type TaskSource = z.infer<typeof TaskSourceSchema>;

// --- Employee status changes (decided 2026-10-20: only the assignee changes the status) ---

export type TaskActionKey = 'start' | 'block' | 'resume' | 'complete' | 'reopen';

export interface TaskAction {
  key: TaskActionKey;
  label: string;
  to: TaskStatus;
}

const ACTIONS: Record<TaskActionKey, TaskAction> = {
  start: { key: 'start', label: 'Start', to: 'IN_PROGRESS' },
  block: { key: 'block', label: 'Mark blocked', to: 'BLOCKED' },
  resume: { key: 'resume', label: 'Resume', to: 'IN_PROGRESS' },
  complete: { key: 'complete', label: 'Complete', to: 'COMPLETED' },
  reopen: { key: 'reopen', label: 'Reopen', to: 'IN_PROGRESS' },
};

const ACTIONS_BY_STATUS: Record<TaskStatus, readonly TaskActionKey[]> = {
  PENDING: ['start', 'block', 'complete'],
  IN_PROGRESS: ['block', 'complete'],
  BLOCKED: ['resume', 'complete'],
  COMPLETED: ['reopen'],
};

/** The buttons the assigned employee sees for a task in `status`. */
export function employeeTaskActions(status: TaskStatus): TaskAction[] {
  return ACTIONS_BY_STATUS[status].map((key) => ACTIONS[key]);
}

/** The server accepts exactly the changes the buttons offer. */
export function canEmployeeSetStatus(from: TaskStatus, to: TaskStatus): boolean {
  return employeeTaskActions(from).some((action) => action.to === to);
}

// --- Request bodies ---

const text = safeText;

const TaskTitleSchema = text(2, 200);
const TaskDescriptionSchema = text(1, 4000);
export const ProjectTitleSchema = text(2, 200);
export const ProjectSummarySchema = text(1, 4000);
export const BLOCKED_REASON_MIN = 3;
export const BLOCKED_REASON_MAX = 500;
export const PROJECT_MAX_TASKS = 40;

export const TaskCreateBodySchema = z
  .object({
    title: TaskTitleSchema,
    descriptionTechnical: TaskDescriptionSchema,
    jobRoleId: IdSchema.nullable(),
    priority: TaskPrioritySchema,
    source: z.enum(['AI_BREAKDOWN', 'MANUAL']),
  })
  .strict();
export type TaskCreateBody = z.infer<typeof TaskCreateBodySchema>;

export const ProjectCreateBodySchema = z
  .object({
    title: ProjectTitleSchema,
    /** The owner's own words; optional for a project typed by hand. */
    briefOriginal: text(0, 3000).nullable().optional(),
    summaryTechnical: ProjectSummarySchema,
    tasks: z.array(TaskCreateBodySchema).max(PROJECT_MAX_TASKS),
  })
  .strict();
export type ProjectCreateBody = z.infer<typeof ProjectCreateBodySchema>;

/** POST /projects/:id/tasks/bulk: several reviewed tasks at once (all are saved, or none). */
export const ProjectTasksBodySchema = z
  .object({ tasks: z.array(TaskCreateBodySchema).min(1).max(PROJECT_MAX_TASKS) })
  .strict();
export type ProjectTasksBody = z.infer<typeof ProjectTasksBodySchema>;

export const ProjectPatchBodySchema = z
  .object({
    title: ProjectTitleSchema.optional(),
    summaryTechnical: ProjectSummarySchema.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type ProjectPatchBody = z.infer<typeof ProjectPatchBodySchema>;

export const TaskPatchBodySchema = z
  .object({
    title: TaskTitleSchema.optional(),
    descriptionTechnical: TaskDescriptionSchema.optional(),
    jobRoleId: IdSchema.nullable().optional(),
    priority: TaskPrioritySchema.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type TaskPatchBody = z.infer<typeof TaskPatchBodySchema>;

export const AssignBodySchema = z.object({ assigneeId: IdSchema }).strict();
export type AssignBody = z.infer<typeof AssignBodySchema>;

/** Phase 15: a task's price in whole rupees (for freelancers), up to 1 crore. */
export const TASK_PRICE_MAX = 10_000_000;

/** PUT /tasks/:id/price (owner only): the price, or null to clear it. Any task status. */
export const TaskPriceBodySchema = z
  .object({ price: z.number().int().min(0).max(TASK_PRICE_MAX).nullable() })
  .strict();
export type TaskPriceBody = z.infer<typeof TaskPriceBodySchema>;

/** PUT /me/working-on (freelancers, web and agent): the task they work on now, or none. */
export const WorkingOnBodySchema = z.object({ taskId: IdSchema.nullable() }).strict();
export type WorkingOnBody = z.infer<typeof WorkingOnBodySchema>;

/** PUT /projects/:id/manager (owner only, Phase 14): give the project to a sub-admin, or take it back. */
export const ProjectManagerBodySchema = z.object({ managerId: IdSchema.nullable() }).strict();
export type ProjectManagerBody = z.infer<typeof ProjectManagerBodySchema>;

export const DirectTaskBodySchema = z
  .object({
    assigneeId: IdSchema,
    /** What the owner wrote in plain words. */
    textOriginal: text(3, 2000),
    title: TaskTitleSchema,
    descriptionTechnical: TaskDescriptionSchema,
    priority: TaskPrioritySchema,
  })
  .strict();
export type DirectTaskBody = z.infer<typeof DirectTaskBodySchema>;

export const TaskStatusBodySchema = z
  .object({
    status: TaskStatusSchema,
    reason: text(0, BLOCKED_REASON_MAX).optional(),
  })
  .strict()
  .refine((body) => body.status !== 'BLOCKED' || (body.reason?.length ?? 0) >= BLOCKED_REASON_MIN, {
    message: 'Say why the task is blocked',
    path: ['reason'],
  });
export type TaskStatusBody = z.infer<typeof TaskStatusBodySchema>;

export const TaskListQuerySchema = z
  .object({
    assigneeId: IdSchema.optional(),
    status: TaskStatusSchema.optional(),
    jobRoleId: IdSchema.optional(),
    projectId: IdSchema.optional(),
  })
  .strict();
export type TaskListQuery = z.infer<typeof TaskListQuerySchema>;

// --- Responses ---

export const TaskProjectRefSchema = z.object({
  id: IdSchema,
  title: z.string(),
  summaryTechnical: z.string(),
});
export type TaskProjectRef = z.infer<typeof TaskProjectRefSchema>;

/** Who wrote the task: the owner or (Phase 14) a sub-admin. */
export const TaskCreatorSchema = z.object({ name: z.string(), owner: z.boolean() });
export type TaskCreator = z.infer<typeof TaskCreatorSchema>;

/** What the assigned employee sees. */
export const MyTaskSchema = z.object({
  id: IdSchema,
  title: z.string(),
  descriptionTechnical: z.string(),
  jobRoleId: IdSchema.nullable(),
  priority: TaskPrioritySchema,
  status: TaskStatusSchema,
  source: TaskSourceSchema,
  blockedReason: z.string().nullable(),
  assignedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
  project: TaskProjectRefSchema.nullable(),
  createdBy: TaskCreatorSchema,
  /**
   * Phase 15: the price in rupees. The owner sees it; an employee only on their own tasks and
   * only when they are a freelancer; a sub-admin never (always null).
   */
  price: z.number().int().nullable(),
  /** Phase 15: counted time with this task picked under "Working on" (freelancers), in ms. */
  trackedMs: z.number().int().min(0),
});
export type MyTask = z.infer<typeof MyTaskSchema>;

/** What the owner (and, Phase 14, a sub-admin within their scope) sees. */
export const TaskSchema = MyTaskSchema.extend({
  projectId: IdSchema.nullable(),
  /** Null for a sub-admin unless they wrote it (the sender's own words). */
  descriptionOriginal: z.string().nullable(),
  assigneeId: IdSchema.nullable(),
  assigneeName: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** Whether this viewer may edit it: not completed, and for a sub-admin never sent by the owner. */
  canEdit: z.boolean(),
});
export type Task = z.infer<typeof TaskSchema>;

export const TaskStatusCountsSchema = z.object({
  UNASSIGNED: z.number().int(),
  PENDING: z.number().int(),
  IN_PROGRESS: z.number().int(),
  BLOCKED: z.number().int(),
  COMPLETED: z.number().int(),
});
export type TaskStatusCounts = z.infer<typeof TaskStatusCountsSchema>;

export const ProjectSchema = z.object({
  id: IdSchema,
  title: z.string(),
  /** Null for a sub-admin unless they wrote it (the writer's own words). */
  briefOriginal: z.string().nullable(),
  summaryTechnical: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  counts: TaskStatusCountsSchema,
  /** Phase 14: the sub-admin who runs it; null when it is the owner's alone. */
  managerId: IdSchema.nullable(),
  managerName: z.string().nullable(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const ProjectDetailSchema = ProjectSchema.extend({ tasks: z.array(TaskSchema) });
export type ProjectDetail = z.infer<typeof ProjectDetailSchema>;

/** A task a freelancer can pick under "Working on": their own, Pending or In progress. */
export const WorkingOnChoiceSchema = z.object({
  id: IdSchema,
  title: z.string(),
  status: TaskStatusSchema,
  projectTitle: z.string().nullable(),
});
export type WorkingOnChoice = z.infer<typeof WorkingOnChoiceSchema>;

/** GET /me/working-on: what the freelancer works on now (only while a session is open). */
export const WorkingOnSchema = z.object({
  current: z
    .object({
      taskId: IdSchema,
      title: z.string(),
      since: z.iso.datetime(),
      /** Counted time on this task so far (all sessions), in ms. */
      trackedMs: z.number().int().min(0),
    })
    .nullable(),
  /** False when no session is open: picking needs Start day (or Resume) first. */
  sessionOpen: z.boolean(),
  choices: z.array(WorkingOnChoiceSchema),
});
export type WorkingOn = z.infer<typeof WorkingOnSchema>;
