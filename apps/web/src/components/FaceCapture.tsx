import {
  blobToBase64,
  buildLook,
  CAMERA_PROBLEM_MESSAGES,
  CameraError,
  checkFrame,
  FRAME_PROBLEM_MESSAGES,
  FRAMES_PER_LOOK,
  imageStats,
  makeProfilePhoto,
  openCamera,
  readFacePixels,
  stopCamera,
  waitForFrames,
  type DetectedFace,
} from '@lk/face';
import type { FaceTemplate } from '@lk/shared';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { faceEngine, CHECK_IMAGE_QUALITY } from '../face/engine';
import {
  cameraWanted,
  captureReducer,
  currentPrompt,
  initialCapture,
  lookTitle,
  PHOTO_OTHER_PERSON_MESSAGE,
  photoMatchesScan,
} from '../face/faceCaptureState';
import { Button, ErrorBox, Notice, Spinner } from './ui';

export interface FaceCaptureResult {
  template: FaceTemplate;
  /** The ONE stored image (PRD Q13), base64 JPEG, confirmed by the employee. */
  profilePhoto: string;
}

/** Time between accepted frames, so the person can turn their head for the next pose. */
const FRAME_GAP_MS = 700;
/** Time between attempts while a frame is not good enough. */
const RETRY_GAP_MS = 250;

/**
 * Guided face scan (ONBOARDING_FLOW step 4). Everything happens on this device: frames are
 * read from the camera, turned into numbers and dropped. Only the averaged template and the
 * one photo the employee confirmed are handed to `onDone`; nothing is stored in the browser.
 */
export function FaceCapture({
  onDone,
  busy = false,
}: {
  onDone: (result: FaceCaptureResult) => void;
  busy?: boolean;
}) {
  const [state, dispatch] = useReducer(captureReducer, initialCapture);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoRef = useRef<Blob | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  /** The camera is really on (it opens at the end of loading): drives the "Camera on" label. */
  const [cameraOn, setCameraOn] = useState(false);

  const setPhoto = useCallback((blob: Blob | null) => {
    photoRef.current = blob;
    setPhotoUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return blob ? URL.createObjectURL(blob) : null;
    });
  }, []);

  // Camera on only while needed; off on every exit path (step change, unmount, success).
  const wantCamera = cameraWanted(state.phase);
  useEffect(() => {
    if (!wantCamera && state.phase !== 'loading') {
      stopCamera(streamRef.current, videoRef.current);
      streamRef.current = null;
    }
  }, [wantCamera, state.phase]);
  useEffect(
    () => () => {
      stopCamera(streamRef.current, videoRef.current);
      streamRef.current = null;
      setPhoto(null);
    },
    [setPhoto],
  );

  // Loading: models first (slow the first time), THEN the camera.
  useEffect(() => {
    if (state.phase !== 'loading') return;
    let cancelled = false;
    (async () => {
      try {
        await faceEngine().load();
        const video = videoRef.current;
        if (cancelled || !video) return;
        streamRef.current = await openCamera(video);
        setCameraOn(true);
        if (cancelled) return stopCamera(streamRef.current, video);
        if (!(await waitForFrames(video))) throw new CameraError('other');
        if (!cancelled) dispatch({ type: 'camera_ready' });
      } catch (err) {
        if (cancelled) return;
        const problem = err instanceof CameraError ? err.problem : 'other';
        dispatch({
          type: 'camera_failed',
          problem,
          message:
            err instanceof CameraError
              ? CAMERA_PROBLEM_MESSAGES[problem]
              : 'The face scan could not start on this device. Reload the page and try again.',
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [state.phase]);

  // Capturing: read frames until FRAMES_PER_LOOK good ones (or one good photo frame).
  const capturing = state.phase === 'capturing' || state.phase === 'retake_photo';
  const framesSoFar = state.frames.length;
  const look = state.look;
  const retaking = state.phase === 'retake_photo';
  const wantPhoto = retaking || (look === 0 && framesSoFar === 0);
  const firstLook = state.looks[0];
  useEffect(() => {
    if (!capturing) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      const video = videoRef.current;
      if (cancelled || !video) return;
      let faces: DetectedFace[];
      try {
        faces = await faceEngine().analyse(video);
      } catch {
        faces = [];
      }
      if (cancelled) return;
      const face = faces.length === 1 ? faces[0] : undefined;
      const pixels = face && CHECK_IMAGE_QUALITY ? readFacePixels(video, face.box) : null;
      const stats = pixels
        ? imageStats(pixels.data, pixels.width, pixels.height)
        : { brightness: 128, sharpness: 100 };
      const problem = checkFrame({ faces, frameWidth: video.videoWidth || 640, ...stats });
      if (problem || !face) {
        dispatch({ type: 'hint', message: FRAME_PROBLEM_MESSAGES[problem ?? 'no_face'] });
        timer = setTimeout(() => void tick(), RETRY_GAP_MS);
        return;
      }
      if (retaking && firstLook && !photoMatchesScan(face.descriptor, firstLook)) {
        dispatch({ type: 'hint', message: PHOTO_OTHER_PERSON_MESSAGE });
        timer = setTimeout(() => void tick(), RETRY_GAP_MS);
        return;
      }
      if (wantPhoto) {
        try {
          setPhoto(await makeProfilePhoto(video, face.box));
        } catch {
          setPhoto(null);
        }
        if (cancelled) return;
        if (retaking) {
          if (photoRef.current) dispatch({ type: 'photo_taken' });
          else timer = setTimeout(() => void tick(), RETRY_GAP_MS);
          return;
        }
      }
      dispatch({
        type: 'good_frame',
        descriptor: face.descriptor,
        photo: Boolean(photoRef.current),
      });
    };
    timer = setTimeout(() => void tick(), framesSoFar === 0 ? RETRY_GAP_MS : FRAME_GAP_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // One frame per run: the effect re-runs after each accepted frame.
  }, [capturing, framesSoFar, look, wantPhoto, retaking, firstLook, setPhoto]);

  // A full look: average it, or ask to try again.
  const frames = state.frames;
  useEffect(() => {
    if (state.phase !== 'capturing' || frames.length < FRAMES_PER_LOOK) return;
    const result = buildLook(frames);
    dispatch(
      result.ok
        ? { type: 'look_done', descriptor: result.descriptor }
        : { type: 'look_failed', problem: result.problem },
    );
  }, [state.phase, frames]);

  async function confirmPhoto() {
    const blob = photoRef.current;
    if (!blob) return;
    dispatch({ type: 'confirm_photo' });
    const profilePhoto = await blobToBase64(blob);
    onDone({
      template: { modelVersion: faceEngine().modelVersion, descriptors: state.looks },
      profilePhoto,
    });
  }

  const showVideo = wantCamera || state.phase === 'loading';

  return (
    <div className="space-y-4" data-testid="face-capture" data-phase={state.phase}>
      {state.phase === 'intro' && (
        <>
          <p className="text-sm text-gray-700">
            We take a few pictures of your face <strong>on this device</strong> and turn them into
            numbers that only this app can compare. The pictures are thrown away at once. Only the
            numbers are sent, plus <strong>one profile photo</strong> that you see and approve
            first.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
            <li>Sit in good light, facing the camera.</li>
            <li>Only you should be in the picture.</li>
            <li>Look the way you usually do at work.</li>
          </ul>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-gray-900">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              checked={state.twoLooks}
              onChange={(e) => dispatch({ type: 'set_two_looks', value: e.target.checked })}
            />
            <span>
              I sometimes wear glasses at work and sometimes not (we will scan you twice).
            </span>
          </label>
          <Button
            onClick={() => {
              setCameraOn(false);
              dispatch({ type: 'start' });
            }}
          >
            Start face scan
          </Button>
        </>
      )}

      {showVideo && (
        <div className="space-y-2">
          {cameraOn && (wantCamera || state.phase === 'loading') && (
            <p
              className="flex items-center gap-2 text-sm font-medium text-red-700"
              data-testid="camera-indicator"
            >
              <span
                aria-hidden
                className="inline-block h-3 w-3 animate-pulse rounded-full bg-red-600"
              />
              Camera on
            </p>
          )}
          <div className="relative mx-auto aspect-[4/3] w-full max-w-sm overflow-hidden rounded-xl bg-gray-900">
            <video
              ref={videoRef}
              className={`h-full w-full -scale-x-100 object-cover ${state.phase === 'review_photo' ? 'opacity-30' : ''}`}
              muted
              playsInline
              aria-label="Camera preview"
            />
            {state.phase === 'loading' && (
              <div className="absolute inset-0 flex items-center justify-center bg-gray-900/80 p-4 text-center text-sm text-white">
                <Spinner label="Getting the face scan ready… The first time can take up to a minute." />
              </div>
            )}
          </div>
        </div>
      )}

      {capturing && (
        <div className="space-y-2" aria-live="polite">
          <p className="text-sm font-medium text-gray-900">
            {state.phase === 'capturing' ? lookTitle(state) : 'Profile photo'}
          </p>
          <p className="text-base font-semibold text-blue-800" data-testid="face-prompt">
            {currentPrompt(state)}
          </p>
          {state.phase === 'capturing' && (
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-gray-200"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={FRAMES_PER_LOOK}
              aria-valuenow={state.frames.length}
            >
              <div
                className="h-full bg-blue-700 transition-all"
                style={{ width: `${(state.frames.length / FRAMES_PER_LOOK) * 100}%` }}
              />
            </div>
          )}
          {state.message && <p className="text-sm text-amber-800">{state.message}</p>}
        </div>
      )}

      {state.phase === 'between_looks' && (
        <>
          <Notice>First scan done. {currentPrompt(state)}</Notice>
          <Button onClick={() => dispatch({ type: 'next_look' })}>Continue</Button>
        </>
      )}

      {state.phase === 'look_failed' && (
        <>
          <ErrorBox error={state.message} />
          <Button onClick={() => dispatch({ type: 'retry_look' })}>Try again</Button>
        </>
      )}

      {state.phase === 'review_photo' && photoUrl && (
        <div className="space-y-3">
          <p className="text-sm text-gray-700">
            This is the only picture that will be saved. The owner can see it, to check who
            registered. Use it?
          </p>
          <img
            src={photoUrl}
            alt="Your profile photo"
            className="mx-auto h-48 w-48 rounded-xl border border-gray-200 object-cover"
            data-testid="photo-preview"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              onClick={() => dispatch({ type: 'retake_photo' })}
              disabled={busy}
            >
              Retake photo
            </Button>
            <Button onClick={() => void confirmPhoto()} disabled={busy}>
              Use this photo
            </Button>
          </div>
        </div>
      )}

      {state.phase === 'camera_error' && (
        <>
          <ErrorBox error={state.message} />
          <Button onClick={() => dispatch({ type: 'restart' })}>Try again</Button>
        </>
      )}

      {state.phase === 'done' && (
        <Notice tone="green">
          Face scan complete{state.looks.length === 2 ? ' (with and without glasses)' : ''}. The
          camera is off.
        </Notice>
      )}
    </div>
  );
}
