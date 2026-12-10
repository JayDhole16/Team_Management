import { TASK_PRICE_MAX, type Employee, type MyTask, type TaskPriority } from '@lk/shared';
import type { Assignee } from './workScope';

const PRIORITY_RANK: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

type Sortable = Pick<MyTask, 'priority' | 'status' | 'assignedAt' | 'completedAt' | 'updatedAt'>;

/**
 * Open tasks: high priority first, then the oldest assignment first.
 * Completed tasks: the most recently completed first.
 */
export function sortTasks<T extends Sortable>(tasks: readonly T[]): T[] {
  return [...tasks].sort((a, b) => {
    if (a.status === 'COMPLETED' && b.status === 'COMPLETED') {
      return (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt);
    }
    const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (byPriority !== 0) return byPriority;
    return (a.assignedAt ?? '').localeCompare(b.assignedAt ?? '');
  });
}

/** My Day shortcut: carry on with work in progress, else the most urgent pending task. */
export function nextTask<T extends Sortable>(tasks: readonly T[]): T | undefined {
  return (
    sortTasks(tasks.filter((t) => t.status === 'IN_PROGRESS'))[0] ??
    sortTasks(tasks.filter((t) => t.status === 'PENDING'))[0]
  );
}

/**
 * The Assign search: active people only (a list with a status drops removed employees),
 * optionally one job role, matching the typed text in the name or email (case-insensitive),
 * sorted by name.
 */
export function filterAssignees<T extends Assignee & { status?: Employee['status'] }>(
  people: readonly T[],
  filter: { jobRoleId: string; query: string },
): T[] {
  const query = filter.query.trim().toLowerCase();
  return people
    .filter((e) => e.status === undefined || e.status === 'ACTIVE')
    .filter((e) => !filter.jobRoleId || e.jobRoleId === filter.jobRoleId)
    .filter(
      (e) =>
        !query || e.name.toLowerCase().includes(query) || e.email.toLowerCase().includes(query),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

const RUPEES = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/** 150000 -> "₹1,50,000" (Indian grouping). */
export function formatRupees(price: number): string {
  return RUPEES.format(price);
}

/**
 * The owner's price field (Phase 15): whole rupees from 0 to 1 crore, commas and spaces allowed;
 * empty clears the price.
 */
export function parsePrice(text: string): { ok: true; price: number | null } | { ok: false } {
  const clean = text.replace(/[\s,₹]/g, '');
  if (clean === '') return { ok: true, price: null };
  if (!/^\d+$/.test(clean)) return { ok: false };
  const price = Number(clean);
  return price <= TASK_PRICE_MAX ? { ok: true, price } : { ok: false };
}
