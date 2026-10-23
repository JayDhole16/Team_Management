import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, screen, systemPreferences } from 'electron';
import type { CameraCheck } from '../sync/agent-core';
import {
  CameraCheckResultSchema,
  IPC,
  NoInputSchema,
  type CameraCheckJob,
  type CameraCheckResult,
} from '../shared/ipc-contract';
import { isCheckPage, rendererUrl } from './window';

/**
 * Model loading plus ~3 s of camera. The check holds up the agent's other work (heartbeats every
 * 30 s); 30 + 50 s stays under the 90 s after which the owner sees "Agent not running".
 */
const CHECK_TIMEOUT_MS = 50_000;

const UNAVAILABLE: CameraCheckResult = { cameraAvailable: false, facePresent: false, score: null };

/**
 * The camera check (PRD A-4, A-8). A small always-on-top window, shown without taking focus,
 * is both the on-screen indicator ("Camera on: quick presence check") and the page that runs
 * the face library. It loads the models first, then turns the camera on for a few frames,
 * turns it off and reports only {cameraAvailable, facePresent, score}. Frames never leave it;
 * the window is destroyed afterwards. One check at a time.
 */
export function createCameraCheck(log: (message: string, meta?: Record<string, unknown>) => void) {
  let job: {
    looks: number[][] | null;
    resolve: (r: CameraCheckResult) => void;
    win: BrowserWindow | null;
  } | null = null;

  ipcMain.handle(IPC.checkJob, (event, payload: unknown): CameraCheckJob => {
    if (!isCheckPage(event.senderFrame?.url)) throw new Error('Refused: unknown sender');
    if (!NoInputSchema.safeParse(payload).success) throw new Error('Refused: invalid input');
    if (!job?.win || job.win.isDestroyed()) throw new Error('No check running');
    // The page opens the camera right after this answer: the indicator must be on screen first
    // (CLAUDE.md rule 1), even if `ready-to-show` has not fired yet.
    if (!job.win.isVisible()) job.win.showInactive();
    return { looks: job.looks };
  });
  ipcMain.handle(IPC.checkResult, (event, payload: unknown) => {
    if (!isCheckPage(event.senderFrame?.url)) throw new Error('Refused: unknown sender');
    const result = CameraCheckResultSchema.safeParse(payload);
    if (!result.success) throw new Error('Refused: invalid input');
    job?.resolve(result.data);
  });

  /**
   * macOS asks once per app; afterwards the answer is in System Settings. Only the first-run
   * camera test may show the question: a scheduled check never waits for an answer.
   */
  async function cameraAllowed(mayAsk: boolean): Promise<boolean> {
    if (process.platform !== 'darwin') return true;
    const status = systemPreferences.getMediaAccessStatus('camera');
    if (status === 'granted') return true;
    if (status === 'not-determined' && mayAsk) {
      return systemPreferences.askForMediaAccess('camera');
    }
    return false;
  }

  function openWindow(): BrowserWindow {
    const width = 300;
    const height = 112;
    const area = screen.getPrimaryDisplay().workArea;
    const win = new BrowserWindow({
      width,
      height,
      x: area.x + area.width - width - 16,
      y: area.y + area.height - height - 16,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      title: 'Leaders Key: presence check',
      webPreferences: {
        preload: join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        // Keeps running while hidden behind other windows.
        backgroundThrottling: false,
        devTools: !app.isPackaged,
      },
    });
    // Above everything, also over another app's full-screen window (macOS Spaces).
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.removeMenu();
    win.once('ready-to-show', () => win.showInactive());
    void win.loadURL(rendererUrl('check'));
    return win;
  }

  const check: CameraCheck = {
    async check(looks, { mayAsk }) {
      if (job) return UNAVAILABLE;
      if (!(await cameraAllowed(mayAsk))) {
        log('camera check: no camera permission');
        return UNAVAILABLE;
      }
      return new Promise<CameraCheckResult>((resolve) => {
        let win: BrowserWindow | null = null;
        const finish = (result: CameraCheckResult) => {
          if (!job) return;
          job = null;
          clearTimeout(timer);
          if (win && !win.isDestroyed()) win.destroy();
          win = null;
          resolve(result);
        };
        const timer = setTimeout(() => {
          log('camera check: no answer in time');
          finish(UNAVAILABLE);
        }, CHECK_TIMEOUT_MS);
        job = { looks, resolve: finish, win: null };
        win = openWindow();
        job.win = win;
        win.webContents.on('render-process-gone', () => finish(UNAVAILABLE));
        win.on('closed', () => finish(UNAVAILABLE));
      });
    },
  };
  return check;
}
