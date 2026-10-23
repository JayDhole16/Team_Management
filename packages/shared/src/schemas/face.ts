import { z } from 'zod';

/**
 * Face templates (PRD A-3, ARCHITECTURE section 6). The descriptor comes from
 * @vladmandic/human (faceres model, chosen in the Phase 9 spike, docs/FACE_SPIKE.md). Only these
 * numbers leave the employee's device; frames never do. The maths here is shared by the browser,
 * the agent and the server (duplicate check), so all three compare faces the same way.
 */

/** Changes whenever the library or model changes; a template of another version cannot be
 *  compared and the employee needs a re-scan code. */
export const FACE_MODEL_VERSION = 'human-3.3-faceres-1';
export const FACE_DESCRIPTOR_LENGTH = 1024;

/**
 * Up to two looks per employee (decided 2026-10-23): the second is for people who sometimes
 * wear glasses, which moved the descriptor as far as a different person did in the spike.
 */
export const FACE_MAX_LOOKS = 2;

/**
 * Starting thresholds from the spike (normalised Euclidean distance, 0..2, lower = same).
 * Webcam: the same person 0.47-0.65 (dark, backlit), another person 0.89-0.96. Tuned later
 * with FACE_MATCH_THRESHOLD / FACE_DUPLICATE_THRESHOLD.
 */
export const DEFAULT_FACE_MATCH_THRESHOLD = 0.75;
export const DEFAULT_FACE_DUPLICATE_THRESHOLD = 0.75;

export const FaceDescriptorSchema = z
  .array(z.number().finite().min(-1000).max(1000))
  .length(FACE_DESCRIPTOR_LENGTH);
export type FaceDescriptor = z.infer<typeof FaceDescriptorSchema>;

export const FaceTemplateSchema = z
  .object({
    modelVersion: z.string().trim().min(1).max(64),
    /** One per look, each already the average of several frames. */
    descriptors: z.array(FaceDescriptorSchema).min(1).max(FACE_MAX_LOOKS),
  })
  .strict();
export type FaceTemplate = z.infer<typeof FaceTemplateSchema>;

/** The one stored image (PRD Q13): a JPEG of at most 512x512 and 200 KB, base64. */
export const PROFILE_PHOTO_MAX_BYTES = 200 * 1024;
export const PROFILE_PHOTO_MAX_SIDE = 512;
export const ProfilePhotoSchema = z
  .string()
  .max(Math.ceil(PROFILE_PHOTO_MAX_BYTES / 3) * 4)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'must be base64');

/** GET /agent/face-template: the employee's own template, for matching on the laptop. */
export const AgentFaceTemplateSchema = FaceTemplateSchema.nullable();
export type AgentFaceTemplate = z.infer<typeof AgentFaceTemplateSchema>;

// --- Maths (pure) ---

export function normaliseDescriptor(d: readonly number[]): number[] {
  let sum = 0;
  for (const x of d) sum += x * x;
  const n = Math.sqrt(sum) || 1;
  return d.map((x) => x / n);
}

/** Euclidean distance between the normalised descriptors: 0 (same) to 2. */
export function faceDistance(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new Error('Descriptors of different length');
  const x = normaliseDescriptor(a);
  const y = normaliseDescriptor(b);
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += ((x[i] ?? 0) - (y[i] ?? 0)) ** 2;
  return Math.sqrt(sum);
}

/** The closest distance between any probe and any enrolled look. Infinity when either is empty. */
export function bestFaceDistance(
  probes: readonly (readonly number[])[],
  looks: readonly (readonly number[])[],
): number {
  let best = Infinity;
  for (const p of probes) for (const l of looks) best = Math.min(best, faceDistance(p, l));
  return best;
}

/** The normalised mean of several frames' descriptors (one look). */
export function averageDescriptors(list: readonly (readonly number[])[]): number[] {
  const first = list[0];
  if (!first) throw new Error('No descriptors to average');
  const sum = new Array<number>(first.length).fill(0);
  for (const d of list) {
    if (d.length !== first.length) throw new Error('Descriptors of different length');
    d.forEach((x, i) => (sum[i] = (sum[i] ?? 0) + x));
  }
  return normaliseDescriptor(sum.map((x) => x / list.length));
}
