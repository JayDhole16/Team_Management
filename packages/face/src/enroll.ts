import { averageDescriptors, faceDistance } from '@lk/shared';

/** Guided capture (ONBOARDING_FLOW step 4): about 5 frames per look. */
export const FRAMES_PER_LOOK = 5;

export type Pose = 'straight' | 'left' | 'right';

export const POSE_PROMPTS: Record<Pose, string> = {
  straight: 'Look straight at the camera',
  left: 'Turn your head slightly to the left',
  right: 'Turn your head slightly to the right',
};

const POSE_ORDER: readonly Pose[] = ['straight', 'straight', 'left', 'right', 'straight'];

/** Which way to look for the n-th good frame (0-based). */
export function poseForFrame(n: number): Pose {
  return POSE_ORDER[Math.min(n, POSE_ORDER.length - 1)] ?? 'straight';
}

/**
 * Frames further than this from their own average are not one steady person (someone else
 * stepped in, or a frame caught a bad angle). The spike measured at most 0.54 for one person.
 */
export const LOOK_CONSISTENCY_MAX = 0.7;

export type LookResult =
  { ok: true; descriptor: number[] } | { ok: false; problem: 'too_few' | 'inconsistent' };

/** Averages the good frames of one look into a single descriptor. */
export function buildLook(frames: readonly number[][]): LookResult {
  if (frames.length < 3) return { ok: false, problem: 'too_few' };
  const descriptor = averageDescriptors(frames);
  const worst = Math.max(...frames.map((f) => faceDistance(f, descriptor)));
  if (worst > LOOK_CONSISTENCY_MAX) return { ok: false, problem: 'inconsistent' };
  return { ok: true, descriptor };
}

export const LOOK_PROBLEM_MESSAGES: Record<'too_few' | 'inconsistent', string> = {
  too_few: 'We could not get enough clear pictures. Try again.',
  inconsistent: 'The pictures did not match each other. Keep only your face in view and try again.',
};
