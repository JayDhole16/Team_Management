import { describe, expect, it } from 'vitest';
import { CompletionQuerySchema } from './completion';
import { ProjectManagerBodySchema } from './tasks';

const ID = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';

describe('completion query (Phase 14)', () => {
  it('takes a month, the filters and the "not sent" status; all optional', () => {
    expect(CompletionQuerySchema.parse({})).toEqual({});
    expect(
      CompletionQuerySchema.parse({
        month: '2026-11',
        departmentId: ID,
        employeeId: ID,
        projectId: ID,
        status: 'UNASSIGNED',
      }),
    ).toMatchObject({ month: '2026-11', status: 'UNASSIGNED' });
  });

  it('rejects a bad month, an unknown status and unknown fields', () => {
    expect(CompletionQuerySchema.safeParse({ month: '2026-13' }).success).toBe(false);
    expect(CompletionQuerySchema.safeParse({ month: 'november' }).success).toBe(false);
    expect(CompletionQuerySchema.safeParse({ status: 'DONE' }).success).toBe(false);
    expect(CompletionQuerySchema.safeParse({ employeeId: 'rahul' }).success).toBe(false);
    expect(CompletionQuerySchema.safeParse({ userId: ID }).success).toBe(false);
  });
});

describe('project manager body (Phase 14)', () => {
  it('is a sub-admin id or null, nothing else', () => {
    expect(ProjectManagerBodySchema.parse({ managerId: ID })).toEqual({ managerId: ID });
    expect(ProjectManagerBodySchema.parse({ managerId: null })).toEqual({ managerId: null });
    expect(ProjectManagerBodySchema.safeParse({}).success).toBe(false);
    expect(ProjectManagerBodySchema.safeParse({ managerId: ID, title: 'x' }).success).toBe(false);
  });
});
