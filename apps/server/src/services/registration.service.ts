import {
  CLIENT_TERMS_TEXT,
  CLIENT_TERMS_VERSION,
  FULL_TIME,
  checkPassword,
  type ClientRegisterBody,
  type ClientRegisterResponse,
  type ClientTerms,
  CONSENT_TEXT,
  CONSENT_VERSION,
  PASSWORD_PROBLEM_MESSAGES,
  type ClaimResponse,
  type ConsentResponse,
  type RegisterCompleteBody,
  type RegisterCompleteResponse,
} from '@lk/shared';
import { randomUUID } from 'node:crypto';
import type { AccessCode } from '../generated/prisma/client';
import { addMinutes, dateOnlyToDb, istDateString } from '../lib/clock';
import { keyedHash, randomToken } from '../lib/crypto';
import { AppError, badRequest, invalidCode, rateLimited } from '../lib/errors';
import { hashPassword } from '../lib/passwords';
import { isUniqueViolation } from '../repositories';
import { hashCode } from './access-code.service';
import { assertCodeAttemptAllowed, failCodeAttempt, type CodeFlow } from './code-attempts';
import type { ServiceContext } from './context';
import { scheduleColumns, scheduleOf } from './schedule';
import {
  assertCurrentFaceModel,
  alertDuplicateFace,
  decodeProfilePhoto,
  encryptFaceTemplate,
  encryptProfilePhoto,
  faceRejected,
  findDuplicateFace,
  recordDuplicateFace,
} from './face-template.service';

const FLOW: CodeFlow = 'claim';

const emailTaken = () =>
  new AppError(
    409,
    'EMAIL_TAKEN',
    'This email is already registered. Contact the owner if you need help.',
  );

export function getConsent(): ConsentResponse {
  return { version: CONSENT_VERSION, text: CONSENT_TEXT };
}

/** Step 1: exchange an INVITE code for a registration token (ACTIVE -> CLAIMED). */
export async function claim(
  ctx: ServiceContext,
  input: { code: string; ip: string },
): Promise<ClaimResponse> {
  assertCodeAttemptAllowed(ctx, FLOW, input.ip);
  const now = ctx.clock();
  const registrationToken = randomToken();
  const claimExpiresAt = addMinutes(now, ctx.env.REGISTRATION_WINDOW_MIN);
  const claimTokenHash = keyedHash(ctx.env.CODE_HASH_SECRET, registrationToken);

  const won = await ctx.data.repos.accessCodes.claimInvite({
    codeHash: hashCode(ctx, input.code),
    now,
    claimTokenHash,
    claimExpiresAt,
  });
  if (won !== 1) return failCodeAttempt(ctx, FLOW, input.ip);

  const code = await ctx.data.repos.accessCodes.findByClaimTokenHash(claimTokenHash);
  if (!code) throw new Error('Claimed invite not found');
  await ctx.data.repos.audit.record({
    action: 'access_code.claimed',
    entity: 'access_code',
    entityId: code.id,
    meta: { ip: input.ip },
    at: now,
  });
  // Phase 19: a client code leads to the client wizard (no job role, device or face scan).
  if (code.purpose === 'CLIENT_INVITE') {
    return { kind: 'CLIENT', registrationToken, expiresAt: claimExpiresAt.toISOString() };
  }
  if (!code.deviceMode) throw new Error('Claimed invite has no device mode');

  return {
    kind: 'EMPLOYEE',
    registrationToken,
    expiresAt: claimExpiresAt.toISOString(),
    deviceMode: code.deviceMode,
    workType: code.workType ?? 'OFFICE',
    presetJobRoleId: code.presetJobRoleId,
    jobRoles: await ctx.data.repos.jobRoles.list(),
    faceEnrollmentRequired: ctx.env.FACE_ENROLLMENT_REQUIRED,
  };
}

/** Field checks that do not depend on the database state of the code. */
async function validateDetails(
  ctx: ServiceContext,
  code: AccessCode,
  body: RegisterCompleteBody,
): Promise<void> {
  if (body.consentVersion !== CONSENT_VERSION) {
    throw badRequest(
      'The consent text has changed. Please read it again and accept.',
      'CONSENT_OUTDATED',
    );
  }
  const problem = checkPassword(body.password, body.email);
  if (problem) throw badRequest(PASSWORD_PROBLEM_MESSAGES[problem], 'WEAK_PASSWORD');

  if (code.presetJobRoleId && body.jobRoleId !== code.presetJobRoleId) {
    throw badRequest('The job role was set by the owner and cannot be changed.', 'JOB_ROLE_LOCKED');
  }
  if (!(await ctx.data.repos.jobRoles.findById(body.jobRoleId))) {
    throw badRequest('Unknown job role', 'UNKNOWN_JOB_ROLE');
  }
  if (ctx.env.FACE_ENROLLMENT_REQUIRED && !body.faceTemplate) {
    throw badRequest('The face scan is required to finish registration.', 'FACE_REQUIRED');
  }
  if (await ctx.data.repos.users.findByEmail(body.email)) throw emailTaken();
}

/**
 * Final step: creates the employee in ONE transaction (code USED, user, face template,
 * consent, audit). Any failure leaves nothing behind and the code stays CLAIMED, so the
 * employee can fix the form and retry. A retry after success returns the same result.
 */
export async function complete(
  ctx: ServiceContext,
  body: RegisterCompleteBody,
  ip = 'unknown',
): Promise<RegisterCompleteResponse> {
  const now = ctx.clock();
  const tokenHash = keyedHash(ctx.env.CODE_HASH_SECRET, body.token);
  const code = await ctx.data.repos.accessCodes.findByClaimTokenHash(tokenHash);
  if (!code || code.purpose !== 'INVITE' || !code.deviceMode) throw invalidCode();

  const replay = replayResult(code);
  if (replay) return replay;
  if (code.status !== 'CLAIMED' || !code.claimExpiresAt || code.claimExpiresAt <= now) {
    throw invalidCode();
  }

  await validateDetails(ctx, code, body);
  const face = body.faceTemplate;
  const photoJpeg = body.profilePhoto ? decodeProfilePhoto(body.profilePhoto) : null;
  if (face) assertCurrentFaceModel(face);
  const passwordHash = await hashPassword(body.password);
  const deviceMode = code.deviceMode;
  // Phase 15: an invite from before work types is an office worker.
  const workType = code.workType ?? 'OFFICE';
  // 2026-12-15: the owner's terms from the invite (older invites: full time, no salary).
  // Freelancers have neither; the invite schema already refuses them.
  const schedule = workType === 'FREELANCER' ? FULL_TIME : scheduleOf(code);
  const salary =
    workType !== 'FREELANCER' && code.monthlySalary !== null
      ? {
          monthlyRupees: code.monthlySalary,
          kmRatePaise: workType === 'FIELD' ? (code.kmRatePaise ?? 0) : null,
        }
      : null;

  const result = await ctx.data
    .transaction(async (repos) => {
      if (face) {
        // (R) Duplicate face: one person cannot hold two accounts. The invite is cancelled, the
        // owner is alerted, and the employee gets one message that never says who matched.
        // The lock stops two enrolments at the same moment from both passing.
        await repos.users.lockFaceEnrollment();
        const duplicateOf = await findDuplicateFace(ctx, repos, face);
        if (duplicateOf) {
          await repos.accessCodes.revoke(code.id);
          await recordDuplicateFace(repos, {
            flow: 'registration',
            matchedUserId: duplicateOf,
            accessCodeId: code.id,
            ip,
            at: now,
          });
          return { kind: 'duplicate' as const, duplicateOf };
        }
      }
      // Guard against two submits racing: only one can move CLAIMED -> USED.
      if ((await repos.accessCodes.useClaimed({ id: code.id, now })) !== 1) {
        const current = await repos.accessCodes.findById(code.id);
        const again = current && replayResult(current);
        if (again) return { kind: 'done' as const, ...again, created: false };
        throw invalidCode();
      }

      // The id is chosen here so the face template can be bound to it (AES-GCM associated data).
      const userId = randomUUID();
      const user = await repos.users.create({
        id: userId,
        email: body.email,
        name: body.name,
        phone: body.phone,
        emergencyContactName: body.emergencyContactName,
        emergencyContactPhone: body.emergencyContactPhone,
        joiningDate: dateOnlyToDb(istDateString(now)),
        passwordHash,
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        jobRoleId: body.jobRoleId,
        // Always the owner's choice from the code; the request cannot carry these fields.
        deviceMode,
        workType,
        ...scheduleColumns(schedule),
        ...(face
          ? {
              faceTemplate: encryptFaceTemplate(ctx.env.FACE_ENCRYPTION_KEY, userId, face),
              faceModelVersion: face.modelVersion,
              faceEnrolledAt: now,
            }
          : {}),
        ...(photoJpeg ? { profilePhotoAt: now } : {}),
        createdAt: now,
      });
      if (photoJpeg) {
        await repos.profilePhotos.put(
          userId,
          encryptProfilePhoto(ctx.env.FACE_ENCRYPTION_KEY, userId, photoJpeg),
          now,
        );
      }
      await repos.consent.create({
        userId: user.id,
        consentVersion: body.consentVersion,
        acceptedAt: now,
      });
      if (salary) {
        // Entered by the owner with the invite; the owner stays the one who set it.
        await repos.salaries.upsert(user.id, salary, code.createdById);
        await repos.audit.record({
          actorUserId: code.createdById,
          action: 'salary.changed',
          entity: 'user',
          entityId: user.id,
          // Never the amounts.
          meta: {
            hadSalary: false,
            hasSalary: true,
            hasKmRate: salary.kmRatePaise !== null,
            fromInvite: code.id,
          },
          at: now,
        });
      }
      await repos.accessCodes.setRegisteredUser(code.id, user.id);
      await repos.audit.record({
        actorUserId: user.id,
        action: 'access_code.used',
        entity: 'access_code',
        entityId: code.id,
        at: now,
      });
      await repos.audit.record({
        actorUserId: user.id,
        action: 'registration.completed',
        entity: 'user',
        entityId: user.id,
        meta: {
          jobRoleId: body.jobRoleId,
          deviceMode,
          workType,
          employmentType: schedule.employmentType,
          faceEnrolled: Boolean(face),
          faceLooks: face?.descriptors.length ?? 0,
          consentVersion: body.consentVersion,
        },
        at: now,
      });
      return { kind: 'done' as const, userId: user.id, deviceMode, workType, created: true };
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw emailTaken();
      throw err;
    });

  if (result.kind === 'duplicate') {
    await alertDuplicateFace(ctx, 'registration', result.duplicateOf, now);
    throw faceRejected();
  }
  if (result.created) {
    ctx.bus.emit('employee:registered', {
      userId: result.userId,
      name: body.name,
      email: body.email,
      phone: body.phone,
      jobRoleId: body.jobRoleId,
      deviceMode,
      workType,
      at: now.toISOString(),
    });
  }
  return { userId: result.userId, deviceMode: result.deviceMode, workType: result.workType };
}

/** A code already USED by this token returns the original result (network-retry safe). */
function replayResult(code: AccessCode): RegisterCompleteResponse | null {
  if (code.status === 'USED' && code.registeredUserId && code.deviceMode) {
    return {
      userId: code.registeredUserId,
      deviceMode: code.deviceMode,
      workType: code.workType ?? 'OFFICE',
    };
  }
  return null;
}

export function getClientTerms(): ClientTerms {
  return { version: CLIENT_TERMS_VERSION, text: CLIENT_TERMS_TEXT };
}

/**
 * Phase 19: registers a client with a claimed CLIENT_INVITE code, in ONE transaction (code USED,
 * user, terms acceptance, audit). The same generic error as the employee flow for any code
 * problem; a retry after success returns the same user.
 */
export async function completeClient(
  ctx: ServiceContext,
  body: ClientRegisterBody,
): Promise<ClientRegisterResponse> {
  const now = ctx.clock();
  const tokenHash = keyedHash(ctx.env.CODE_HASH_SECRET, body.token);
  const code = await ctx.data.repos.accessCodes.findByClaimTokenHash(tokenHash);
  if (!code || code.purpose !== 'CLIENT_INVITE') throw invalidCode();
  if (code.status === 'USED' && code.registeredUserId) return { userId: code.registeredUserId };
  if (code.status !== 'CLAIMED' || !code.claimExpiresAt || code.claimExpiresAt <= now) {
    throw invalidCode();
  }
  if (body.termsVersion !== CLIENT_TERMS_VERSION) {
    throw badRequest(
      'The terms have changed. Please read them again and accept.',
      'TERMS_OUTDATED',
    );
  }
  // A client is an outsider: refused attempts per token are limited, so one code cannot be used
  // to test which emails have accounts.
  const limiter = ctx.limiters.clientRegistration;
  if (limiter.isBlocked(tokenHash)) throw rateLimited();
  const problem = checkPassword(body.password, body.email);
  if (problem) {
    limiter.recordFailure(tokenHash);
    throw badRequest(PASSWORD_PROBLEM_MESSAGES[problem], 'WEAK_PASSWORD');
  }
  if (await ctx.data.repos.users.findByEmail(body.email)) {
    limiter.recordFailure(tokenHash);
    throw emailTaken();
  }
  const passwordHash = await hashPassword(body.password);

  const result = await ctx.data
    .transaction(async (repos) => {
      if ((await repos.accessCodes.useClaimed({ id: code.id, now })) !== 1) {
        const current = await repos.accessCodes.findById(code.id);
        if (current?.status === 'USED' && current.registeredUserId) {
          return { userId: current.registeredUserId, created: false };
        }
        throw invalidCode();
      }
      const user = await repos.users.create({
        email: body.email,
        name: body.name,
        companyName: body.companyName ?? null,
        phone: body.phone ?? null,
        joiningDate: dateOnlyToDb(istDateString(now)),
        passwordHash,
        role: 'CLIENT',
        status: 'ACTIVE',
        createdAt: now,
      });
      await repos.consent.create({
        userId: user.id,
        consentVersion: body.termsVersion,
        acceptedAt: now,
      });
      await repos.accessCodes.setRegisteredUser(code.id, user.id);
      await repos.audit.record({
        actorUserId: user.id,
        action: 'access_code.used',
        entity: 'access_code',
        entityId: code.id,
        at: now,
      });
      await repos.audit.record({
        actorUserId: user.id,
        action: 'client.registered',
        entity: 'user',
        entityId: user.id,
        meta: { termsVersion: body.termsVersion, hasCompany: body.companyName !== undefined },
        at: now,
      });
      return { userId: user.id, created: true };
    })
    .catch((err: unknown) => {
      if (isUniqueViolation(err)) throw emailTaken();
      throw err;
    });
  if (result.created) {
    ctx.bus.emit('client:registered', {
      userId: result.userId,
      name: body.name,
      companyName: body.companyName ?? null,
      at: now.toISOString(),
    });
  }
  return { userId: result.userId };
}
