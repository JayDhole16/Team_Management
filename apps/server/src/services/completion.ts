import type {
  CompletionProject,
  CompletionQuery,
  CompletionRef,
  CompletionResult,
  CompletionStatus,
  CompletionSummary,
  CompletionTask,
  CompletionTotals,
  TaskPriority,
  TaskStatus,
  TaskStatusCounts,
} from '@lk/shared';
import { istMonthRange, type Range } from './hours';

/**
 * Phase 14, the Completion page: pure functions over the tasks in a viewer's scope. Counts,
 * percent done and the task list are all made from the same filtered rows, so the numbers
 * always match the task statuses.
 */

export interface CompletionRow {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  projectId: string | null;
  projectTitle: string | null;
  projectCreatedAt: Date | null;
  projectManagerName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  /** The assignee's department; for an unsent task, its job role's department. */
  departmentId: string | null;
  department: string | null;
  createdAt: Date;
  assignedAt: Date | null;
  completedAt: Date | null;
}

/** An unsent task is always PENDING in the database; here it is UNASSIGNED ("Not sent"). */
export function completionStatus(row: CompletionRow): CompletionStatus {
  return row.assigneeId === null ? 'UNASSIGNED' : row.status;
}

function isDone(row: CompletionRow): row is CompletionRow & { completedAt: Date } {
  return row.status === 'COMPLETED' && row.completedAt !== null;
}

/**
 * Month rule (decided 2026-12-10): a task belongs to a month when it was completed in it, or
 * when it is not completed yet and was created before the month ended.
 */
export function inMonth(row: CompletionRow, range: Range): boolean {
  if (isDone(row)) return row.completedAt >= range.start && row.completedAt < range.end;
  return row.createdAt < range.end;
}

/** Seconds from the last send to completion; null while not completed. */
export function doneSeconds(row: CompletionRow): number | null {
  if (!isDone(row) || row.assignedAt === null) return null;
  return Math.max(0, Math.floor((row.completedAt.getTime() - row.assignedAt.getTime()) / 1000));
}

export interface CompletionFilters extends Omit<CompletionQuery, 'month'> {
  range: Range | null;
}

export function matchesFilters(row: CompletionRow, f: CompletionFilters): boolean {
  if (f.departmentId && row.departmentId !== f.departmentId) return false;
  if (f.employeeId && row.assigneeId !== f.employeeId) return false;
  if (f.projectId && row.projectId !== f.projectId) return false;
  if (f.status && completionStatus(row) !== f.status) return false;
  if (f.range && !inMonth(row, f.range)) return false;
  return true;
}

/** Completed / all, rounded down, so 100% means every task is done. 0 for no tasks. */
export function percentDone(completed: number, total: number): number {
  return total === 0 ? 0 : Math.floor((completed * 100) / total);
}

export function totals(rows: readonly CompletionRow[]): CompletionTotals {
  const counts: TaskStatusCounts = {
    UNASSIGNED: 0,
    PENDING: 0,
    IN_PROGRESS: 0,
    BLOCKED: 0,
    COMPLETED: 0,
  };
  for (const row of rows) counts[completionStatus(row)] += 1;
  return { counts, total: rows.length, percentDone: percentDone(counts.COMPLETED, rows.length) };
}

export function summarize(rows: readonly CompletionRow[]): CompletionSummary {
  const done = rows.map(doneSeconds).filter((s): s is number => s !== null);
  const avg = done.length === 0 ? null : Math.round(done.reduce((a, b) => a + b, 0) / done.length);
  return { ...totals(rows), avgDoneSec: avg };
}

/** One row per project that has tasks in the set; newest project first. */
export function projectRows(rows: readonly CompletionRow[]): CompletionProject[] {
  const groups = new Map<string, CompletionRow[]>();
  for (const row of rows) {
    if (row.projectId === null) continue;
    const list = groups.get(row.projectId);
    if (list) list.push(row);
    else groups.set(row.projectId, [row]);
  }
  return [...groups.entries()]
    .map(([id, list]) => ({ id, first: list[0] as CompletionRow, list }))
    .sort(
      (a, b) =>
        (b.first.projectCreatedAt?.getTime() ?? 0) - (a.first.projectCreatedAt?.getTime() ?? 0) ||
        a.id.localeCompare(b.id),
    )
    .map(({ id, first, list }) => ({
      id,
      title: first.projectTitle ?? '',
      managerName: first.projectManagerName,
      ...totals(list),
    }));
}

/** The latest thing that happened to a task: completed, else sent, else written. */
function lastActivity(row: CompletionRow): number {
  return (row.completedAt ?? row.assignedAt ?? row.createdAt).getTime();
}

/** A listed task before its "Working on" time is added (completion.service.ts, Phase 15). */
export type CompletionTaskBase = Omit<CompletionTask, 'trackedMs'>;

/** Newest activity first, at most `limit`. */
export function taskRows(rows: readonly CompletionRow[], limit: number): CompletionTaskBase[] {
  return [...rows]
    .sort((a, b) => lastActivity(b) - lastActivity(a) || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((row) => ({
      id: row.id,
      title: row.title,
      status: completionStatus(row),
      priority: row.priority,
      projectId: row.projectId,
      projectTitle: row.projectTitle,
      assigneeId: row.assigneeId,
      assigneeName: row.assigneeName,
      departmentId: row.departmentId,
      department: row.department,
      createdAt: row.createdAt.toISOString(),
      assignedAt: row.assignedAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      doneSec: doneSeconds(row),
    }));
}

/** Distinct `{id, name}` pairs, sorted by name. */
export function distinctRefs(
  rows: readonly CompletionRow[],
  pick: (row: CompletionRow) => { id: string | null; name: string | null },
): CompletionRef[] {
  const seen = new Map<string, string>();
  for (const row of rows) {
    const { id, name } = pick(row);
    if (id !== null && name !== null && !seen.has(id)) seen.set(id, name);
  }
  return [...seen.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * The Completion answer for the rows of one viewer's scope. Filters only narrow that scope: an
 * id outside it simply matches nothing. The counts, the project rows and the list come from the
 * same filtered rows (before the list is cut at `limit`); the filter choices come from the
 * whole scope, so they do not vanish while a filter is on.
 */
export function buildCompletion(
  rows: readonly CompletionRow[],
  query: CompletionQuery,
  opts: { limit: number; team: boolean },
): Omit<CompletionResult, 'viewer' | 'tasks'> & { tasks: CompletionTaskBase[] } {
  const { month, ...filters } = query;
  const range = month ? istMonthRange(month) : null;
  const filtered = rows.filter((row) => matchesFilters(row, { ...filters, range }));
  return {
    month: month ?? null,
    summary: summarize(filtered),
    projects: projectRows(filtered),
    tasks: taskRows(filtered, opts.limit),
    truncated: filtered.length > opts.limit,
    options: {
      departments: distinctRefs(rows, (r) => ({ id: r.departmentId, name: r.department })),
      employees: opts.team
        ? distinctRefs(rows, (r) => ({ id: r.assigneeId, name: r.assigneeName }))
        : [],
      projects: distinctRefs(rows, (r) => ({ id: r.projectId, name: r.projectTitle })),
    },
  };
}
