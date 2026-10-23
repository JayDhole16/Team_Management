/** One face found in a frame. `box` is [x, y, width, height] in frame pixels. */
export interface DetectedFace {
  box: [number, number, number, number];
  score: number;
  descriptor: number[];
}

/** Something the engine can look at: a playing <video> or a canvas. */
export type FaceInput = HTMLVideoElement | HTMLCanvasElement;

/**
 * The face library behind one small interface, so the wizard and the agent do not depend on
 * it directly and tests can use a fake (packages/face/src/fake-engine.ts).
 */
export interface FaceEngine {
  /** Which engine this is ('human', or the e2e fake: a production build must never contain it). */
  readonly name: string;
  /** FACE_MODEL_VERSION of the templates this engine produces. */
  readonly modelVersion: string;
  /** Loads the models and warms up the GPU. Slow the first time (shader compilation), so call
   *  it BEFORE turning the camera on. */
  load(): Promise<void>;
  analyse(input: FaceInput): Promise<DetectedFace[]>;
}
