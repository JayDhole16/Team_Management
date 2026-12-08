import { lstatSync, readFileSync } from 'node:fs';
import { cpus, hostname, release, userInfo } from 'node:os';
import { join } from 'node:path';
import { CONSENT_VERSION } from '@lk/shared';
import { app, dialog, powerMonitor, safeStorage, shell, type BrowserWindow } from 'electron';
import { RestrictionController } from '../enforcement/controller';
import { outerBundle } from '../enforcement/mac-parse';
import { readMachineSetup, type MachineFs } from '../enforcement/machine';
import { createMacEnforcementOs } from '../enforcement/os';
import { RestrictionOutbox } from '../enforcement/outbox';
import { createFilterProxy } from '../enforcement/proxy';
import { createFakeOs, createMacOs, createWindowsOs } from '../os/adapters';
import type { OsAdapter } from '../os/types';
import { IPC } from '../shared/ipc-contract';
import { QUIT_WITH_FILTER } from '../shared/restriction-text';
import { AgentCore, type DeviceFacts, type Scheduler } from '../sync/agent-core';
import { createAgentApi } from '../sync/api-client';
import { IdleEventQueue } from '../sync/event-queue';
import { HeartbeatQueue } from '../sync/queue';
import { createPrefsStore, createTokenStore } from '../sync/stores';
import { createBlockNotices } from './block-notice';
import { loadBuildConfig } from './build-config';
import { createCameraCheck } from './camera-check';
import { registerIpc } from './ipc';
import { nodeFileIo, runCommand } from './node-io';
import { createAgentTray } from './tray';
import type { TrayAction } from './tray-model';
import { createAgentWindow, hardenApp, showWindow } from './window';

// Development and the agent e2e test keep their data apart from a real install.
if (!app.isPackaged && process.env.LK_AGENT_USER_DATA) {
  app.setPath('userData', process.env.LK_AGENT_USER_DATA);
}
// The agent e2e test: Chromium's built-in test camera instead of a real one (never packaged).
if (!app.isPackaged && process.env.LK_AGENT_FAKE_CAMERA === '1') {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
}

const log = (message: string, meta?: Record<string, unknown>) =>
  console.log(`[agent] ${message}`, meta ?? '');

// One agent per OS user: a second launch just shows the running one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void main();
}

function osAdapter(): OsAdapter {
  const deps = {
    idle: powerMonitor,
    run: runCommand,
    fallbackBeep: () => shell.beep(),
    cpus,
    systemRoot: process.env.SystemRoot,
  };
  if (process.platform === 'darwin') return createMacOs(deps);
  if (process.platform === 'win32') return createWindowsOs(deps);
  log('unsupported OS, using a stand-in', { platform: process.platform });
  return createFakeOs();
}

/**
 * Development only (never in a packaged agent): run restricted mode's website filter on this
 * computer as if it were a Mac, with a test marker from LK_AGENT_MACHINE_FILE. Only the filter
 * on 127.0.0.1 runs (try it with `curl -x`); no system setting is changed and no app is closed.
 */
const pretendMac = !app.isPackaged && process.env.LK_AGENT_DEV_PRETEND_MAC === '1';
const isMac = process.platform === 'darwin' || pretendMac;

function deviceFacts(version: string): DeviceFacts {
  return {
    os: isMac ? 'macos' : 'windows',
    osVersion: process.platform === 'darwin' ? process.getSystemVersion() : release().slice(0, 100),
    hostname: hostname().slice(0, 255) || 'unknown',
    agentVersion: version,
  };
}

/** ARCHITECTURE section 13, point 3: open at OS login, hidden in the tray. A development run
 *  would register the bare Electron binary, so only a packaged build does this. */
function enableAutostart(): void {
  if (!app.isPackaged) {
    log('development run: open-at-login is not registered');
    return;
  }
  app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
}

function openedAtLogin(): boolean {
  if (process.argv.includes('--hidden')) return true;
  return process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin === true;
}

type JsonFile = (name: string) => { load(): unknown; save(value: unknown): void };

/** The parts of the file system the setup-marker check reads (lstat: links are not followed). */
const machineFs: MachineFs = {
  lstat(path) {
    try {
      const s = lstatSync(path);
      return {
        uid: s.uid,
        mode: s.mode,
        isFile: s.isFile(),
        isDirectory: s.isDirectory(),
        isSymbolicLink: s.isSymbolicLink(),
      };
    } catch {
      return null;
    }
  },
  read(path) {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return null;
    }
  },
};

/**
 * Restricted mode (PRD A-6, A-7; company MacBooks only). Off macOS, or on a Mac without the
 * admin setup, it does nothing but report "not used on this computer".
 */
function createRestriction(
  build: ReturnType<typeof loadBuildConfig>,
  jsonFile: JsonFile,
  saveFailed: (what: string) => (err: unknown) => void,
  now: () => Date,
  scheduler: Scheduler,
): RestrictionController {
  // A test marker anywhere, without the root-ownership check: development only.
  const devMachineFile = app.isPackaged ? null : (process.env.LK_AGENT_MACHINE_FILE ?? null);
  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname;
    } catch {
      return null;
    }
  };
  let agentUser = '';
  try {
    agentUser = userInfo().username;
  } catch {
    // Unknown account: never matches the marker, so nothing is restricted.
  }
  // Apps and proxy settings are read only on a real Mac set up by an admin: never with
  // LK_AGENT_DEV_PRETEND_MAC, and never with a dev test marker, so a developer's own account
  // never has apps closed (CLAUDE.md rule 6). Then only the filter on 127.0.0.1 runs.
  const realMac = process.platform === 'darwin' && devMachineFile === null;
  return new RestrictionController({
    platform: isMac ? 'macos' : process.platform === 'win32' ? 'windows' : 'other',
    agentUser,
    readMachine: () => readMachineSetup(machineFs, devMachineFile),
    os: realMac ? createMacEnforcementOs(runCommand) : null,
    agentBundle: realMac ? outerBundle(process.execPath) : null,
    alwaysHosts: [hostOf(build.serverUrl), hostOf(build.webUrl)].filter(
      (h): h is string => h !== null,
    ),
    outbox: new RestrictionOutbox(
      jsonFile('restriction-outbox.json'),
      now,
      saveFailed('restricted mode log'),
    ),
    cache: jsonFile('restriction.json'),
    notices: createBlockNotices(),
    createProxy: (port, judge) => createFilterProxy({ port, judge, log }),
    now,
    scheduler,
    log,
  });
}

async function main(): Promise<void> {
  await app.whenReady();
  const build = loadBuildConfig(app.isPackaged, process.env);
  const userData = app.getPath('userData');
  const tokens = createTokenStore(join(userData, 'device-token.bin'), safeStorage, nodeFileIo);
  if (!tokens.persistent) log('OS encryption unavailable: sign-in will not be remembered');
  const now = () => new Date();
  const os = osAdapter();
  /** A small JSON file in the agent's data folder; a damaged one counts as empty. */
  const jsonFile = (name: string) => ({
    load: (): unknown => {
      const data = nodeFileIo.read(join(userData, name));
      try {
        return data ? (JSON.parse(data.toString('utf8')) as unknown) : [];
      } catch {
        return [];
      }
    },
    save: (value: unknown) => nodeFileIo.write(join(userData, name), JSON.stringify(value)),
  });
  const saveFailed = (what: string) => (err: unknown) =>
    log(`could not save the ${what}; keeping it in memory`, {
      code: (err as NodeJS.ErrnoException | undefined)?.code,
    });
  const scheduler = {
    every(ms: number, fn: () => void) {
      const id = setInterval(fn, ms);
      return () => clearInterval(id);
    },
  };
  const restriction = createRestriction(build, jsonFile, saveFailed, now, scheduler);
  const core = new AgentCore({
    api: createAgentApi({
      baseUrl: build.serverUrl,
      agentVersion: build.version,
      token: () => tokens.get(),
    }),
    tokens,
    prefs: createPrefsStore(join(userData, 'agent.json'), nodeFileIo),
    queue: new HeartbeatQueue(jsonFile('queue.json'), now, saveFailed('heartbeat queue')),
    events: new IdleEventQueue(jsonFile('idle-events.json'), now, saveFailed('idle events')),
    // The face template: numbers only, encrypted by the OS (Keychain / DPAPI) like the token.
    faceStore: createTokenStore(join(userData, 'face-template.bin'), safeStorage, nodeFileIo),
    camera: createCameraCheck(log),
    os,
    device: deviceFacts(build.version),
    serverUrl: build.serverUrl,
    now,
    scheduler,
    log,
    restriction,
  });

  let quitting = false;
  const dashboardUrl = build.webUrl;
  const openDashboard = () => void shell.openExternal(dashboardUrl);
  // The web Profile page takes the face re-scan code.
  const openProfile = () => void shell.openExternal(`${dashboardUrl}/me/profile`);
  hardenApp((url) => url.startsWith(`${dashboardUrl}/`) || url === dashboardUrl);
  if (process.platform === 'darwin') app.dock?.hide();

  const win: BrowserWindow = createAgentWindow(() => quitting);
  registerIpc(core, { openDashboard, openProfile });

  /** A yes/no question from the tray (End day, Start work again). */
  async function confirm(title: string, detail: string, yes: string): Promise<boolean> {
    const { response } = await dialog.showMessageBox({
      type: 'question',
      buttons: [yes, 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title,
      message: title,
      detail,
    });
    return response === 0;
  }

  async function confirmQuit(): Promise<void> {
    const state = core.getState();
    const working = state.screen === 'home' && state.session !== null;
    // On a company MacBook the Mac's proxy points at the agent: no agent, no websites.
    const filter = state.restricted.filterOn;
    if (working || filter) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: ['Quit', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Quit Leaders Key Agent?',
        message: working ? 'Quitting stops time tracking.' : 'Quit Leaders Key Agent?',
        detail: [
          working
            ? 'Your work session ends about 3 minutes after you quit. Use "Stop session (break)" for a break instead.'
            : null,
          filter ? QUIT_WITH_FILTER : null,
        ]
          .filter(Boolean)
          .join(' '),
      });
      if (response !== 0) return;
    }
    quitting = true;
    app.quit();
  }

  const tray = createAgentTray({
    getState: () => core.getState(),
    devMenu: !app.isPackaged,
    onAction: (action: TrayAction) => {
      switch (action) {
        case 'start':
          void core.startSession();
          return;
        case 'stop':
          void core.stopSession();
          return;
        case 'endDay':
          void confirm(
            'End your day?',
            'Work stops now. You can start again later today if you need to.',
            'End day',
          ).then((ok) => {
            if (ok) void core.endDay();
          });
          return;
        case 'restart':
          void confirm(
            'Start work again?',
            'You already ended your day. Your hours start counting again from now.',
            'Start work again',
          ).then((ok) => {
            if (ok) void core.startSession();
          });
          return;
        case 'show':
          showWindow(win);
          return;
        case 'dashboard':
          openDashboard();
          return;
        case 'signOut':
          void core.signOut();
          return;
        case 'testBeep':
          void os.beep();
          return;
        case 'checkNow':
          void core.runIdleCheckNow();
          return;
        case 'imHere':
          void core.dismissIdlePrompt();
          return;
        case 'quit':
          void confirmQuit();
          return;
      }
    },
  });

  // State -> window and tray. The window pops up when the employee has to do something.
  let lastScreen = core.getState().screen;
  let lastPrompt = false;
  let lastIdlePrompt = false;
  core.onChange((state) => {
    if (!win.isDestroyed()) win.webContents.send(IPC.state, state);
    tray.refresh();
    const idlePrompt = state.idlePrompt !== null;
    const needsEmployee =
      (state.screen !== 'home' && state.screen !== lastScreen) ||
      (state.startPrompt && !lastPrompt) ||
      (idlePrompt && !lastIdlePrompt);
    if (needsEmployee) showWindow(win);
    // "Are you there?" stays on top of other windows until it is answered (PRD A-5).
    if (idlePrompt !== lastIdlePrompt && !win.isDestroyed()) win.setAlwaysOnTop(idlePrompt);
    lastScreen = state.screen;
    lastPrompt = state.startPrompt;
    lastIdlePrompt = idlePrompt;
  });

  powerMonitor.on('suspend', () => core.suspend());
  powerMonitor.on('resume', () => {
    restriction.systemResumed();
    void core.resume();
  });
  app.on('second-instance', () => showWindow(win));
  app.on('before-quit', () => {
    quitting = true;
    core.stop();
    void restriction.stop();
    tray.destroy();
  });
  // Tray app: closing the window never quits.
  app.on('window-all-closed', () => undefined);

  // The agent e2e test runs a presence check without waiting for the interval.
  if (!app.isPackaged && process.env.LK_AGENT_E2E === '1') {
    (globalThis as { __lkAgent?: unknown }).__lkAgent = {
      runIdleCheckNow: () => core.runIdleCheckNow(),
    };
  }

  enableAutostart();
  // Restricted mode starts from the saved rules, before sign-in and before the first sync.
  await restriction.start();
  await core.start(CONSENT_VERSION);
  const state = core.getState();
  if (!openedAtLogin() || state.screen !== 'home' || state.startPrompt) {
    win.once('ready-to-show', () => showWindow(win));
    if (!win.webContents.isLoading()) showWindow(win);
  }
}
