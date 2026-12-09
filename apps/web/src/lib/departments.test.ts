import type { Department, JobRole } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import {
  departmentNameOf,
  jobRoleKeyFrom,
  listNames,
  rolesIn,
  sameIds,
  subAdminChoices,
  toggleId,
} from './departments';

const DEV = '11111111-1111-4111-8111-111111111111';
const GFX = '22222222-2222-4222-8222-222222222222';
const OLD = '33333333-3333-4333-8333-333333333333';

const dept = (id: string, name: string, archived = false): Department => ({
  id,
  name,
  archived,
  jobRoleIds: [],
  employeeCount: 0,
  managers: [],
});
const role = (id: string, label: string, departmentId: string | null): JobRole => ({
  id,
  key: label.toLowerCase(),
  label,
  departmentId,
});

describe('jobRoleKeyFrom', () => {
  it('turns a label into the lowercase key the server accepts', () => {
    expect(jobRoleKeyFrom('Video Editor 2')).toBe('video_editor_2');
    expect(jobRoleKeyFrom('  UI/UX  Designer ')).toBe('ui_ux_designer');
    expect(jobRoleKeyFrom('3D Artist')).toBe('d_artist');
  });

  it('gives an empty key when nothing usable is left (the form then shows an error)', () => {
    expect(jobRoleKeyFrom('42')).toBe('');
    expect(jobRoleKeyFrom('x')).toBe('');
    expect(jobRoleKeyFrom('अ')).toBe('');
  });

  it('never ends with _ and stays within 40 characters', () => {
    const key = jobRoleKeyFrom(`${'a'.repeat(39)} b`);
    expect(key.length).toBeLessThanOrEqual(40);
    expect(key.endsWith('_')).toBe(false);
    expect(key).toMatch(/^[a-z][a-z0-9_]{1,39}$/);
  });
});

describe('departments of job roles', () => {
  const departments = [dept(DEV, 'Development'), dept(GFX, 'Graphics')];
  const roles = [role('r1', 'Frontend', DEV), role('r2', 'Backend', DEV), role('r3', 'Odd', null)];

  it('names the department of a job role, or a dash', () => {
    expect(departmentNameOf('r1', roles, departments)).toBe('Development');
    expect(departmentNameOf('r3', roles, departments)).toBe('—');
    expect(departmentNameOf(null, roles, departments)).toBe('—');
    expect(departmentNameOf('r1', undefined, departments)).toBe('—');
  });

  it('lists the roles of a department (or of none) by label', () => {
    expect(rolesIn(roles, DEV).map((r) => r.label)).toEqual(['Backend', 'Frontend']);
    expect(rolesIn(roles, null).map((r) => r.label)).toEqual(['Odd']);
    expect(rolesIn(roles, GFX)).toEqual([]);
  });
});

describe('sub-admin access choices', () => {
  const departments = [dept(DEV, 'Development'), dept(OLD, 'Old', true)];

  it('hides archived departments unless the employee still holds one', () => {
    expect(subAdminChoices(departments, []).map((d) => d.id)).toEqual([DEV]);
    expect(subAdminChoices(departments, [OLD]).map((d) => d.id)).toEqual([DEV, OLD]);
  });

  it('ticks and unticks ids, each once', () => {
    expect(toggleId([DEV], GFX, true)).toEqual([DEV, GFX]);
    expect(toggleId([DEV, GFX], GFX, true)).toEqual([DEV, GFX]);
    expect(toggleId([DEV, GFX], DEV, false)).toEqual([GFX]);
  });

  it('compares the saved and ticked sets in any order', () => {
    expect(sameIds([DEV, GFX], [GFX, DEV])).toBe(true);
    expect(sameIds([DEV], [DEV, GFX])).toBe(false);
    expect(sameIds([], [])).toBe(true);
  });

  it('joins names in plain words', () => {
    expect(listNames([])).toBe('');
    expect(listNames(['Development'])).toBe('Development');
    expect(listNames(['Development', 'Graphics'])).toBe('Development and Graphics');
    expect(listNames(['A', 'B', 'C'])).toBe('A, B and C');
  });
});
