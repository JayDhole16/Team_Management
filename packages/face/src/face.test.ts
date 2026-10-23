import { faceDistance, PROFILE_PHOTO_MAX_BYTES } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { cameraProblem } from './camera';
import type { DetectedFace } from './engine';
import { buildLook, poseForFrame } from './enroll';
import { createFakeEngine, fakeDescriptor, FAKE_ENGINE_NAME } from './fake-engine';
import { encodeUnderLimit, planPhotoCrop } from './photo';
import { summarisePresence } from './presence';
import { checkFrame, imageStats, QUALITY_LIMITS } from './quality';

const face = (person: number, width = 200): DetectedFace => ({
  box: [100, 80, width, width],
  score: 0.9,
  descriptor: fakeDescriptor(person),
});

describe('checkFrame', () => {
  const good = { faces: [face(1)], frameWidth: 640, brightness: 120, sharpness: 80 };

  it('accepts one clear, large, well-lit face', () => {
    expect(checkFrame(good)).toBeNull();
  });

  it('names the first problem', () => {
    expect(checkFrame({ ...good, faces: [] })).toBe('no_face');
    expect(checkFrame({ ...good, faces: [face(1), face(2)] })).toBe('many_faces');
    expect(checkFrame({ ...good, faces: [face(1, 60)] })).toBe('too_small');
    expect(checkFrame({ ...good, brightness: QUALITY_LIMITS.minBrightness - 1 })).toBe('too_dark');
    expect(checkFrame({ ...good, brightness: QUALITY_LIMITS.maxBrightness + 1 })).toBe(
      'too_bright',
    );
    expect(checkFrame({ ...good, sharpness: 1 })).toBe('blurry');
  });
});

describe('imageStats', () => {
  const rgba = (w: number, h: number, value: (x: number, y: number) => number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = value(x, y);
        data.set([v, v, v, 255], (y * w + x) * 4);
      }
    return data;
  };

  it('a flat grey picture has its brightness and no sharpness', () => {
    const s = imageStats(
      rgba(16, 16, () => 100),
      16,
      16,
    );
    expect(s.brightness).toBeCloseTo(100, 0);
    expect(s.sharpness).toBeCloseTo(0);
  });

  it('a checkerboard is sharp; a smooth gradient is not', () => {
    const sharp = imageStats(
      rgba(16, 16, (x, y) => ((x + y) % 2 ? 220 : 30)),
      16,
      16,
    );
    const smooth = imageStats(
      rgba(16, 16, (x) => x * 8),
      16,
      16,
    );
    expect(sharp.sharpness).toBeGreaterThan(1000);
    expect(smooth.sharpness).toBeLessThan(QUALITY_LIMITS.minSharpness);
  });
});

describe('enrolment', () => {
  it('guides straight, left, right', () => {
    expect([0, 1, 2, 3, 4, 9].map(poseForFrame)).toEqual([
      'straight',
      'straight',
      'left',
      'right',
      'straight',
      'straight',
    ]);
  });

  it('averages one steady person into a look close to every frame', () => {
    const frames = [1, 2, 3, 4, 5].map((n) => fakeDescriptor(7, n));
    const look = buildLook(frames);
    expect(look.ok).toBe(true);
    if (look.ok) expect(faceDistance(look.descriptor, fakeDescriptor(7, 99))).toBeLessThan(0.1);
  });

  it('refuses too few frames, or frames of two people', () => {
    expect(buildLook([fakeDescriptor(1), fakeDescriptor(1, 2)])).toEqual({
      ok: false,
      problem: 'too_few',
    });
    expect(
      buildLook([fakeDescriptor(1), fakeDescriptor(1, 2), fakeDescriptor(2), fakeDescriptor(2, 3)]),
    ).toEqual({ ok: false, problem: 'inconsistent' });
  });
});

describe('profile photo', () => {
  it('crops a square around the face inside the frame, at most 512 px', () => {
    expect(planPhotoCrop([300, 200, 100, 120], 640, 480)).toEqual({
      sx: 242,
      sy: 152,
      side: 216,
      outSide: 216,
    });
    // Near the edge: shifted to stay inside the frame.
    expect(planPhotoCrop([0, 0, 100, 100], 640, 480)).toMatchObject({ sx: 0, sy: 0 });
    // A face filling a large frame: scaled down to 512.
    expect(planPhotoCrop([200, 100, 700, 700], 1920, 1080).outSide).toBe(512);
  });

  it('lowers the JPEG quality until it is under 200 KB', async () => {
    const tried: number[] = [];
    const blob = await encodeUnderLimit(async (q) => {
      tried.push(q);
      return new Blob([new Uint8Array(q > 0.6 ? PROFILE_PHOTO_MAX_BYTES + 1 : 50_000)]);
    });
    expect(blob.size).toBe(50_000);
    expect(tried).toEqual([0.85, 0.75, 0.65, 0.5]);
    await expect(
      encodeUnderLimit(async () => new Blob([new Uint8Array(PROFILE_PHOTO_MAX_BYTES + 1)])),
    ).rejects.toThrow();
  });
});

describe('summarisePresence', () => {
  const looks = [fakeDescriptor(3)];

  it('no face in any frame: not present', () => {
    expect(summarisePresence([[], []], looks)).toEqual({ facePresent: false, score: null });
  });

  it('the closest face of any frame wins', () => {
    const s = summarisePresence([[face(9)], [face(9), face(3)], []], looks);
    expect(s.facePresent).toBe(true);
    expect(s.score).toBeLessThan(0.2);
    const stranger = summarisePresence([[face(9)]], looks);
    expect(stranger.score).toBeGreaterThan(1);
  });

  it('without a template only presence is known', () => {
    expect(summarisePresence([[face(9)]], null)).toEqual({ facePresent: true, score: null });
  });
});

describe('cameraProblem', () => {
  it('maps browser errors to plain problems', () => {
    const err = (name: string) => Object.assign(new Error('x'), { name });
    expect(cameraProblem(err('NotAllowedError'))).toBe('denied');
    expect(cameraProblem(err('NotFoundError'))).toBe('not_found');
    expect(cameraProblem(err('NotReadableError'))).toBe('in_use');
    expect(cameraProblem({ name: 'SecurityError' })).toBe('denied');
    expect(cameraProblem('weird')).toBe('other');
  });
});

describe('fake engine', () => {
  it('reports the scripted people with stable descriptors', async () => {
    let people = [4];
    const engine = createFakeEngine(() => ({ people }));
    expect(engine.name).toBe(FAKE_ENGINE_NAME);
    await engine.load();
    const canvas = { width: 640, height: 480 } as HTMLCanvasElement;
    const [a] = await engine.analyse(canvas);
    const [b] = await engine.analyse(canvas);
    expect(faceDistance(a?.descriptor ?? [], b?.descriptor ?? [])).toBeLessThan(0.1);
    people = [];
    expect(await engine.analyse(canvas)).toEqual([]);
  });
});
