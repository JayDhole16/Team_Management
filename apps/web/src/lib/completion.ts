import {
  CompletionStatusSchema,
  IdSchema,
  MonthSchema,
  type CompletionQuery,
  type CompletionStatus,
  type TaskStatusCounts,
} from '@lk/shared';
import type { Tone } from '../components/ui';
import { TASK_STATUS } from './labels';

/**
 * Phase 14, the Completion page's filters, kept in the address so a reload or a shared link
 * shows the same view. No `month` in the address means this month; `month=all` means all time.
 */
export interface CompletionFilters {
  /** 'YYYY-MM' or 'all'. */
  month: string;
  departmentId: string;
  employeeId: string;
  projectId: string;
  status: CompletionStatus | '';
}

export const ALL_TIME = 'all';

export function readCompletionFilters(
  params: URLSearchParams,
  thisMonth: string,
): CompletionFilters {
  const month = params.get('month');
  const status = CompletionStatusSchema.safeParse(params.get('status'));
  // A broken id in the address is ignored rather than sent (the server would refuse it).
  const id = (key: string) => {
    const parsed = IdSchema.safeParse(params.get(key));
    return parsed.success ? parsed.data : '';
  };
  return {
    month:
      month === ALL_TIME
        ? ALL_TIME
        : MonthSchema.safeParse(month).success && month
          ? month
          : thisMonth,
    departmentId: id('department'),
    employeeId: id('employee'),
    projectId: id('project'),
    status: status.success ? status.data : '',
  };
}

/** The address for these filters; this month and empty filters are left out. */
export function writeCompletionFilters(f: CompletionFilters, thisMonth: string): URLSearchParams {
  const params = new URLSearchParams();
  if (f.month !== thisMonth) params.set('month', f.month);
  if (f.departmentId) params.set('department', f.departmentId);
  if (f.employeeId) params.set('employee', f.employeeId);
  if (f.projectId) params.set('project', f.projectId);
  if (f.status) params.set('status', f.status);
  return params;
}

export function toCompletionQuery(f: CompletionFilters): CompletionQuery {
  return {
    ...(f.month !== ALL_TIME ? { month: f.month } : {}),
    ...(f.departmentId ? { departmentId: f.departmentId } : {}),
    ...(f.employeeId ? { employeeId: f.employeeId } : {}),
    ...(f.projectId ? { projectId: f.projectId } : {}),
    ...(f.status ? { status: f.status } : {}),
  };
}

export function hasNarrowingFilters(f: CompletionFilters): boolean {
  return Boolean(f.departmentId || f.employeeId || f.projectId || f.status);
}

export const COMPLETION_STATUS: Record<CompletionStatus, { label: string; tone: Tone }> = {
  UNASSIGNED: { label: 'Not sent yet', tone: 'amber' },
  ...TASK_STATUS,
};

export const COMPLETION_STATUS_ORDER: CompletionStatus[] = [
  'COMPLETED',
  'IN_PROGRESS',
  'PENDING',
  'BLOCKED',
  'UNASSIGNED',
];

/** "4 tasks: 1 not sent, 1 pending, 2 completed" (projects, the Completion page). */
export function countsText(c: TaskStatusCounts): string {
  const total = c.UNASSIGNED + c.PENDING + c.IN_PROGRESS + c.BLOCKED + c.COMPLETED;
  if (total === 0) return 'No tasks';
  const parts = [
    c.UNASSIGNED && `${c.UNASSIGNED} not sent`,
    c.PENDING && `${c.PENDING} pending`,
    c.IN_PROGRESS && `${c.IN_PROGRESS} in progress`,
    c.BLOCKED && `${c.BLOCKED} blocked`,
    c.COMPLETED && `${c.COMPLETED} completed`,
  ].filter(Boolean);
  return `${total} ${total === 1 ? 'task' : 'tasks'}: ${parts.join(', ')}`;
}

/**
 * A project's progress from its counts: completed / all (unsent tasks count as not done),
 * rounded down, so 100% means every task is done. The same rule as the server's Completion page.
 */
export function percentOf(counts: TaskStatusCounts): {
  done: number;
  total: number;
  percent: number;
} {
  const total =
    counts.UNASSIGNED + counts.PENDING + counts.IN_PROGRESS + counts.BLOCKED + counts.COMPLETED;
  return {
    done: counts.COMPLETED,
    total,
    percent: total === 0 ? 0 : Math.floor((counts.COMPLETED * 100) / total),
  };
}
