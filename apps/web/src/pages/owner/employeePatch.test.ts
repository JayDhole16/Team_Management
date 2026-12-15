import type { Employee } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { buildEmployeePatch, type SettingsForm } from './employeePatch';

const ROLE_A = '6f1c2c55-6a55-4c1b-9d55-0d6b0c0a0a10';
const ROLE_B = '6f1c2c55-6a55-4c1b-9d55-0d6b0c0a0a11';

const emp: Employee = {
  id: '6f1c2c55-6a55-4c1b-9d55-0d6b0c0a0a01',
  email: 'e@example.com',
  name: 'Emp',
  phone: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  joiningDate: '2026-10-18',
  status: 'ACTIVE',
  jobRoleId: ROLE_A,
  deviceMode: 'PERSONAL',
  workType: 'OFFICE',
  idleIntervalMin: 20,
  faceEnrolled: false,
  faceModelVersion: null,
  faceEnrolledAt: null,
  faceModelCurrent: false,
  hasProfilePhoto: false,
  createdAt: '2026-10-18T10:00:00.000Z',
  deactivatedAt: null,
  managedDepartmentIds: [],
  schedule: { employmentType: 'FULL_TIME' },
};

const unchanged: SettingsForm = {
  jobRoleId: ROLE_A,
  workType: 'OFFICE',
  deviceMode: 'PERSONAL',
  idle: '20',
  joiningDate: '2026-10-18',
  schedule: { employmentType: 'FULL_TIME' },
};

const PART = {
  employmentType: 'PART_TIME',
  dayMinutes: 270,
  lunchBreaks: 1,
  teaBreaks: 2,
} as const;

describe('buildEmployeePatch', () => {
  it('no changes gives an empty body', () => {
    expect(buildEmployeePatch(emp, unchanged)).toEqual({ ok: true, body: {} });
  });

  it('sends only the changed field', () => {
    expect(buildEmployeePatch(emp, { ...unchanged, idle: '45' })).toEqual({
      ok: true,
      body: { idleIntervalMin: 45 },
    });
    expect(buildEmployeePatch(emp, { ...unchanged, jobRoleId: ROLE_B })).toEqual({
      ok: true,
      body: { jobRoleId: ROLE_B },
    });
    expect(buildEmployeePatch(emp, { ...unchanged, deviceMode: 'COMPANY_MACBOOK' })).toEqual({
      ok: true,
      body: { deviceMode: 'COMPANY_MACBOOK' },
    });
  });

  it('sends a new work type, and no device type for a field worker', () => {
    expect(buildEmployeePatch(emp, { ...unchanged, workType: 'FREELANCER' })).toEqual({
      ok: true,
      body: { workType: 'FREELANCER' },
    });
    expect(
      buildEmployeePatch(emp, {
        ...unchanged,
        workType: 'FIELD',
        deviceMode: 'COMPANY_MACBOOK',
      }),
    ).toEqual({ ok: true, body: { workType: 'FIELD' } });
  });

  it('sends a changed schedule, never one for a freelancer', () => {
    expect(buildEmployeePatch(emp, { ...unchanged, schedule: PART })).toEqual({
      ok: true,
      body: { schedule: PART },
    });
    const partEmp: Employee = { ...emp, schedule: PART };
    expect(buildEmployeePatch(partEmp, { ...unchanged, schedule: PART })).toEqual({
      ok: true,
      body: {},
    });
    expect(
      buildEmployeePatch(partEmp, { ...unchanged, schedule: { ...PART, teaBreaks: 1 } }),
    ).toEqual({ ok: true, body: { schedule: { ...PART, teaBreaks: 1 } } });
    expect(
      buildEmployeePatch(emp, { ...unchanged, workType: 'FREELANCER', schedule: PART }),
    ).toEqual({ ok: true, body: { workType: 'FREELANCER' } });
  });

  it('clearing the role sends null', () => {
    expect(buildEmployeePatch(emp, { ...unchanged, jobRoleId: '' })).toEqual({
      ok: true,
      body: { jobRoleId: null },
    });
  });

  it('an empty joining date is ignored', () => {
    expect(buildEmployeePatch(emp, { ...unchanged, joiningDate: '' })).toEqual({
      ok: true,
      body: {},
    });
  });

  it('rejects an idle interval outside 5-120 or not a whole number', () => {
    for (const idle of ['4', '121', '7.5', '', 'abc']) {
      expect(buildEmployeePatch(emp, { ...unchanged, idle }).ok).toBe(false);
    }
    expect(buildEmployeePatch(emp, { ...unchanged, idle: '5' }).ok).toBe(true);
    expect(buildEmployeePatch(emp, { ...unchanged, idle: '120' }).ok).toBe(true);
  });
});
