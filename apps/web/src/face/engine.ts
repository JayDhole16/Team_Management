import { createFakeEngine, createHumanEngine, type FaceEngine, type FakeScene } from '@lk/face';

declare global {
  interface Window {
    /** e2e only (VITE_LK_E2E=1): who the fake camera "sees". Set by Playwright. */
    __LK_FAKE_FACE__?: FakeScene;
  }
}

let engine: FaceEngine | null = null;

/**
 * The face engine for this page. A production build always gets the real library: the e2e
 * fake is chosen by a build-time constant, so the bundler drops it. `pnpm build` refuses
 * VITE_LK_E2E and checks the output (scripts/check-no-fake-face.mjs), and e2e/face.spec does too.
 */
export function faceEngine(): FaceEngine {
  if (!engine) {
    engine =
      import.meta.env.VITE_LK_E2E === '1'
        ? createFakeEngine(() => window.__LK_FAKE_FACE__ ?? { people: [1] })
        : createHumanEngine({ modelBasePath: '/models/human/' });
  }
  return engine;
}

/** The fake engine does not look at pixels, so brightness and sharpness are not checked. */
export const CHECK_IMAGE_QUALITY = import.meta.env.VITE_LK_E2E !== '1';
