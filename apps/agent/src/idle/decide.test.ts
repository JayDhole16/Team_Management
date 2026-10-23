import { describe, expect, it } from 'vitest';
import { decideIdleCheck, type IdleCheckInput } from './decide';

const base: IdleCheckInput = {
  inputIdleSeconds: 10,
  windowSeconds: 1200,
  backgroundWorkDetected: false,
  screenLocked: false,
  cameraAvailable: true,
  facePresent: true,
  faceMatchScore: 0.5,
  threshold: 0.75,
};

/** The rule written out once more, independently, to compare against every combination. */
function expected(i: IdleCheckInput): string {
  if (i.screenLocked) return 'NO_ACTIVITY(locked)';
  if (!i.cameraAvailable) return 'CAMERA_UNAVAILABLE';
  if (!i.facePresent) return 'NO_FACE';
  if (i.faceMatchScore !== null && i.faceMatchScore > i.threshold) return 'FACE_MISMATCH';
  if (!(i.inputIdleSeconds < i.windowSeconds || i.backgroundWorkDetected)) return 'NO_ACTIVITY';
  return 'OK';
}

const label = (d: ReturnType<typeof decideIdleCheck>) =>
  d.ok ? 'OK' : `${d.reason}${d.screenLocked ? '(locked)' : ''}`;

describe('decideIdleCheck', () => {
  it('passes with recent input, a face and a match', () => {
    expect(decideIdleCheck(base)).toEqual({ ok: true });
  });

  it('every combination of the inputs follows the rule (exhaustive)', () => {
    const bools = [false, true];
    let cases = 0;
    for (const screenLocked of bools)
      for (const cameraAvailable of bools)
        for (const facePresent of bools)
          for (const inputIdleSeconds of [0, 1199, 1200, 5000])
            for (const backgroundWorkDetected of bools)
              for (const faceMatchScore of [null, 0.2, 0.75, 0.7501, 1.4]) {
                const input = {
                  ...base,
                  screenLocked,
                  cameraAvailable,
                  facePresent,
                  inputIdleSeconds,
                  backgroundWorkDetected,
                  faceMatchScore,
                };
                expect(label(decideIdleCheck(input)), JSON.stringify(input)).toBe(expected(input));
                cases++;
              }
    expect(cases).toBe(2 * 2 * 2 * 4 * 2 * 5);
  });

  it('a covered lens is reported as itself even with no activity', () => {
    expect(
      decideIdleCheck({
        ...base,
        cameraAvailable: false,
        facePresent: false,
        inputIdleSeconds: 9999,
      }),
    ).toEqual({ ok: false, reason: 'CAMERA_UNAVAILABLE' });
  });

  it('nobody at the camera beats a stranger and no activity', () => {
    expect(
      decideIdleCheck({
        ...base,
        facePresent: false,
        faceMatchScore: null,
        inputIdleSeconds: 9999,
      }),
    ).toEqual({ ok: false, reason: 'NO_FACE' });
  });

  it('a different person fails even while typing', () => {
    expect(decideIdleCheck({ ...base, faceMatchScore: 1.1 })).toEqual({
      ok: false,
      reason: 'FACE_MISMATCH',
    });
  });

  it('the threshold itself still matches (distance at or below passes)', () => {
    expect(decideIdleCheck({ ...base, faceMatchScore: 0.75 })).toEqual({ ok: true });
  });

  it('input exactly one window ago is no longer recent', () => {
    expect(decideIdleCheck({ ...base, inputIdleSeconds: 1200 })).toEqual({
      ok: false,
      reason: 'NO_ACTIVITY',
    });
    expect(decideIdleCheck({ ...base, inputIdleSeconds: 1199 })).toEqual({ ok: true });
  });

  it('background work (a render) counts as activity', () => {
    expect(
      decideIdleCheck({ ...base, inputIdleSeconds: 5000, backgroundWorkDetected: true }),
    ).toEqual({ ok: true });
  });

  it('without a template only presence is checked', () => {
    expect(decideIdleCheck({ ...base, faceMatchScore: null })).toEqual({ ok: true });
  });

  it('a locked screen is NO_ACTIVITY (screen locked), whatever else is true', () => {
    expect(decideIdleCheck({ ...base, screenLocked: true })).toEqual({
      ok: false,
      reason: 'NO_ACTIVITY',
      screenLocked: true,
    });
  });
});
