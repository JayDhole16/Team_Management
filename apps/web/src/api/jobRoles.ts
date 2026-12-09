import { JobRoleSchema, type CreateJobRoleBody, type JobRole } from '@lk/shared';
import { z } from 'zod';
import { apiGet, apiPost } from './client';

export const listJobRoles = (): Promise<JobRole[]> => apiGet('/job-roles', z.array(JobRoleSchema));

/** Owner: a new job role, optionally in a department (Departments page). */
export const createJobRole = (body: CreateJobRoleBody): Promise<JobRole> =>
  apiPost('/job-roles', JobRoleSchema, body);
