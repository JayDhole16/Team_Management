import type { DetectedFace } from './engine';

/** Why a frame cannot be used for enrolment (ONBOARDING_FLOW step 4 quality checks). */
export type FrameProblem =
  'no_face' | 'many_faces' | 'too_small' | 'too_dark' | 'too_bright' | 'blurry';

export const FRAME_PROBLEM_MESSAGES: Record<FrameProblem, string> = {
  no_face: 'We cannot see a face. Look at the camera.',
  many_faces: 'More than one face is in view. Only you should be in the picture.',
  too_small: 'Move a little closer to the camera.',
  too_dark: 'It is too dark. Turn on a light in front of you.',
  too_bright: 'Too much light. Move away from the window or turn the light down.',
  blurry: 'The picture is blurry. Keep still for a moment.',
};

/**
 * Starting limits; tune with real webcams (MANUAL_TASKS Phase 9). Brightness is the mean
 * luma (0-255) of the face area, sharpness the variance of its Laplacian.
 */
export const QUALITY_LIMITS = {
  minFaceShare: 0.18,
  minBrightness: 45,
  maxBrightness: 225,
  minSharpness: 12,
} as const;

export interface FrameFacts {
  faces: DetectedFace[];
  frameWidth: number;
  /** Of the (single) face area; ignored when there is not exactly one face. */
  brightness: number;
  sharpness: number;
}

/** The first problem with this frame, or null when it is good enough to enrol. */
export function checkFrame(f: FrameFacts): FrameProblem | null {
  if (f.faces.length === 0) return 'no_face';
  if (f.faces.length > 1) return 'many_faces';
  const face = f.faces[0];
  if (!face || face.box[2] < f.frameWidth * QUALITY_LIMITS.minFaceShare) return 'too_small';
  if (f.brightness < QUALITY_LIMITS.minBrightness) return 'too_dark';
  if (f.brightness > QUALITY_LIMITS.maxBrightness) return 'too_bright';
  if (f.sharpness < QUALITY_LIMITS.minSharpness) return 'blurry';
  return null;
}

/**
 * Brightness and sharpness of an RGBA image (e.g. the face area drawn into a small canvas).
 * Pure, so it is unit-tested without a browser.
 */
export function imageStats(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { brightness: number; sharpness: number } {
  const luma = new Float32Array(width * height);
  let sum = 0;
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4] ?? 0;
    const g = data[i * 4 + 1] ?? 0;
    const b = data[i * 4 + 2] ?? 0;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    luma[i] = y;
    sum += y;
  }
  const brightness = width * height > 0 ? sum / (width * height) : 0;

  // Variance of the 4-neighbour Laplacian over the inner pixels: low for a blurred picture.
  let n = 0;
  let mean = 0;
  let m2 = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap =
        (luma[i - 1] ?? 0) +
        (luma[i + 1] ?? 0) +
        (luma[i - width] ?? 0) +
        (luma[i + width] ?? 0) -
        4 * (luma[i] ?? 0);
      n++;
      const delta = lap - mean;
      mean += delta / n;
      m2 += delta * (lap - mean);
    }
  }
  return { brightness, sharpness: n > 1 ? m2 / (n - 1) : 0 };
}
