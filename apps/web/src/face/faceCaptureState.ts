import { DEFAULT_FACE_MATCH_THRESHOLD, faceDistance } from '@lk/shared';
import {
  FRAMES_PER_LOOK,
  LOOK_PROBLEM_MESSAGES,
  POSE_PROMPTS,
  poseForFrame,
  type CameraProblem,
} from '@lk/face';

/**
 * The guided face scan (ONBOARDING_FLOW step 4) as a pure reducer; FaceCapture.tsx runs the
 * camera and the face engine and reports frames here.
 *
 * intro -> loading (models, camera still off) -> capturing look 1 (5 good frames)
 *   -> [between_looks -> capturing look 2]   when the person sometimes wears glasses
 *   -> review_photo (Use this photo / Retake) -> done
 */
export type CapturePhase =
  | 'intro'
  | 'loading'
  | 'camera_error'
  | 'capturing'
  | 'between_looks'
  | 'look_failed'
  | 'retake_photo'
  | 'review_photo'
  | 'done';

export interface CaptureState {
  phase: CapturePhase;
  /** "I sometimes wear glasses": two looks (decided 2026-10-23). */
  twoLooks: boolean;
  /** 0 or 1 */
  look: number;
  /** Good frames of the current look. */
  frames: number[][];
  /** Finished looks (one averaged descriptor each). */
  looks: number[][];
  /** Live hint while capturing, or the reason for camera_error / look_failed. */
  message: string | null;
  cameraProblem: CameraProblem | null;
  /** A photo is waiting for the employee to confirm it. */
  hasPhoto: boolean;
}

export const initialCapture: CaptureState = {
  phase: 'intro',
  twoLooks: false,
  look: 0,
  frames: [],
  looks: [],
  message: null,
  cameraProblem: null,
  hasPhoto: false,
};

export type CaptureAction =
  | { type: 'set_two_looks'; value: boolean }
  | { type: 'start' }
  | { type: 'camera_ready' }
  | { type: 'camera_failed'; problem: CameraProblem; message: string }
  | { type: 'hint'; message: string | null }
  | { type: 'good_frame'; descriptor: number[]; photo: boolean }
  | { type: 'look_done'; descriptor: number[] }
  | { type: 'look_failed'; problem: 'too_few' | 'inconsistent' }
  | { type: 'retry_look' }
  | { type: 'next_look' }
  | { type: 'retake_photo' }
  | { type: 'photo_taken' }
  | { type: 'confirm_photo' }
  | { type: 'restart' };

export function captureReducer(state: CaptureState, action: CaptureAction): CaptureState {
  switch (action.type) {
    case 'set_two_looks':
      return state.phase === 'intro' ? { ...state, twoLooks: action.value } : state;
    case 'start':
      return { ...initialCapture, twoLooks: state.twoLooks, phase: 'loading' };
    case 'camera_ready':
      return state.phase === 'loading' ? { ...state, phase: 'capturing', message: null } : state;
    case 'camera_failed':
      return {
        ...state,
        phase: 'camera_error',
        cameraProblem: action.problem,
        message: action.message,
      };
    case 'hint':
      return state.phase === 'capturing' || state.phase === 'retake_photo'
        ? { ...state, message: action.message }
        : state;
    case 'good_frame':
      if (state.phase !== 'capturing' || state.frames.length >= FRAMES_PER_LOOK) return state;
      return {
        ...state,
        frames: [...state.frames, action.descriptor],
        hasPhoto: state.hasPhoto || action.photo,
        message: null,
      };
    case 'look_done': {
      if (state.phase !== 'capturing') return state;
      const looks = [...state.looks, action.descriptor];
      const more = state.twoLooks && looks.length < 2;
      return {
        ...state,
        looks,
        frames: [],
        message: null,
        phase: more ? 'between_looks' : state.hasPhoto ? 'review_photo' : 'retake_photo',
      };
    }
    case 'look_failed':
      return {
        ...state,
        phase: 'look_failed',
        frames: [],
        // The first look's photo is taken again with its first frame.
        hasPhoto: state.look === 0 ? false : state.hasPhoto,
        message: LOOK_PROBLEM_MESSAGES[action.problem],
      };
    case 'retry_look':
      return state.phase === 'look_failed'
        ? { ...state, phase: 'capturing', frames: [], message: null }
        : state;
    case 'next_look':
      return state.phase === 'between_looks'
        ? { ...state, phase: 'capturing', look: state.look + 1, message: null }
        : state;
    case 'retake_photo':
      return state.phase === 'review_photo'
        ? { ...state, phase: 'retake_photo', hasPhoto: false, message: null }
        : state;
    case 'photo_taken':
      return state.phase === 'retake_photo'
        ? { ...state, phase: 'review_photo', hasPhoto: true, message: null }
        : state;
    case 'confirm_photo':
      return state.phase === 'review_photo' && state.hasPhoto
        ? { ...state, phase: 'done', message: null }
        : state;
    case 'restart':
      return { ...initialCapture, twoLooks: state.twoLooks };
  }
}

export const PHOTO_OTHER_PERSON_MESSAGE =
  'The profile photo must show the person who was just scanned.';

/**
 * A retaken profile photo must show the same person as the first scan, so the owner never sees
 * someone other than the face the agent checks (security review M1).
 */
export function photoMatchesScan(descriptor: readonly number[], firstLook: readonly number[]) {
  return faceDistance(descriptor, firstLook) <= DEFAULT_FACE_MATCH_THRESHOLD;
}

/** True while the camera must be on. */
export function cameraWanted(phase: CapturePhase): boolean {
  return (
    phase === 'capturing' ||
    phase === 'between_looks' ||
    phase === 'look_failed' ||
    phase === 'retake_photo' ||
    phase === 'review_photo'
  );
}

/** What to tell the person to do right now. */
export function currentPrompt(state: CaptureState): string {
  switch (state.phase) {
    case 'capturing':
      return POSE_PROMPTS[poseForFrame(state.frames.length)];
    case 'retake_photo':
      return 'Look straight at the camera for your profile photo';
    case 'between_looks':
      return 'Now put your glasses on (or take them off), then press Continue.';
    default:
      return '';
  }
}

/** Heading of the current look, e.g. "Scan 2 of 2". */
export function lookTitle(state: CaptureState): string {
  return state.twoLooks ? `Scan ${state.look + 1} of 2` : 'Face scan';
}
