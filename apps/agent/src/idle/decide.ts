import type { IdleReason } from '@lk/shared';

/** Everything one idle check knows (ARCHITECTURE section 5). */
export interface IdleCheckInput {
  /** Seconds since the last keyboard or mouse input, system-wide. */
  inputIdleSeconds: number;
  /** The employee's idle interval in seconds: input within it counts as activity. */
  windowSeconds: number;
  /** Renders, exports, high CPU (PRD Q7). */
  backgroundWorkDetected: boolean;
  /** Screen locked at check time: the camera is not opened (decided 2026-10-23). */
  screenLocked: boolean;
  cameraAvailable: boolean;
  facePresent: boolean;
  /** Distance to the enrolled face (lower = same person); null when there is no template to
   *  compare with, which skips the match. */
  faceMatchScore: number | null;
  threshold: number;
}

export type IdleDecision = { ok: true } | { ok: false; reason: IdleReason; screenLocked?: true };

/**
 * Pass only if (recent input OR background work) AND a face is present AND it matches the
 * enrolled employee (PRD A-4). The camera reasons come first: a covered lens is reported as
 * itself, never hidden behind "no activity".
 */
export function decideIdleCheck(input: IdleCheckInput): IdleDecision {
  if (input.screenLocked) return { ok: false, reason: 'NO_ACTIVITY', screenLocked: true };
  const activityOk = input.inputIdleSeconds < input.windowSeconds || input.backgroundWorkDetected;
  if (!input.cameraAvailable) return { ok: false, reason: 'CAMERA_UNAVAILABLE' };
  if (!input.facePresent) return { ok: false, reason: 'NO_FACE' };
  if (input.faceMatchScore !== null && input.faceMatchScore > input.threshold) {
    return { ok: false, reason: 'FACE_MISMATCH' };
  }
  if (!activityOk) return { ok: false, reason: 'NO_ACTIVITY' };
  return { ok: true };
}
