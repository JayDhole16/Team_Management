import { describe, expect, it } from 'vitest';
import {
  ALL_TIME,
  countsText,
  hasNarrowingFilters,
  percentOf,
  readCompletionFilters,
  toCompletionQuery,
  writeCompletionFilters,
} from './completion';
import { formatDuration } from './time';

const THIS_MONTH = '2026-12';
const ID = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';

describe('completion filters (Phase 14)', () => {
  it('no month in the address means this month; "all" means all time', () => {
    expect(readCompletionFilters(new URLSearchParams(), THIS_MONTH)).toEqual({
      month: THIS_MONTH,
      departmentId: '',
      employeeId: '',
      projectId: '',
      status: '',
    });
    expect(readCompletionFilters(new URLSearchParams('month=all'), THIS_MONTH).month).toBe(
      ALL_TIME,
    );
    expect(readCompletionFilters(new URLSearchParams('month=2026-11'), THIS_MONTH).month).toBe(
      '2026-11',
    );
  });

  it('ignores a broken month or status from the address', () => {
    const f = readCompletionFilters(new URLSearchParams('month=2026-13&status=DONE'), THIS_MONTH);
    expect(f.month).toBe(THIS_MONTH);
    expect(f.status).toBe('');
  });

  it('ignores a broken id from the address', () => {
    const f = readCompletionFilters(
      new URLSearchParams(`department=nope&employee=${ID}&project=1`),
      THIS_MONTH,
    );
    expect(f).toMatchObject({ departmentId: '', employeeId: ID, projectId: '' });
  });

  it('round-trips through the address, leaving out the defaults', () => {
    const f = {
      month: '2026-11',
      departmentId: ID,
      employeeId: '',
      projectId: ID,
      status: 'UNASSIGNED' as const,
    };
    const params = writeCompletionFilters(f, THIS_MONTH);
    expect(params.toString()).toBe(
      `month=2026-11&department=${ID}&project=${ID}&status=UNASSIGNED`,
    );
    expect(readCompletionFilters(params, THIS_MONTH)).toEqual(f);
    expect(
      writeCompletionFilters(
        { ...f, month: THIS_MONTH, departmentId: '', projectId: '', status: '' },
        THIS_MONTH,
      ).toString(),
    ).toBe('');
  });

  it('builds the API query: all time sends no month', () => {
    const base = { departmentId: '', employeeId: ID, projectId: '', status: '' as const };
    expect(toCompletionQuery({ ...base, month: ALL_TIME })).toEqual({ employeeId: ID });
    expect(toCompletionQuery({ ...base, month: '2026-11', status: '' })).toEqual({
      month: '2026-11',
      employeeId: ID,
    });
    expect(hasNarrowingFilters({ ...base, month: ALL_TIME })).toBe(true);
    expect(hasNarrowingFilters({ ...base, employeeId: '', month: ALL_TIME })).toBe(false);
  });
});

describe('project progress (Phase 14)', () => {
  const counts = (
    c: Partial<Record<'UNASSIGNED' | 'PENDING' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED', number>>,
  ) => ({
    UNASSIGNED: 0,
    PENDING: 0,
    IN_PROGRESS: 0,
    BLOCKED: 0,
    COMPLETED: 0,
    ...c,
  });

  it('unsent tasks count as not done; rounded down, so 100% means all done', () => {
    expect(percentOf(counts({ UNASSIGNED: 1, COMPLETED: 1 }))).toEqual({
      done: 1,
      total: 2,
      percent: 50,
    });
    expect(percentOf(counts({ PENDING: 1, COMPLETED: 2 })).percent).toBe(66);
    expect(percentOf(counts({ COMPLETED: 199, BLOCKED: 1 })).percent).toBe(99);
    expect(percentOf(counts({}))).toEqual({ done: 0, total: 0, percent: 0 });
  });

  it('says the counts in words', () => {
    expect(countsText(counts({}))).toBe('No tasks');
    expect(countsText(counts({ COMPLETED: 1 }))).toBe('1 task: 1 completed');
    expect(countsText(counts({ UNASSIGNED: 1, IN_PROGRESS: 2, COMPLETED: 1 }))).toBe(
      '4 tasks: 1 not sent, 2 in progress, 1 completed',
    );
  });
});

describe('formatDuration', () => {
  it('minutes, hours, then days and hours', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(45 * 60)).toBe('45m');
    expect(formatDuration(5 * 3600 + 12 * 60)).toBe('5h 12m');
    expect(formatDuration(24 * 3600)).toBe('1d');
    expect(formatDuration(2 * 86400 + 4 * 3600 + 59 * 60)).toBe('2d 4h');
  });
});
