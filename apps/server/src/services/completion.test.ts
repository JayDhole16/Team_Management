import { describe, expect, it } from 'vitest';
import {
  buildCompletion,
  completionStatus,
  distinctRefs,
  doneSeconds,
  inMonth,
  matchesFilters,
  percentDone,
  projectRows,
  summarize,
  taskRows,
  totals,
  type CompletionRow,
} from './completion';
import { istMonthRange } from './hours';

let seq = 0;
function row(overrides: Partial<CompletionRow> = {}): CompletionRow {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    title: `Task ${seq}`,
    status: 'PENDING',
    priority: 'MEDIUM',
    projectId: null,
    projectTitle: null,
    projectCreatedAt: null,
    projectManagerName: null,
    assigneeId: 'u-rahul',
    assigneeName: 'Rahul',
    departmentId: 'd-dev',
    department: 'Development',
    createdAt: new Date('2026-11-05T06:00:00Z'),
    assignedAt: new Date('2026-11-05T06:00:00Z'),
    completedAt: null,
    ...overrides,
  };
}

const done = (completedAt: string, overrides: Partial<CompletionRow> = {}) =>
  row({ status: 'COMPLETED', completedAt: new Date(completedAt), ...overrides });

describe('completion (Phase 14)', () => {
  const november = istMonthRange('2026-11');

  it('an unsent task counts as UNASSIGNED, a sent one by its status', () => {
    expect(completionStatus(row({ assigneeId: null }))).toBe('UNASSIGNED');
    expect(completionStatus(row({ status: 'BLOCKED' }))).toBe('BLOCKED');
  });

  it('month rule: completed in the month, or still open and created by its end (IST)', () => {
    expect(inMonth(done('2026-11-20T10:00:00Z'), november)).toBe(true);
    expect(inMonth(done('2026-10-31T10:00:00Z'), november)).toBe(false);
    // Still open: created in October counts for November, created in December does not.
    expect(inMonth(row({ createdAt: new Date('2026-10-01T00:00:00Z') }), november)).toBe(true);
    expect(inMonth(row({ createdAt: new Date('2026-12-02T00:00:00Z') }), november)).toBe(false);
    // Reopened: no completion time any more, so it is open work.
    expect(inMonth(row({ status: 'IN_PROGRESS', completedAt: null }), november)).toBe(true);
  });

  it('month edges follow Asia/Kolkata', () => {
    // 30 Nov 23:59 IST is still November; 1 Dec 00:00 IST is December.
    expect(inMonth(done('2026-11-30T18:29:59Z'), november)).toBe(true);
    expect(inMonth(done('2026-11-30T18:30:00Z'), november)).toBe(false);
    // 1 Nov 00:00 IST = 31 Oct 18:30 UTC.
    expect(inMonth(done('2026-10-31T18:30:00Z'), november)).toBe(true);
    expect(inMonth(row({ createdAt: new Date('2026-11-30T18:30:00Z') }), november)).toBe(false);
  });

  it('time to done is from the last send to completion', () => {
    expect(
      doneSeconds(done('2026-11-06T08:30:00Z', { assignedAt: new Date('2026-11-05T06:00:00Z') })),
    ).toBe(26 * 3600 + 30 * 60);
    expect(doneSeconds(row())).toBeNull();
    expect(doneSeconds(done('2026-11-06T08:30:00Z', { assignedAt: null }))).toBeNull();
  });

  it('percent done is rounded down, 0 for nothing', () => {
    expect(percentDone(0, 0)).toBe(0);
    expect(percentDone(2, 3)).toBe(66);
    expect(percentDone(199, 200)).toBe(99);
    expect(percentDone(3, 3)).toBe(100);
  });

  it('totals match the statuses; unsent tasks count as not done', () => {
    const rows = [
      done('2026-11-06T00:00:00Z'),
      row({ status: 'IN_PROGRESS' }),
      row({ status: 'BLOCKED' }),
      row({ assigneeId: null, assigneeName: null }),
    ];
    expect(totals(rows)).toEqual({
      counts: { UNASSIGNED: 1, PENDING: 0, IN_PROGRESS: 1, BLOCKED: 1, COMPLETED: 1 },
      total: 4,
      percentDone: 25,
    });
  });

  it('the average time to done covers completed tasks only', () => {
    const at = new Date('2026-11-05T00:00:00Z');
    const summary = summarize([
      done('2026-11-05T02:00:00Z', { assignedAt: at }),
      done('2026-11-05T04:00:00Z', { assignedAt: at }),
      row(),
    ]);
    expect(summary.avgDoneSec).toBe(3 * 3600);
    expect(summarize([row()]).avgDoneSec).toBeNull();
  });

  it('one project row per project with tasks, newest project first; direct tasks have none', () => {
    const old = {
      projectId: 'p-old',
      projectTitle: 'Old',
      projectCreatedAt: new Date('2026-10-01'),
    };
    const fresh = {
      projectId: 'p-new',
      projectTitle: 'New',
      projectCreatedAt: new Date('2026-11-01'),
      projectManagerName: 'Lena',
    };
    const rows = [row(old), done('2026-11-06T00:00:00Z', old), row(fresh), row()];
    expect(projectRows(rows)).toEqual([
      expect.objectContaining({
        id: 'p-new',
        title: 'New',
        managerName: 'Lena',
        total: 1,
        percentDone: 0,
      }),
      expect.objectContaining({
        id: 'p-old',
        title: 'Old',
        managerName: null,
        total: 2,
        percentDone: 50,
      }),
    ]);
  });

  it('tasks: newest activity first, cut at the limit', () => {
    const a = row({ createdAt: new Date('2026-11-01'), assignedAt: null, assigneeId: null });
    const b = done('2026-11-20T00:00:00Z');
    const c = row({ assignedAt: new Date('2026-11-10') });
    const list = taskRows([a, b, c], 2);
    expect(list.map((t) => t.id)).toEqual([b.id, c.id]);
    expect(list[0]).toMatchObject({ status: 'COMPLETED', doneSec: expect.any(Number) });
  });

  it('every filter narrows the set', () => {
    const graphics = row({ departmentId: 'd-gfx', department: 'Graphics', assigneeId: 'u-sam' });
    const inProject = row({ projectId: 'p-1', projectTitle: 'Store' });
    const finished = done('2026-11-06T00:00:00Z');
    const unsent = row({ assigneeId: null });
    const rows = [graphics, inProject, finished, unsent];
    const pick = (f: Parameters<typeof matchesFilters>[1]) =>
      rows.filter((r) => matchesFilters(r, f)).map((r) => r.id);
    expect(pick({ range: null })).toHaveLength(4);
    expect(pick({ range: null, departmentId: 'd-gfx' })).toEqual([graphics.id]);
    expect(pick({ range: null, employeeId: 'u-sam' })).toEqual([graphics.id]);
    expect(pick({ range: null, projectId: 'p-1' })).toEqual([inProject.id]);
    expect(pick({ range: null, status: 'COMPLETED' })).toEqual([finished.id]);
    expect(pick({ range: null, status: 'UNASSIGNED' })).toEqual([unsent.id]);
    expect(pick({ range: istMonthRange('2026-10') })).toEqual([]);
  });

  it('distinct choices, sorted by name, without blanks', () => {
    const rows = [
      row({ assigneeId: 'u-b', assigneeName: 'Bela' }),
      row({ assigneeId: 'u-a', assigneeName: 'Arun' }),
      row({ assigneeId: 'u-b', assigneeName: 'Bela' }),
      row({ assigneeId: null, assigneeName: null }),
    ];
    expect(distinctRefs(rows, (r) => ({ id: r.assigneeId, name: r.assigneeName }))).toEqual([
      { id: 'u-a', name: 'Arun' },
      { id: 'u-b', name: 'Bela' },
    ]);
  });
  it('the numbers count every filtered task, also past the list limit', () => {
    const rows = [
      done('2026-11-10T06:00:00Z'),
      done('2026-11-11T06:00:00Z'),
      row(),
      row({ status: 'IN_PROGRESS' }),
      done('2026-10-10T06:00:00Z'), // completed before November: not in the month
    ];
    const result = buildCompletion(rows, { month: '2026-11' }, { limit: 2, team: true });
    expect(result.month).toBe('2026-11');
    expect(result.summary).toMatchObject({ total: 4, percentDone: 50 });
    expect(result.summary.counts).toMatchObject({ COMPLETED: 2, PENDING: 1, IN_PROGRESS: 1 });
    expect(result.tasks).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(buildCompletion(rows, {}, { limit: 5, team: true })).toMatchObject({
      month: null,
      truncated: false,
      summary: { total: 5 },
    });
  });

  it('a filter outside the scope matches nothing; the choices come from the whole scope', () => {
    const rows = [
      row({ projectId: 'p-1', projectTitle: 'Shop' }),
      row({
        assigneeId: null,
        assigneeName: null,
        departmentId: 'd-gfx',
        department: 'Graphics',
        projectId: 'p-1',
        projectTitle: 'Shop',
      }),
    ];
    const team = { limit: 10, team: true };
    for (const query of [
      { departmentId: 'd-other' },
      { employeeId: 'u-someone-else' },
      { projectId: 'p-other' },
    ]) {
      const result = buildCompletion(rows, query, team);
      expect(result.summary.total, JSON.stringify(query)).toBe(0);
      expect(result.tasks).toEqual([]);
    }
    const narrowed = buildCompletion(rows, { departmentId: 'd-gfx' }, team);
    expect(narrowed.summary.total).toBe(1);
    expect(narrowed.options.departments.map((d) => d.name)).toEqual(['Development', 'Graphics']);
    expect(narrowed.options.employees).toEqual([{ id: 'u-rahul', name: 'Rahul' }]);
    expect(narrowed.options.projects).toEqual([{ id: 'p-1', name: 'Shop' }]);
    // An employee gets no employee choices (it is only ever themselves).
    expect(buildCompletion(rows, {}, { limit: 10, team: false }).options.employees).toEqual([]);
  });
});
