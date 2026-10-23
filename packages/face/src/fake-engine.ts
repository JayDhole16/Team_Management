import { FACE_DESCRIPTOR_LENGTH, FACE_MODEL_VERSION } from '@lk/shared';
import type { DetectedFace, FaceEngine } from './engine';

/** A production web bundle is checked for this string: it must not be there. */
export const FAKE_ENGINE_NAME = 'lk-fake-face-engine';

/** Who the fake camera "sees": a person number (same number = same face), or nobody. */
export interface FakeScene {
  /** People in front of the camera; empty = nobody. */
  people: number[];
  /** Face box as a share of the frame width (default 0.4). */
  size?: number;
}

/** Repeatable pseudo-random numbers (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

/** A stable descriptor per person, with a little frame-to-frame noise. */
export function fakeDescriptor(person: number, frame = 0): number[] {
  const face = seeded(person * 7919 + 1);
  const noise = seeded(person * 104729 + frame * 31 + 17);
  return Array.from({ length: FACE_DESCRIPTOR_LENGTH }, () => face() + 0.03 * noise());
}

/**
 * A stand-in for the face library: unit tests, and the e2e build (VITE_LK_E2E=1), where
 * Playwright decides who is at the camera. It never looks at the pixels.
 */
export function createFakeEngine(scene: () => FakeScene): FaceEngine {
  let frame = 0;
  return {
    name: FAKE_ENGINE_NAME,
    modelVersion: FACE_MODEL_VERSION,
    async load() {},
    async analyse(input): Promise<DetectedFace[]> {
      frame++;
      const { people, size = 0.4 } = scene();
      const width = ('videoWidth' in input ? input.videoWidth : input.width) || 640;
      const side = width * size;
      return people.map((person, i) => ({
        box: [20 + i * side, 20, side, side],
        score: 0.95,
        descriptor: fakeDescriptor(person, frame),
      }));
    },
  };
}
