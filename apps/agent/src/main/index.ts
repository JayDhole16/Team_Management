import { lstatSync, readFileSync } from 'node:fs';
import { cpus, hostname, release, userInfo } from 'node:os';
import { join, win32 } from 'node:path';
import { AWAY_BREAK_MIN, CONSENT_VERSION } from '@lk/shared';
import { app, dialog, powerMonitor, safeStorage, shell, type BrowserWindow } from 'electron';
import winUnblockScript from '../../../../scripts/win-unblock.ps1?raw';
import { macJudge, winAppVerdict, winJudge, type AppJudge } from '../enforcement/app-guard';
import { MacAppSource, type AppSource } from '../enforcement/app-source';
import { RestrictionController, type BlockNotices } from '../enforcement/controller';
import { MacSystemProxy } from '../enforcement/mac-own-proxy';
import { outerBundle } from '../enforcement/mac-parse';
import { notSetUp, readMachineSetup, type MachineFs } from '../enforcement/machine';
import { createMacEnforcementOs } from '../enforcement/os';
import { RestrictionOutbox } from '../enforcement/outbox';
import { OwnProxy } from '../enforcement/own-proxy';
import { createFilterProxy } from '../enforcement/proxy';
import { WinHelper, type GuardSpec } from '../enforcement/win-helper';
import { runOnceCommand, WinAppSource, WinSystemProxy } from '../enforcement/win-os';
import { createFakeOs, createMacOs, createWindowsOs } from '../os/adapters';
import type { OsAdapter } from '../os/types';
import { IPC } from '../shared/ipc-contract';
import {
  ownRestrictionActive,
  QUIT_OWN,
  QUIT_WITH_FILTER,
  quitStopsWebsites,
} from '../shared/restriction-text';
import { AgentCore, type DeviceFacts, type Scheduler } from '../sync/agent-core';
import { createAgentApi } from '../sync/api-client';
import { IdleEventQueue } from '../sync/event-queue';
import { HeartbeatQueue } from '../sync/queue';
import { createPrefsStore, createTokenStore } from '../sync/stores';
import { BREAKS_OVER_TEXT } from '../shared/break-text';
import { ASK_AWAY_BREAK_LABEL, leaveQuestion, type LeaveAction } from '../shared/quit-text';
import { createBlockNotices } from './block-notice';
import { loadBuildConfig } from './build-config';
import { createCameraCheck } from './camera-check';
import { registerIpc } from './ipc';
import { nodeFileIo, runCommand } from './node-io';
import { spawnMacWatchdog, spawnWinHelper } from './own-system';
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
 * Restricted mode (PRD A-6, A-7): company MacBooks set up by an admin, and from Phase 10b
 * employees' own Windows and Mac laptops during work sessions.
 */
function createRestriction(
  build: ReturnType<typeof loadBuildConfig>,
  userData: string,
  jsonFile: JsonFile,
  saveFailed: (what: string) => (err: unknown) => void,
  now: () => Date,
  scheduler: Scheduler,
  notices: BlockNotices,
): { controller: RestrictionController; helper: WinHelper | null } {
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
  // Apps and proxy settings are read only on a real Mac: never with LK_AGENT_DEV_PRETEND_MAC,
  // and never with a dev test marker, so a developer's own account never has apps closed
  // (CLAUDE.md rule 6). Then only the filter on 127.0.0.1 runs.
  const realMac = process.platform === 'darwin' && devMachineFile === null;
  const realWindows = process.platform === 'win32' && !pretendMac;
  // Own laptops (Phase 10b): a development build never changes the system proxy or closes apps
  // unless LK_AGENT_DEV_OWN_SYSTEM=1 is set, and that is for a test account only (rule 6).
  const ownSystemLocked = !app.isPackaged && process.env.LK_AGENT_DEV_OWN_SYSTEM !== '1';
  const ownStatePath = join(userData, 'own-proxy.json');
  const ownState = {
    load: (): unknown => {
      const data = nodeFileIo.read(ownStatePath);
      if (data === null) return null;
      try {
        return JSON.parse(data.toString('utf8')) as unknown;
      } catch {
        // Cut short (power loss): passed on as damaged, so the proxy is turned off if it still
        // points at the filter.
        return { damaged: true };
      }
    },
    save: (value: unknown) => nodeFileIo.write(ownStatePath, JSON.stringify(value)),
    remove: () => nodeFileIo.remove(ownStatePath),
  };
  let apps: AppSource | null = null;
  let judge: AppJudge = macJudge(null);
  let ownProxy: OwnProxy | null = null;
  let helper: WinHelper | null = null;
  const macOs = realMac ? createMacEnforcementOs(runCommand) : null;
  if (macOs) {
    const agentBundle = outerBundle(process.execPath);
    apps = new MacAppSource(macOs, agentBundle);
    judge = macJudge(agentBundle);
    if (!ownSystemLocked) {
      const system = new MacSystemProxy({ run: runCommand, spawnWatchdog: spawnMacWatchdog });
      ownProxy = new OwnProxy({ system, store: ownState, now, log });
    }
  } else if (realWindows) {
    const systemRoot = process.env.SystemRoot ?? win32.join('C:', 'Windows');
    const system32 = win32.join(systemRoot, 'System32');
    const agentExe = process.execPath;
    const winHelper = new WinHelper({ spawn: () => spawnWinHelper(system32) });
    helper = winHelper;
    judge = winJudge(agentExe, systemRoot);
    apps = new WinAppSource({
      helper: winHelper,
      run: runCommand,
      system32,
      essential: (path) =>
        winAppVerdict(
          { bundlePath: path, pids: [], bundleId: null, backgroundOnly: false },
          [],
          agentExe,
          systemRoot,
        ).kind === 'essential',
    });
    if (!ownSystemLocked) {
      // RunOnce runs this copy at the next sign-in if the computer restarts during a session.
      // The guard runs it too, right after the agent ends during a session.
      const scriptPath = join(userData, 'win-unblock.ps1');
      let runOnce: string | null = null;
      let guard: GuardSpec | null = null;
      try {
        nodeFileIo.write(scriptPath, Buffer.from(winUnblockScript, 'utf8'));
        runOnce = runOnceCommand(system32, scriptPath);
        guard = {
          agentPid: process.pid,
          script: scriptPath,
          stateFile: join(userData, 'own-proxy.json'),
        };
      } catch (err) {
        log('could not save the unblock script', {
          code: (err as NodeJS.ErrnoException | undefined)?.code,
        });
      }
      const system = new WinSystemProxy({
        helper: winHelper,
        runOnceCommand: runOnce,
        guard,
        log,
      });
      ownProxy = new OwnProxy({ system, store: ownState, now, log });
    }
  }
  const controller = new RestrictionController({
    platform: isMac ? 'macos' : process.platform === 'win32' ? 'windows' : 'other',
    agentUser,
    // Only a Mac can have the admin setup: on Windows every file looks root-owned to Node, so a
    // marker made by the employee would pass (and could move the filter's port).
    readMachine: () =>
      process.platform === 'darwin' || devMachineFile !== null
        ? readMachineSetup(machineFs, devMachineFile)
        : notSetUp(),
    os: macOs,
    apps,
    judge,
    ownProxy,
    ownSystemLocked,
    alwaysHosts: [hostOf(build.serverUrl), hostOf(build.webUrl)].filter(
      (h): h is string => h !== null,
    ),
    outbox: new RestrictionOutbox(
      jsonFile('restriction-outbox.json'),
      now,
      saveFailed('restricted mode log'),
    ),
    cache: jsonFile('restriction.json'),
    notices,
    createProxy: (port, judge) => createFilterProxy({ port, judge, log }),
    now,
    scheduler,
    log,
  });
  return { controller, helper };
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
  // One notice window for restricted mode and (Phase 16) working-day notices.
  const notices = createBlockNotices();
  const { controller: restriction, helper } = createRestriction(
    build,
    userData,
    jsonFile,
    saveFailed,
    now,
    scheduler,
    notices,
  );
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
    // Phase 16: break time up, 8 hours done, the owner's answer: a notice and a beep.
    notify: (popup) => {
      notices.workday(popup);
      void os.beep();
    },
  });

  let quitting = false;
  const dashboardUrl = build.webUrl;
  const openDashboard = () => void shell.openExternal(dashboardUrl);
  // The web Profile page takes the face re-scan code.
  const openProfile = () => void shell.openExternal(`${dashboardUrl}/me/profile`);
  hardenApp((url) => url.startsWith(`${dashboardUrl}/`) || url === dashboardUrl);
  if (process.platform === 'darwin') app.dock?.hide();

  const win: BrowserWindow = createAgentWindow(() => quitting);
  registerIpc(core, { openDashboard, openProfile, signOut: () => confirmLeave('signOut') });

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

  /**
   * Phase 16: Break when the day's breaks are used. The minutes for an extra break are typed in
   * the agent window, so "Ask for an extra break" opens it.
   */
  async function breaksOver(): Promise<void> {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Ask for an extra break', 'End day', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      title: 'Your breaks for today are over',
      message: 'Your breaks for today are over',
      detail: BREAKS_OVER_TEXT,
    });
    if (response === 0) showWindow(win);
    if (response === 1) {
      const ok = await confirm(
        'End your day?',
        'Work stops now. You can start again later today if you need to.',
        'End day',
      );
      if (ok) void core.endDay();
    }
  }

  /**
   * Quit and Sign out (decided with the user 2026-12-11): while working on a day with break
   * rules the time away is a break (the words and timers are in shared/quit-text.ts). One
   * question at a time.
   */
  let leaveOpen = false;
  async function confirmLeave(action: LeaveAction): Promise<void> {
    if (leaveOpen) {
      showWindow(win);
      return;
    }
    leaveOpen = true;
    try {
      await askLeave(action);
    } finally {
      leaveOpen = false;
    }
  }

  const stillWorking = () => {
    const state = core.getState();
    return state.screen === 'home' && state.session !== null;
  };

  /** Starts the break (offline: the server's auto-close turns the silence into one later). */
  async function startAwayBreak(action: LeaveAction): Promise<void> {
    if (stillWorking()) await core.stopSession('AWAY', action === 'quit' ? 'QUIT' : 'SIGN_OUT');
  }

  async function leave(action: LeaveAction): Promise<void> {
    if (action === 'signOut') {
      await core.signOut();
      return;
    }
    quitting = true;
    app.quit();
  }

  async function askLeave(action: LeaveAction): Promise<void> {
    const state = core.getState();
    const working = stillWorking();
    // On a company MacBook the Mac's proxy points at the agent: no agent, no websites.
    const filter = action === 'quit' && quitStopsWebsites(state.restricted);
    // On an own laptop during a session the owner is told (the proxy settings come back).
    const own = action === 'quit' && working && ownRestrictionActive(state.restricted);
    const detail = (text: string | null) =>
      [text, filter ? QUIT_WITH_FILTER : null, own ? QUIT_OWN : null].filter(Boolean).join(' ');
    const q = leaveQuestion({ action, working, workday: state.workday });
    // The question is attached to the window: show it first, or (a sheet on macOS) nobody
    // might see it while its timer runs (code review 2026-12-11).
    if (q.kind !== 'none' || filter) showWindow(win);

    if (q.kind === 'none' || q.kind === 'plain') {
      if (q.kind === 'none' && !filter) return leave(action);
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: [action === 'quit' ? 'Quit' : 'Sign out', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: q.kind === 'plain' ? q.title : 'Quit Leaders Key Agent?',
        message: q.kind === 'plain' ? q.message : 'Quit Leaders Key Agent?',
        detail: detail(q.kind === 'plain' ? q.detail : null),
      });
      if (response === 0) await leave(action);
      return;
    }

    if (q.kind === 'away') {
      // No answer: the break starts on its own, and the question stays open.
      const timer = setTimeout(() => void startAwayBreak(action), q.autoBreakMs);
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: ['Continue', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: q.title,
        message: q.message,
        detail: detail(q.detail),
      });
      clearTimeout(timer);
      if (response !== 0) return;
      await startAwayBreak(action);
      await leave(action);
      return;
    }

    // The breaks are over. No answer: the AWAY stop tells the owner and starts the break (both
    // on the server); the question closes and the window shows the break.
    const unanswered = new AbortController();
    const timer = setTimeout(() => {
      unanswered.abort();
      void startAwayBreak(action).then(() => showWindow(win));
    }, q.autoBreakMs);
    const buttons = [...(q.canAsk ? [ASK_AWAY_BREAK_LABEL] : []), q.endDayLabel, 'Cancel'];
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons,
      defaultId: buttons.length - 1,
      cancelId: buttons.length - 1,
      title: q.title,
      message: q.message,
      detail: detail(q.detail),
      // Electron closes it as if cancelled; needs the parent window on macOS.
      signal: unanswered.signal,
    });
    clearTimeout(timer);
    if (unanswered.signal.aborted) return;
    const picked = buttons[response];
    if (picked === ASK_AWAY_BREAK_LABEL) {
      // The usual waiting flow: they keep working until the owner answers.
      await core.requestExtraBreak(AWAY_BREAK_MIN);
      showWindow(win);
    } else if (picked === q.endDayLabel) {
      await core.endDay();
      if (!stillWorking()) await leave(action);
    }
  }

  const tray = createAgentTray({
    getState: () => core.getState(),
    devMenu: !app.isPackaged,
    onWorkingOn: (taskId) => void core.setWorkingOn(taskId),
    onAction: (action: TrayAction) => {
      switch (action) {
        case 'start':
          void core.startSession();
          return;
        case 'stop':
          void core.stopSession();
          return;
        case 'breakLunch':
          void core.stopSession('LUNCH');
          return;
        case 'breakTea':
          void core.stopSession('TEA');
          return;
        case 'breakExtra':
          void core.stopSession('EXTRA');
          return;
        case 'breaksOver':
          void breaksOver();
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
          void confirmLeave('signOut');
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
          void confirmLeave('quit');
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
  // Quitting waits (a few seconds at most) for restricted mode to finish: on an own laptop the
  // owner's AGENT_CLOSED report goes first, then the proxy settings are put back.
  let shutdown: 'no' | 'running' | 'done' = 'no';
  app.on('before-quit', (event) => {
    quitting = true;
    if (shutdown === 'done') return;
    if (shutdown === 'no' && !restriction.quitting() && !restriction.ownSettingsInUse()) {
      // Nothing to wait for: quit at once, so a macOS logout or restart is never held up.
      shutdown = 'done';
      core.stop();
      void restriction.stop();
      helper?.close();
      tray.destroy();
      return;
    }
    event.preventDefault();
    if (shutdown === 'running') return;
    shutdown = 'running';
    void (async () => {
      try {
        await core.sendRestrictionReportNow(3_000);
        core.stop();
        await Promise.race([
          restriction.stop(),
          new Promise((resolve) => setTimeout(resolve, 8_000)),
        ]);
      } catch (err) {
        log('shutdown step failed', { name: (err as Error | undefined)?.name });
      }
      // Its stdin closes: if the settings were not put back above, it does it now.
      helper?.close();
      tray.destroy();
      shutdown = 'done';
      app.quit();
    })();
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
