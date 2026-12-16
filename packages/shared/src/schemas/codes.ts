import { z } from 'zod';
import { DeviceModeSchema, IdSchema, WorkTypeSchema } from './common';
import { KM_RATE_MAX_PAISE, SALARY_MAX } from './salary';
import { WorkScheduleSchema } from './workday';

/** No 0/O and no 1/I/L: easy to read aloud and type. 31 symbols. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 8;
export const CODE_TTL_MINUTES = 10;

/** The ONE message for every access-code failure: wrong, expired, revoked, used, wrong purpose. */
export const INVALID_CODE_MESSAGE =
  'This code is invalid or has expired. Ask the owner for a new one.';

/** Uppercases and strips dashes/spaces so `k7m4-q9xb` matches `K7M4Q9XB`. */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, '');
}

/** `K7M4Q9XB` -> `K7M4-Q9XB` */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export const CodePurposeSchema = z.enum([
  'INVITE',
  'PASSWORD_RESET',
  'FACE_RESCAN',
  /** Phase 19: registers a client. */
  'CLIENT_INVITE',
]);
export type CodePurpose = z.infer<typeof CodePurposeSchema>;

export const CodeStatusSchema = z.enum(['ACTIVE', 'CLAIMED', 'USED', 'EXPIRED', 'REVOKED']);
export type CodeStatus = z.infer<typeof CodeStatusSchema>;

/** Accepts any short string; the server decides validity and answers with one generic error. */
export const CodeInputSchema = z.string().max(32).transform(normalizeCode);

/**
 * Phase 15: the work type defaults to OFFICE. A field worker has no desktop agent, so the owner
 * does not choose a device type for them (the server stores PERSONAL); everyone else needs one.
 */
export const InviteBodySchema = z
  .object({
    workType: WorkTypeSchema.optional(),
    deviceMode: DeviceModeSchema.optional(),
    presetJobRoleId: IdSchema.optional(),
    note: z.string().trim().max(120).optional(),
    /**
     * 2026-12-15: full time (default) or part time with their own hours and breaks. Office and
     * Field workers only. Copied to the employee at registration; they never see or send it.
     */
    schedule: WorkScheduleSchema.optional(),
    /** 2026-12-15: the monthly salary in whole rupees (optional; also set later on their page). */
    monthlySalary: z.number().int().min(0).max(SALARY_MAX).optional(),
    /** Field workers, with a salary: travelling allowance per km in paise (0 if none). */
    kmRatePaise: z.number().int().min(0).max(KM_RATE_MAX_PAISE).optional(),
  })
  .strict()
  .refine((b) => b.workType !== 'FIELD' || b.deviceMode === undefined, {
    message: 'A field worker has no device type',
    path: ['deviceMode'],
  })
  .refine((b) => b.workType === 'FIELD' || b.deviceMode !== undefined, {
    message: 'Choose the device type',
    path: ['deviceMode'],
  })
  .refine((b) => b.workType !== 'FREELANCER' || b.schedule?.employmentType !== 'PART_TIME', {
    message: 'A freelancer is paid per task: full or part time does not apply',
    path: ['schedule'],
  })
  .refine((b) => b.workType !== 'FREELANCER' || b.monthlySalary === undefined, {
    message: 'A freelancer is paid per task, not a monthly salary',
    path: ['monthlySalary'],
  })
  .refine((b) => b.workType === 'FIELD' || b.kmRatePaise === undefined, {
    message: 'Only field workers have a rate per km',
    path: ['kmRatePaise'],
  })
  .refine(
    (b) =>
      b.workType !== 'FIELD' || (b.monthlySalary === undefined) === (b.kmRatePaise === undefined),
    { message: 'Enter the rate per km (0 if none) with the salary', path: ['kmRatePaise'] },
  );
export type InviteBody = z.infer<typeof InviteBodySchema>;

/** Returned once, at creation. The plain code is never stored or shown again. */
export const CodeCreatedSchema = z.object({
  id: IdSchema,
  purpose: CodePurposeSchema,
  code: z.string(),
  expiresAt: z.iso.datetime(),
});
export type CodeCreated = z.infer<typeof CodeCreatedSchema>;

export const CodeListItemSchema = z.object({
  id: IdSchema,
  purpose: CodePurposeSchema,
  status: CodeStatusSchema,
  deviceMode: DeviceModeSchema.nullable(),
  /** INVITE only (Phase 15). */
  workType: WorkTypeSchema.nullable(),
  /** INVITE only (2026-12-15; owner-only list): null on other codes. */
  schedule: WorkScheduleSchema.nullable(),
  monthlySalary: z.number().int().min(0).nullable(),
  kmRatePaise: z.number().int().min(0).nullable(),
  presetJobRoleId: IdSchema.nullable(),
  note: z.string().nullable(),
  targetUserId: IdSchema.nullable(),
  registeredUserId: IdSchema.nullable(),
  expiresAt: z.iso.datetime(),
  claimExpiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type CodeListItem = z.infer<typeof CodeListItemSchema>;
