import {
  bestFaceDistance,
  FACE_DESCRIPTOR_LENGTH,
  FACE_MODEL_VERSION,
  type FaceTemplate,
} from '@lk/shared';
import { decodeDescriptor, decrypt, encodeDescriptor, encrypt } from '../lib/crypto';
import { AppError, badRequest } from '../lib/errors';
import { checkProfileJpeg, stripJpegMetadata } from '../lib/jpeg';
import type { Repos } from '../repositories';
import { hashCode } from './access-code.service';
import { assertCodeAttemptAllowed, failCodeAttempt, type CodeFlow } from './code-attempts';
import type { ServiceContext } from './context';

/**
 * AES-256-GCM with the user id as associated data: a template copied onto another user's
 * row fails to decrypt. The looks (one, or two for people who sometimes wear glasses) are
 * stored back to back as float32.
 */
export function encryptFaceTemplate(
  keyHex: string,
  userId: string,
  template: FaceTemplate,
): Uint8Array<ArrayBuffer> {
  const plain = Buffer.concat(template.descriptors.map((d) => encodeDescriptor(d)));
  return new Uint8Array(encrypt(keyHex, plain, userId));
}

/** Throws if the template was tampered with or belongs to another user. One array per look. */
export function decryptFaceTemplate(
  keyHex: string,
  userId: string,
  stored: Uint8Array,
): number[][] {
  const values = decodeDescriptor(decrypt(keyHex, Buffer.from(stored), userId));
  const looks: number[][] = [];
  for (let i = 0; i + FACE_DESCRIPTOR_LENGTH <= values.length; i += FACE_DESCRIPTOR_LENGTH) {
    looks.push(values.slice(i, i + FACE_DESCRIPTOR_LENGTH));
  }
  return looks;
}

/** The photo gets its own associated data, so it can never be swapped with a template. */
const photoAad = (userId: string) => `photo:${userId}`;

export function encryptProfilePhoto(
  keyHex: string,
  userId: string,
  jpeg: Buffer,
): Uint8Array<ArrayBuffer> {
  return new Uint8Array(encrypt(keyHex, jpeg, photoAad(userId)));
}

export function decryptProfilePhoto(keyHex: string, userId: string, stored: Uint8Array): Buffer {
  return decrypt(keyHex, Buffer.from(stored), photoAad(userId));
}

/** Base64 from the request -> checked JPEG bytes (at most 512x512 and 200 KB), without any
 *  metadata segments. */
export function decodeProfilePhoto(base64: string): Buffer {
  const bytes = Buffer.from(base64, 'base64');
  const check = checkProfileJpeg(bytes);
  if (!check.ok) {
    throw badRequest(
      'The profile photo must be a JPEG of at most 512x512 pixels and 200 KB.',
      'BAD_PHOTO',
    );
  }
  return stripJpegMetadata(bytes);
}

/** Templates of another library version cannot be compared with anyone's. */
export function assertCurrentFaceModel(template: FaceTemplate): void {
  if (template.modelVersion !== FACE_MODEL_VERSION) {
    throw badRequest(
      'This face scan was made by an older version of the app. Reload the page and scan again.',
      'FACE_MODEL_OUTDATED',
    );
  }
}

/**
 * (R) Duplicate-face check (PRD E-0, Q16): the closest active employee whose template of the
 * same model version is within FACE_DUPLICATE_THRESHOLD of any of the new looks.
 * Returns that employee's id, or null.
 */
export async function findDuplicateFace(
  ctx: ServiceContext,
  repos: Repos,
  template: FaceTemplate,
  excludeUserId?: string,
): Promise<string | null> {
  const others = await repos.users.listActiveFaceTemplates();
  let match: { userId: string; distance: number } | null = null;
  for (const other of others) {
    if (other.id === excludeUserId || !other.faceTemplate) continue;
    if (other.faceModelVersion !== template.modelVersion) continue;
    let looks: number[][];
    try {
      looks = decryptFaceTemplate(ctx.env.FACE_ENCRYPTION_KEY, other.id, other.faceTemplate);
    } catch {
      // A template that does not decrypt (wrong key after a restore) cannot be compared.
      continue;
    }
    const distance = bestFaceDistance(template.descriptors, looks);
    if (distance <= ctx.env.FACE_DUPLICATE_THRESHOLD && (!match || distance < match.distance)) {
      match = { userId: other.id, distance };
    }
  }
  return match?.userId ?? null;
}

/** One message for every duplicate-face rejection; it never says who the face matched. */
export const faceRejected = () =>
  new AppError(
    409,
    'FACE_REJECTED',
    'Registration could not be completed. Please ask the owner for help.',
  );

/** The audit row of a refused duplicate face (written inside the enrolment transaction). */
export async function recordDuplicateFace(
  repos: Repos,
  input: {
    flow: 'registration' | 'rescan';
    matchedUserId: string;
    actorUserId?: string;
    accessCodeId: string;
    ip: string;
    at: Date;
  },
): Promise<void> {
  await repos.audit.record({
    actorUserId: input.actorUserId ?? null,
    action: input.flow === 'registration' ? 'registration.duplicate_face' : 'face.duplicate_rescan',
    entity: 'access_code',
    entityId: input.accessCodeId,
    meta: { matchedUserId: input.matchedUserId, ip: input.ip },
    at: input.at,
  });
}

/**
 * The owner's security alert (after the commit). It names the matched employee to the OWNER
 * only; the employee who scanned gets the one plain message.
 */
export async function alertDuplicateFace(
  ctx: ServiceContext,
  flow: 'registration' | 'rescan',
  matchedUserId: string,
  at: Date,
): Promise<void> {
  const matched = await ctx.data.repos.users.findById(matchedUserId);
  ctx.bus.emit('security:alert', {
    kind: 'DUPLICATE_FACE',
    message:
      flow === 'registration'
        ? `A new registration was refused: the face matches ${matched?.name ?? 'an existing team member'}. The invite code was cancelled.`
        : `A face re-scan was refused: the face matches ${matched?.name ?? 'another team member'}.`,
    at: at.toISOString(),
  });
}

const FLOW: CodeFlow = 'recovery';

/**
 * Replaces the signed-in employee's face template and profile photo, authorised by a
 * FACE_RESCAN code. A face that matches another active employee is refused (the code is used up).
 */
export async function rescanFaceTemplate(
  ctx: ServiceContext,
  input: { userId: string; code: string; template: FaceTemplate; profilePhoto: string; ip: string },
): Promise<void> {
  assertCodeAttemptAllowed(ctx, FLOW, input.ip);
  assertCurrentFaceModel(input.template);
  const jpeg = decodeProfilePhoto(input.profilePhoto);
  const now = ctx.clock();
  const key = ctx.env.FACE_ENCRYPTION_KEY;
  const encrypted = encryptFaceTemplate(key, input.userId, input.template);
  const photo = encryptProfilePhoto(key, input.userId, jpeg);

  const result = await ctx.data.transaction(async (repos) => {
    const code = await repos.accessCodes.consumeForUser({
      codeHash: hashCode(ctx, input.code),
      purpose: 'FACE_RESCAN',
      targetUserId: input.userId,
      now,
    });
    if (!code) return { kind: 'bad_code' as const };
    await repos.users.lockFaceEnrollment();
    const duplicateOf = await findDuplicateFace(ctx, repos, input.template, input.userId);
    if (duplicateOf) {
      await recordDuplicateFace(repos, {
        flow: 'rescan',
        matchedUserId: duplicateOf,
        actorUserId: input.userId,
        accessCodeId: code.id,
        ip: input.ip,
        at: now,
      });
      return { kind: 'duplicate' as const, duplicateOf };
    }
    await repos.users.update(input.userId, {
      faceTemplate: encrypted,
      faceModelVersion: input.template.modelVersion,
      faceEnrolledAt: now,
      profilePhotoAt: now,
    });
    await repos.profilePhotos.put(input.userId, photo, now);
    await repos.audit.record({
      actorUserId: input.userId,
      action: 'face.rescanned',
      entity: 'user',
      entityId: input.userId,
      meta: {
        accessCodeId: code.id,
        faceModelVersion: input.template.modelVersion,
        looks: input.template.descriptors.length,
      },
      at: now,
    });
    return { kind: 'done' as const };
  });

  if (result.kind === 'bad_code') await failCodeAttempt(ctx, FLOW, input.ip);
  if (result.kind === 'duplicate') {
    await alertDuplicateFace(ctx, 'rescan', result.duplicateOf, now);
    throw faceRejected();
  }
}

/** Owner only (route): the decrypted JPEG, or null when there is none. */
export async function getProfilePhoto(ctx: ServiceContext, userId: string): Promise<Buffer | null> {
  const row = await ctx.data.repos.profilePhotos.find(userId);
  if (!row) return null;
  return decryptProfilePhoto(ctx.env.FACE_ENCRYPTION_KEY, userId, row.photo);
}

/** The agent's own template for matching on the laptop; null when not enrolled. */
export async function getOwnFaceTemplate(
  ctx: ServiceContext,
  user: { id: string; faceTemplate: Uint8Array | null; faceModelVersion: string | null },
): Promise<FaceTemplate | null> {
  // A template of another face model cannot be compared on the laptop (needs a re-scan).
  if (!user.faceTemplate || user.faceModelVersion !== FACE_MODEL_VERSION) return null;
  try {
    return {
      modelVersion: FACE_MODEL_VERSION,
      descriptors: decryptFaceTemplate(ctx.env.FACE_ENCRYPTION_KEY, user.id, user.faceTemplate),
    };
  } catch {
    // Wrong key after a restore, or damaged data: the agent checks presence only (and stays
    // online) until the owner issues a re-scan code. The template itself is never logged.
    return null;
  }
}
