import { z } from 'zod';
import { CodeInputSchema } from './codes';
import {
  DeviceModeSchema,
  EmailSchema,
  IdSchema,
  JobRoleSchema,
  PersonNameSchema,
  PhoneSchema,
  WorkTypeSchema,
} from './common';
import { FaceTemplateSchema, ProfilePhotoSchema } from './face';
import { PasswordSchema } from './password';

export const ClaimBodySchema = z.object({ code: CodeInputSchema }).strict();
export type ClaimBody = z.infer<typeof ClaimBodySchema>;

/** Everything the wizard's details step needs. Device mode and work type are shown read-only. */
export const EmployeeClaimSchema = z.object({
  kind: z.literal('EMPLOYEE'),
  registrationToken: z.string(),
  expiresAt: z.iso.datetime(),
  deviceMode: DeviceModeSchema,
  /** Phase 15: set by the owner on the invite. */
  workType: WorkTypeSchema,
  presetJobRoleId: IdSchema.nullable(),
  jobRoles: z.array(JobRoleSchema),
  faceEnrollmentRequired: z.boolean(),
});
export type EmployeeClaim = z.infer<typeof EmployeeClaimSchema>;

/** Phase 19: a client code. The client wizard needs nothing else (no job role, device or face). */
export const ClientClaimSchema = z.object({
  kind: z.literal('CLIENT'),
  registrationToken: z.string(),
  expiresAt: z.iso.datetime(),
});
export type ClientClaim = z.infer<typeof ClientClaimSchema>;

/** The same code box serves employees and clients; `kind` says which wizard follows. */
export const ClaimResponseSchema = z.discriminatedUnion('kind', [
  EmployeeClaimSchema,
  ClientClaimSchema,
]);
export type ClaimResponse = z.infer<typeof ClaimResponseSchema>;

/** The face step sends both or neither: the template and the one photo the employee confirmed. */
const bothOrNeither = (b: { faceTemplate?: unknown; profilePhoto?: unknown }) =>
  (b.faceTemplate === undefined) === (b.profilePhoto === undefined);
const BOTH_OR_NEITHER = {
  message: 'The face template and the profile photo are sent together',
  path: ['profilePhoto'],
};

/**
 * Strict: unknown fields (e.g. `deviceMode`, `workType`, `role`) are rejected. The server takes
 * device mode, work type and everything else owner-only from the access code.
 */
export const RegisterCompleteBodySchema = z
  .object({
    token: z.string().min(1).max(200),
    name: PersonNameSchema,
    email: EmailSchema,
    password: PasswordSchema,
    jobRoleId: IdSchema,
    phone: PhoneSchema,
    emergencyContactName: PersonNameSchema,
    emergencyContactPhone: PhoneSchema,
    consentAccepted: z.literal(true),
    consentVersion: z.string().min(1).max(40),
    faceTemplate: FaceTemplateSchema.optional(),
    /** The one stored image (PRD Q13), base64 JPEG the employee saw and confirmed. */
    profilePhoto: ProfilePhotoSchema.optional(),
  })
  .strict()
  .refine(bothOrNeither, BOTH_OR_NEITHER);
export type RegisterCompleteBody = z.infer<typeof RegisterCompleteBodySchema>;

export const RegisterCompleteResponseSchema = z.object({
  userId: IdSchema,
  deviceMode: DeviceModeSchema,
  workType: WorkTypeSchema,
});
export type RegisterCompleteResponse = z.infer<typeof RegisterCompleteResponseSchema>;

/** Re-scan with an owner-issued FACE_RESCAN code: replaces the template and the photo. */
export const FaceTemplateUploadBodySchema = z
  .object({ code: CodeInputSchema, template: FaceTemplateSchema, profilePhoto: ProfilePhotoSchema })
  .strict();
export type FaceTemplateUploadBody = z.infer<typeof FaceTemplateUploadBodySchema>;
