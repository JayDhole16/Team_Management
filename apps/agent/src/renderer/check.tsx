import {
  createHumanEngine,
  openCamera,
  stopCamera,
  summarisePresence,
  waitForFrames,
  type DetectedFace,
} from '@lk/face';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { CameraCheckResult } from '../shared/ipc-contract';
import './styles.css';

/** Frames per check: a face in any of them counts, and the closest match wins. */
const FRAMES = 5;
const FRAME_GAP_MS = 500;

type Phase = 'preparing' | 'camera' | 'done';

/**
 * The presence check (PRD A-4, A-8). This small window is the on-screen indicator. It loads
 * the face models with the camera still off, then turns the camera on for about 3 seconds,
 * turns it off and reports only the result. Frames stay in this window and are dropped.
 */
function CheckWindow() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('preparing');

  useEffect(() => {
    const video = videoRef.current;
    let stream: MediaStream | null = null;
    let reported = false;
    let cancelled = false;
    const report = (result: CameraCheckResult) => {
      if (reported || cancelled) return;
      reported = true;
      stopCamera(stream, video);
      stream = null;
      setPhase('done');
      void window.agentCheck.result(result);
    };

    const unavailable: CameraCheckResult = {
      cameraAvailable: false,
      facePresent: false,
      score: null,
    };
    (async () => {
      const job = await window.agentCheck.job();
      const engine = createHumanEngine({ modelBasePath: './models/human/' });
      try {
        await engine.load();
      } catch {
        // The face library could not start (no GPU support): nothing can be checked.
        return report(unavailable);
      }
      if (!video || cancelled) return;
      try {
        setPhase('camera');
        stream = await openCamera(video);
        if (cancelled) return;
        if (!(await waitForFrames(video))) throw new Error('no frames');
      } catch {
        // Covered, unplugged, used by another app or permission removed (A-4: its own reason).
        return report(unavailable);
      }
      const frames: DetectedFace[][] = [];
      for (let i = 0; i < FRAMES && !cancelled; i++) {
        try {
          frames.push(await engine.analyse(video));
        } catch {
          frames.push([]);
        }
        await new Promise((r) => setTimeout(r, FRAME_GAP_MS));
      }
      report({ cameraAvailable: true, ...summarisePresence(frames, job.looks) });
    })()
      // Anything unexpected: report "unavailable" rather than leave the camera on.
      .catch(() => report(unavailable))
      .finally(() => {
        stopCamera(stream, video);
        stream = null;
      });

    return () => {
      cancelled = true;
      stopCamera(stream, video);
    };
  }, []);

  return (
    <div className="flex h-screen items-center gap-3 border-2 border-red-600 p-3">
      <span
        aria-hidden
        className={`h-4 w-4 shrink-0 rounded-full ${phase === 'camera' ? 'animate-pulse bg-red-600' : 'bg-gray-300'}`}
      />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">
          {phase === 'camera' ? 'Camera on: quick presence check' : 'Presence check'}
        </p>
        <p className="text-xs text-gray-600">
          {phase === 'preparing'
            ? 'Getting ready. The camera is still off.'
            : phase === 'camera'
              ? 'Nothing is recorded or saved.'
              : 'Done. The camera is off.'}
        </p>
      </div>
      {/* Not shown (but still decoding): the frames are only read by the face library. */}
      <video
        ref={videoRef}
        className="pointer-events-none absolute h-px w-px opacity-0"
        muted
        playsInline
      />
    </div>
  );
}

const root = document.getElementById('root');
// No StrictMode here: its double effect run in development would open the camera twice.
if (root) createRoot(root).render(<CheckWindow />);
