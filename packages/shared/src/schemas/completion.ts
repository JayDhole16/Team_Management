import { z } from 'zod';
import { TaskPrioritySchema } from './ai';
import { IdSchema } from './common';
import { MonthSchema } from './reports';
import { TaskStatusCountsSchema } from './tasks';

/**
 * Phase 14: the Completion page. The owner sees every task, a sub-admin their scope (their
 * direct tasks, tasks of their departments' employees, their own, and every task of a project
 * they run), an employee only their own tasks. Filters only narrow that scope.
 */

/** A task status, or `UNASSIGNED` for a task that was not sent yet. */
export const CompletionStatusSchema = z.enum([
  'UNASSIGNED',
  'PENDING',
  'IN_PROGRESS',
  'BLOCKED',
  'COMPLETED',
]);
export type CompletionStatus = z.infer<typeof CompletionStatusSchema>;

/**
 * GET /completion. Without `month`: all time. With a month (Asia/Kolkata): the tasks completed
 * in it, plus the tasks not completed yet that were created by its end (decided 2026-12-10).
 */
export const CompletionQuerySchema = z
  .object({
    month: MonthSchema.optional(),
    departmentId: IdSchema.optional(),
    employeeId: IdSchema.optional(),
    projectId: IdSchema.optional(),
    status: CompletionStatusSchema.optional(),
  })
  .strict();
export type CompletionQuery = z.infer<typeof CompletionQuerySchema>;

export const CompletionViewerSchema = z.enum(['OWNER', 'MANAGER', 'EMPLOYEE']);
export type CompletionViewer = z.infer<typeof CompletionViewerSchema>;

export const CompletionRefSchema = z.object({ id: IdSchema, name: z.string() });
export type CompletionRef = z.infer<typeof CompletionRefSchema>;

export const CompletionTaskSchema = z.object({
  id: IdSchema,
  title: z.string(),
  status: CompletionStatusSchema,
  priority: TaskPrioritySchema,
  projectId: IdSchema.nullable(),
  projectTitle: z.string().nullable(),
  assigneeId: IdSchema.nullable(),
  assigneeName: z.string().nullable(),
  /** The assignee's department; for an unsent task, its job role's department. */
  departmentId: IdSchema.nullable(),
  department: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** The last time it was sent (a reassign restarts it). */
  assignedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  /** Seconds from `assignedAt` to `completedAt`; null while not completed. */
  doneSec: z.number().int().nonnegative().nullable(),
  /**
   * Phase 15: a freelancer's counted "Working on" time, in ms (0 when none). An employee sees
   * only their own time on the task, the owner and sub-admins everyone's.
   */
  trackedMs: z.number().int().nonnegative(),
});
export type CompletionTask = z.infer<typeof CompletionTaskSchema>;

/** Counts over a set of tasks. `percentDone` = completed / total, rounded down (0 when empty). */
export const CompletionTotalsSchema = z.object({
  counts: TaskStatusCountsSchema,
  total: z.number().int().nonnegative(),
  percentDone: z.number().int().min(0).max(100),
});
export type CompletionTotals = z.infer<typeof CompletionTotalsSchema>;

export const CompletionSummarySchema = CompletionTotalsSchema.extend({
  /** Average seconds from sent to completed over the completed tasks; null when none. */
  avgDoneSec: z.number().int().nonnegative().nullable(),
});
export type CompletionSummary = z.infer<typeof CompletionSummarySchema>;

export const CompletionProjectSchema = CompletionTotalsSchema.extend({
  id: IdSchema,
  title: z.string(),
  managerName: z.string().nullable(),
});
export type CompletionProject = z.infer<typeof CompletionProjectSchema>;

export const CompletionResultSchema = z.object({
  viewer: CompletionViewerSchema,
  month: MonthSchema.nullable(),
  summary: CompletionSummarySchema,
  /** Projects with at least one task in the filtered set (counts over those tasks only). */
  projects: z.array(CompletionProjectSchema),
  /** Newest first, at most `COMPLETION_TASK_LIMIT`; the counts above cover every task. */
  tasks: z.array(CompletionTaskSchema),
  truncated: z.boolean(),
  /** Filter choices from the viewer's whole scope (before the filters). */
  options: z.object({
    departments: z.array(CompletionRefSchema),
    employees: z.array(CompletionRefSchema),
    projects: z.array(CompletionRefSchema),
  }),
});
export type CompletionResult = z.infer<typeof CompletionResultSchema>;

export const COMPLETION_TASK_LIMIT = 500;
