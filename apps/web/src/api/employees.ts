import {
  DeviceViewSchema,
  EmployeeSchema,
  type DeviceView,
  type Employee,
  type EmployeeListQuery,
  type EmployeePatchBody,
} from '@lk/shared';
import { z } from 'zod';
import { apiGet, apiGetBlob, apiPatch, apiPost } from './client';
import { toQuery } from './query';

export const listEmployees = (query: EmployeeListQuery = {}): Promise<Employee[]> =>
  apiGet(`/employees${toQuery(query)}`, z.array(EmployeeSchema));

export const getEmployee = (id: string): Promise<Employee> =>
  apiGet(`/employees/${encodeURIComponent(id)}`, EmployeeSchema);

export const updateEmployee = (id: string, body: EmployeePatchBody): Promise<Employee> =>
  apiPatch(`/employees/${encodeURIComponent(id)}`, EmployeeSchema, body);

export const deactivateEmployee = (id: string): Promise<Employee> =>
  apiPost(`/employees/${encodeURIComponent(id)}/deactivate`, EmployeeSchema);

export const reactivateEmployee = (id: string): Promise<Employee> =>
  apiPost(`/employees/${encodeURIComponent(id)}/reactivate`, EmployeeSchema);

/** The employee's desktop agents (owner, "Device info"). */
export const listEmployeeDevices = (id: string): Promise<DeviceView[]> =>
  apiGet(`/employees/${encodeURIComponent(id)}/devices`, z.array(DeviceViewSchema));

/** The employee's one profile photo (PRD Q13), owner only. Shown from memory, never cached. */
export const fetchEmployeePhoto = (id: string): Promise<Blob> =>
  apiGetBlob(`/employees/${encodeURIComponent(id)}/photo`);
