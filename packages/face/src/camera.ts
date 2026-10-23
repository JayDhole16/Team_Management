/** Why the camera could not be opened, in words the employee can act on. */
export type CameraProblem = 'denied' | 'not_found' | 'in_use' | 'insecure' | 'other';

export const CAMERA_PROBLEM_MESSAGES: Record<CameraProblem, string> = {
  denied:
    'Camera access is blocked. Allow the camera for this site (the camera icon in the address bar, or your browser settings), then try again.',
  not_found: 'No camera was found. Connect a webcam, or use a laptop with a camera.',
  in_use:
    'The camera is busy. Close other apps that use it (video calls, the camera app) and try again.',
  insecure: 'The camera only works on a secure (https) address. Ask the owner for the right link.',
  other: 'The camera could not be started. Reload the page and try again.',
};

export function cameraProblem(err: unknown): CameraProblem {
  const name =
    err instanceof Error || (err && typeof err === 'object' && 'name' in err)
      ? String((err as { name: unknown }).name)
      : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'not_found';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'in_use';
    case 'InsecureContextError':
      return 'insecure';
    default:
      return 'other';
  }
}

export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(CAMERA_PROBLEM_MESSAGES[problem]);
    this.name = 'CameraError';
  }
}

/** Video only, never audio. Throws a CameraError. */
export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('insecure');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
  } catch (err) {
    throw new CameraError(cameraProblem(err));
  }
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  try {
    await video.play();
  } catch {
    // Autoplay rules: a muted video normally plays; the frames are still readable.
  }
  return stream;
}

/** Turns the camera off (the light goes out) and detaches it from the video element. */
export function stopCamera(stream: MediaStream | null, video?: HTMLVideoElement | null): void {
  stream?.getTracks().forEach((t) => t.stop());
  if (video) {
    video.pause();
    video.srcObject = null;
  }
}

/** Waits until the video has a frame (or gives up). */
export async function waitForFrames(video: HTMLVideoElement, timeoutMs = 5000): Promise<boolean> {
  const start = Date.now();
  while (video.readyState < 2 || video.videoWidth === 0) {
    if (Date.now() - start > timeoutMs) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
  return true;
}
