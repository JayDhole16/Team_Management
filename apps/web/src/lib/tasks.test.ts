import type { Employee, TaskPriority, TaskStatus } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { filterAssignees, formatRupees, nextTask, parsePrice, sortTasks } from './tasks';

const task = (
  id: string,
  status: TaskStatus,
  priority: TaskPriority,
  assignedAt: string,
  completedAt: string | null = null,
) => ({ id, status, priority, assignedAt, completedAt, updatedAt: assignedAt });

describe('sortTasks', () => {
  it('open tasks: high priority first, then oldest first', () => {
    const sorted = sortTasks([
      task('low-old', 'PENDING', 'LOW', '2026-10-01T00:00:00.000Z'),
      task('high-new', 'PENDING', 'HIGH', '2026-10-05T00:00:00.000Z'),
      task('high-old', 'PENDING', 'HIGH', '2026-10-02T00:00:00.000Z'),
      task('medium', 'PENDING', 'MEDIUM', '2026-10-01T00:00:00.000Z'),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(['high-old', 'high-new', 'medium', 'low-old']);
  });

  it('completed tasks: most recently completed first', () => {
    const sorted = sortTasks([
      task('a', 'COMPLETED', 'HIGH', '2026-10-01T00:00:00.000Z', '2026-10-02T00:00:00.000Z'),
      task('b', 'COMPLETED', 'LOW', '2026-10-01T00:00:00.000Z', '2026-10-09T00:00:00.000Z'),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(['b', 'a']);
  });
});

describe('nextTask', () => {
  it('prefers work in progress, then the most urgent pending task', () => {
    const pendingHigh = task('p', 'PENDING', 'HIGH', '2026-10-01T00:00:00.000Z');
    const inProgressLow = task('i', 'IN_PROGRESS', 'LOW', '2026-10-03T00:00:00.000Z');
    const blocked = task('b', 'BLOCKED', 'HIGH', '2026-10-01T00:00:00.000Z');
    expect(nextTask([pendingHigh, inProgressLow, blocked])?.id).toBe('i');
    expect(nextTask([pendingHigh, blocked])?.id).toBe('p');
    expect(nextTask([blocked])).toBeUndefined();
  });
});

describe('filterAssignees', () => {
  const emp = (name: string, jobRoleId: string, status: 'ACTIVE' | 'DEACTIVATED' = 'ACTIVE') =>
    ({ id: name, name, email: `${name.toLowerCase()}@x.com`, jobRoleId, status }) as Employee;
  const list = [
    emp('Rahul', 'dev'),
    emp('Priya', 'design'),
    emp('Amit', 'dev'),
    emp('Old', 'dev', 'DEACTIVATED'),
  ];

  it('filters by role (pre-set from the task) and hides deactivated employees', () => {
    expect(filterAssignees(list, { jobRoleId: 'dev', query: '' }).map((e) => e.name)).toEqual([
      'Amit',
      'Rahul',
    ]);
    expect(filterAssignees(list, { jobRoleId: '', query: '' })).toHaveLength(3);
  });

  it('matches the typed text in the name or email, ignoring case', () => {
    expect(filterAssignees(list, { jobRoleId: '', query: ' PRI ' }).map((e) => e.name)).toEqual([
      'Priya',
    ]);
    expect(filterAssignees(list, { jobRoleId: 'design', query: 'rahul' })).toEqual([]);
  });

  it('takes a sub-admin’s team list too (no status: everyone in it is active)', () => {
    const team = [
      { id: 'r', name: 'Rahul', email: 'rahul@x.com', jobRoleId: 'dev' },
      { id: 'l', name: 'Lena (me)', email: 'LENA@x.com', jobRoleId: 'dev' },
    ];
    expect(filterAssignees(team, { jobRoleId: 'dev', query: '' }).map((e) => e.id)).toEqual([
      'l',
      'r',
    ]);
    expect(filterAssignees(team, { jobRoleId: '', query: 'lena@' }).map((e) => e.id)).toEqual([
      'l',
    ]);
  });
});

describe('task prices (freelancers)', () => {
  it('shows rupees with Indian grouping', () => {
    expect(formatRupees(5000)).toBe('₹5,000');
    expect(formatRupees(150000)).toBe('₹1,50,000');
    expect(formatRupees(0)).toBe('₹0');
  });

  it('reads whole rupees up to 1 crore; empty clears the price', () => {
    expect(parsePrice('5000')).toEqual({ ok: true, price: 5000 });
    expect(parsePrice(' 1,50,000 ')).toEqual({ ok: true, price: 150000 });
    expect(parsePrice('₹2,000')).toEqual({ ok: true, price: 2000 });
    expect(parsePrice('')).toEqual({ ok: true, price: null });
    expect(parsePrice('10000000')).toEqual({ ok: true, price: 10_000_000 });
    for (const bad of ['10000001', '99.5', '-5', 'abc', '1e3']) {
      expect(parsePrice(bad)).toEqual({ ok: false });
    }
  });
});
