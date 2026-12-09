import { z } from 'zod';
import { IdSchema, safeText } from './common';

/**
 * Phase 13: departments group job roles (an employee's department follows from their job
 * role). Sub-admins get access to one or more departments from the owner.
 */

export const DepartmentNameSchema = safeText(2, 60);

export const DepartmentManagerSchema = z.object({ userId: IdSchema, name: z.string() });
export type DepartmentManager = z.infer<typeof DepartmentManagerSchema>;

/** What the owner sees on the Departments page. */
export const DepartmentSchema = z.object({
  id: IdSchema,
  name: z.string(),
  archived: z.boolean(),
  jobRoleIds: z.array(IdSchema),
  /** Active employees whose job role is in this department. */
  employeeCount: z.number().int().min(0),
  managers: z.array(DepartmentManagerSchema),
});
export type Department = z.infer<typeof DepartmentSchema>;

export const CreateDepartmentBodySchema = z.object({ name: DepartmentNameSchema }).strict();
export type CreateDepartmentBody = z.infer<typeof CreateDepartmentBodySchema>;

/** Rename, archive or bring back. At least one field. */
export const PatchDepartmentBodySchema = z
  .object({ name: DepartmentNameSchema.optional(), archived: z.boolean().optional() })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');
export type PatchDepartmentBody = z.infer<typeof PatchDepartmentBodySchema>;

/** Owner: rename a job role or move it to another department (null: no department). */
export const PatchJobRoleBodySchema = z
  .object({
    label: z.string().trim().min(2).max(60).optional(),
    departmentId: IdSchema.nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');
export type PatchJobRoleBody = z.infer<typeof PatchJobRoleBodySchema>;

/** Owner: the full list of departments an employee is a sub-admin of (empty: none). */
export const SetManagedDepartmentsBodySchema = z
  .object({
    departmentIds: z
      .array(IdSchema)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length, 'Each department once'),
  })
  .strict();
export type SetManagedDepartmentsBody = z.infer<typeof SetManagedDepartmentsBodySchema>;

export const DepartmentRefSchema = z.object({ id: IdSchema, name: z.string() });
export type DepartmentRef = z.infer<typeof DepartmentRefSchema>;

/** GET /me/team: the departments the signed-in employee is a sub-admin of (empty: none). */
export const TeamAccessSchema = z.object({ departments: z.array(DepartmentRefSchema) });
export type TeamAccess = z.infer<typeof TeamAccessSchema>;

/**
 * What a sub-admin sees of an employee in their departments: no phone numbers, device mode,
 * face data or profile photo (CLAUDE.md rule 1: the photo is owner-only).
 */
export const TeamMemberSchema = z.object({
  id: IdSchema,
  name: z.string(),
  email: z.string(),
  jobRoleId: IdSchema.nullable(),
  jobRole: z.string().nullable(),
  departmentId: IdSchema.nullable(),
  department: z.string().nullable(),
});
export type TeamMember = z.infer<typeof TeamMemberSchema>;

export const TeamMemberListQuerySchema = z.object({ departmentId: IdSchema.optional() }).strict();
export type TeamMemberListQuery = z.infer<typeof TeamMemberListQuerySchema>;
