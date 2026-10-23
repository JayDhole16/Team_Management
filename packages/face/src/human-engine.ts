import { FACE_MODEL_VERSION } from '@lk/shared';
import type { Human } from '@vladmandic/human';
import type { DetectedFace, FaceEngine, FaceInput } from './engine';

/**
 * The real engine: @vladmandic/human with face detection, mesh and description only (Phase 9
 * spike, docs/FACE_SPIKE.md). Frames go to the GPU (WebGL) and nowhere else; nothing is kept.
 *
 * The library (about 1.5 MB with TensorFlow.js) is imported only when `load()` runs, so pages
 * that never scan a face do not download it.
 */
export function createHumanEngine(options: { modelBasePath: string }): FaceEngine {
  let human: Human | null = null;

  return {
    name: 'human',
    modelVersion: FACE_MODEL_VERSION,

    async load() {
      if (human) return;
      const { Human } = await import('@vladmandic/human');
      const h = new Human({
        modelBasePath: options.modelBasePath,
        backend: 'webgl',
        // The built-in warm-up fetches a data: URL, which our CSP (connect-src) blocks.
        warmup: 'none',
        cacheSensitivity: 0,
        filter: { enabled: false },
        face: {
          enabled: true,
          detector: { rotation: false, maxDetected: 3, minConfidence: 0.5, return: false },
          mesh: { enabled: true },
          iris: { enabled: false },
          attention: { enabled: false },
          description: { enabled: true },
          emotion: { enabled: false },
          antispoof: { enabled: false },
          liveness: { enabled: false },
        },
        body: { enabled: false },
        hand: { enabled: false },
        object: { enabled: false },
        gesture: { enabled: false },
        segmentation: { enabled: false },
      });
      await h.load();
      // Our own warm-up on a blank canvas compiles the GPU shaders (seconds the first time).
      const blank = document.createElement('canvas');
      blank.width = 64;
      blank.height = 64;
      await h.detect(blank);
      human = h;
    },

    async analyse(input: FaceInput): Promise<DetectedFace[]> {
      if (!human) throw new Error('Face engine not loaded');
      const result = await human.detect(input);
      return result.face
        .filter((f) => (f.embedding?.length ?? 0) > 0)
        .map((f) => ({
          box: [f.box[0], f.box[1], f.box[2], f.box[3]],
          score: f.score,
          descriptor: Array.from(f.embedding ?? []),
        }));
    },
  };
}
