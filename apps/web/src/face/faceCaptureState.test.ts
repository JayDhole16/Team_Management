import { fakeDescriptor, FRAMES_PER_LOOK } from '@lk/face';
import { describe, expect, it } from 'vitest';
import {
  cameraWanted,
  captureReducer,
  currentPrompt,
  initialCapture,
  photoMatchesScan,
  type CaptureAction,
  type CaptureState,
} from './faceCaptureState';

const run = (state: CaptureState, ...actions: CaptureAction[]) =>
  actions.reduce(captureReducer, state);

const d = [0.1, 0.2];
const goodFrames = (photoFirst = true): CaptureAction[] =>
  Array.from({ length: FRAMES_PER_LOOK }, (_, i) => ({
    type: 'good_frame',
    descriptor: d,
    photo: photoFirst && i === 0,
  }));

describe('face capture flow', () => {
  it('one look: models load before the camera, five frames, photo review, done', () => {
    let s = run(initialCapture, { type: 'start' });
    expect(s.phase).toBe('loading');
    expect(cameraWanted(s.phase)).toBe(false);
    s = run(s, { type: 'camera_ready' }, ...goodFrames());
    expect(s.frames).toHaveLength(FRAMES_PER_LOOK);
    expect(cameraWanted(s.phase)).toBe(true);
    s = run(s, { type: 'look_done', descriptor: d });
    expect(s.phase).toBe('review_photo');
    expect(s.looks).toEqual([d]);
    s = run(s, { type: 'confirm_photo' });
    expect(s.phase).toBe('done');
    expect(cameraWanted(s.phase)).toBe(false);
  });

  it('two looks for glasses: a pause between the scans', () => {
    let s = run(
      initialCapture,
      { type: 'set_two_looks', value: true },
      { type: 'start' },
      { type: 'camera_ready' },
      ...goodFrames(),
      { type: 'look_done', descriptor: d },
    );
    expect(s.phase).toBe('between_looks');
    expect(currentPrompt(s)).toMatch(/glasses/);
    s = run(s, { type: 'next_look' });
    expect(s).toMatchObject({ phase: 'capturing', look: 1, frames: [] });
    s = run(s, ...goodFrames(false), { type: 'look_done', descriptor: [0.3, 0.4] });
    expect(s.phase).toBe('review_photo');
    expect(s.looks).toHaveLength(2);
  });

  it('ignores frames beyond five and prompts the pose for the next frame', () => {
    let s = run(initialCapture, { type: 'start' }, { type: 'camera_ready' });
    expect(currentPrompt(s)).toMatch(/straight/);
    s = run(s, ...goodFrames(), ...goodFrames());
    expect(s.frames).toHaveLength(FRAMES_PER_LOOK);
  });

  it('a failed look can be retried; the camera stays on', () => {
    let s = run(initialCapture, { type: 'start' }, { type: 'camera_ready' }, ...goodFrames());
    s = run(s, { type: 'look_failed', problem: 'inconsistent' });
    expect(s.phase).toBe('look_failed');
    expect(s.message).toMatch(/did not match/);
    expect(cameraWanted(s.phase)).toBe(true);
    s = run(s, { type: 'retry_look' });
    expect(s).toMatchObject({ phase: 'capturing', frames: [] });
  });

  it('retake photo: a new photo must be taken before it can be confirmed', () => {
    let s = run(
      initialCapture,
      { type: 'start' },
      { type: 'camera_ready' },
      ...goodFrames(),
      { type: 'look_done', descriptor: d },
      { type: 'retake_photo' },
    );
    expect(s).toMatchObject({ phase: 'retake_photo', hasPhoto: false });
    expect(run(s, { type: 'confirm_photo' }).phase).toBe('retake_photo');
    s = run(s, { type: 'photo_taken' }, { type: 'confirm_photo' });
    expect(s.phase).toBe('done');
  });

  it('without a photo from the scan, it asks for one before review', () => {
    const s = run(
      initialCapture,
      { type: 'start' },
      { type: 'camera_ready' },
      ...goodFrames(false),
      { type: 'look_done', descriptor: d },
    );
    expect(s.phase).toBe('retake_photo');
  });

  it('camera problems show their message; restart keeps the glasses choice', () => {
    let s = run(
      initialCapture,
      { type: 'set_two_looks', value: true },
      { type: 'start' },
      { type: 'camera_failed', problem: 'denied', message: 'blocked' },
    );
    expect(s).toMatchObject({ phase: 'camera_error', cameraProblem: 'denied', message: 'blocked' });
    expect(cameraWanted(s.phase)).toBe(false);
    s = run(s, { type: 'restart' });
    expect(s).toMatchObject({ phase: 'intro', twoLooks: true });
  });

  it('the glasses choice cannot change mid-scan', () => {
    const s = run(initialCapture, { type: 'start' }, { type: 'set_two_looks', value: true });
    expect(s.twoLooks).toBe(false);
  });
});

describe('retaken profile photo', () => {
  it('must show the person who was scanned (security review M1)', () => {
    const scanned = fakeDescriptor(7);
    expect(photoMatchesScan(fakeDescriptor(7, 3), scanned)).toBe(true);
    expect(photoMatchesScan(fakeDescriptor(8), scanned)).toBe(false);
  });
});

describe('photo after a failed first look', () => {
  it('a failed first look forgets its photo, so a new one is taken', () => {
    const s = run(
      initialCapture,
      { type: 'start' },
      { type: 'camera_ready' },
      { type: 'good_frame', descriptor: [0.1], photo: true },
      { type: 'look_failed', problem: 'inconsistent' },
    );
    expect(s.hasPhoto).toBe(false);
  });
});
