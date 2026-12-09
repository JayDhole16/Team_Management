import {
  DepartmentSchema,
  EmployeeSchema,
  JobRoleSchema,
  type CreateDepartmentBody,
  type Department,
  type Employee,
  type JobRole,
  type PatchDepartmentBody,
  type PatchJobRoleBody,
} from '@lk/shared';
import { z } from 'zod';
import { apiGet, apiPatch, apiPost, apiPut } from './client';

/** Owner: every department (archived ones too) with its job roles and sub-admins. */
export const listDepartments = (): Promise<Department[]> =>
  apiGet('/departments', z.array(DepartmentSchema));

export const createDepartment = (body: CreateDepartmentBody): Promise<Department> =>
  apiPost('/departments', DepartmentSchema, body);

/** Rename, archive or bring back. */
export const updateDepartment = (id: string, body: PatchDepartmentBody): Promise<Department> =>
  apiPatch(`/departments/${encodeURIComponent(id)}`, DepartmentSchema, body);

/** Rename a job role or move it to another department (null: no department). */
export const updateJobRole = (id: string, body: PatchJobRoleBody): Promise<JobRole> =>
  apiPatch(`/job-roles/${encodeURIComponent(id)}`, JobRoleSchema, body);

/** The full list of departments this employee is a sub-admin of (empty: none). */
export const setSubAdminDepartments = (
  employeeId: string,
  departmentIds: string[],
): Promise<Employee> =>
  apiPut(`/employees/${encodeURIComponent(employeeId)}/sub-admin`, EmployeeSchema, {
    departmentIds,
  });
