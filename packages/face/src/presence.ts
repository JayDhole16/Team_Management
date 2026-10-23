import { bestFaceDistance } from '@lk/shared';
import type { DetectedFace } from './engine';

/** What the agent's camera check reports to decideIdleCheck (ARCHITECTURE section 5). */
export interface PresenceSummary {
  facePresent: boolean;
  /** Best (lowest) distance of any face in any frame to any enrolled look; null without a face
   *  or without a template. */
  score: number | null;
}

/**
 * Several frames of one check, summarised: a face in any frame counts as present, and the
 * closest match wins (someone walking past in one frame does not fail the employee).
 */
export function summarisePresence(
  frames: readonly DetectedFace[][],
  looks: readonly number[][] | null,
): PresenceSummary {
  const faces = frames.flat();
  if (faces.length === 0) return { facePresent: false, score: null };
  if (!looks || looks.length === 0) return { facePresent: true, score: null };
  return {
    facePresent: true,
    score: bestFaceDistance(
      faces.map((f) => f.descriptor),
      looks,
    ),
  };
}
