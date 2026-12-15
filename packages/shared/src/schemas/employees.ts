import { z } from 'zod';
import {
  DateOnlySchema,
  DeviceModeSchema,
  IdSchema,
  UserStatusSchema,
  WorkTypeSchema,
} from './common';
import { WorkScheduleSchema } from './workday';

export const IDLE_INTERVAL_MIN = 5;
export const IDLE_INTERVAL_MAX = 120;
export const IDLE_INTERVAL_DEFAULT = 20;

/** What the owner sees. Never contains the password hash or the face template. */
export const EmployeeSchema = z.object({
  id: IdSchema,
  email: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  emergencyContactName: z.string().nullable(),
  emergencyContactPhone: z.string().nullable(),
  joiningDate: DateOnlySchema,
  status: UserStatusSchema,
  jobRoleId: IdSchema.nullable(),
  deviceMode: DeviceModeSchema.nullable(),
  /** Phase 15 (owner-only setting). */
  workType: WorkTypeSchema,
  /** 2026-12-15 (owner-only setting): full time, or part time with own hours and breaks. */
  schedule: WorkScheduleSchema,
  idleIntervalMin: z.number().int(),
  faceEnrolled: z.boolean(),
  faceModelVersion: z.string().nullable(),
  faceEnrolledAt: z.iso.datetime().nullable(),
  /** False when the template was made by another face library version (needs a re-scan code). */
  faceModelCurrent: z.boolean(),
  /** The one stored image (PRD Q13); fetch it from GET /employees/:id/photo. */
  hasProfilePhoto: z.boolean(),
  createdAt: z.iso.datetime(),
  deactivatedAt: z.iso.datetime().nullable(),
  /** Phase 13: the departments this employee is a sub-admin of (owner-only view). */
  managedDepartmentIds: z.array(IdSchema),
});
export type Employee = z.infer<typeof EmployeeSchema>;

export const EmployeeListQuerySchema = z
  .object({
    jobRoleId: IdSchema.optional(),
    /** Phase 13: employees whose job role is in this department. */
    departmentId: IdSchema.optional(),
    status: UserStatusSchema.optional(),
  })
  .strict();
export type EmployeeListQuery = z.infer<typeof EmployeeListQuerySchema>;

/** Owner-only edits. Strict, and at least one field is required. */
export const EmployeePatchBodySchema = z
  .object({
    jobRoleId: IdSchema.nullable().optional(),
    deviceMode: DeviceModeSchema.optional(),
    /** Phase 15. Refused (409 EMPLOYEE_WORKING) while the employee has a session open. */
    workType: WorkTypeSchema.optional(),
    /** 2026-12-15. Part time is refused for a freelancer (400 PART_TIME_FREELANCER). */
    schedule: WorkScheduleSchema.optional(),
    idleIntervalMin: z.number().int().min(IDLE_INTERVAL_MIN).max(IDLE_INTERVAL_MAX).optional(),
    joiningDate: DateOnlySchema.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type EmployeePatchBody = z.infer<typeof EmployeePatchBodySchema>;
