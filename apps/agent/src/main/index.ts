import { hostname, release } from 'node:os';
import { join } from 'node:path';
import { CONSENT_VERSION } from '@lk/shared';
import { app, dialog, powerMonitor, safeStorage, shell, type BrowserWindow } from 'electron';
import { createFakeOs, createMacOs, createWindowsOs } from '../os/adapters';
import type { OsAdapter } from '../os/types';
import { IPC } from '../shared/ipc-contract';
import { AgentCore, type DeviceFacts } from '../sync/agent-core';
import { createAgentApi } from '../sync/api-client';
import { HeartbeatQueue } from '../sync/queue';
import { createPrefsStore, createTokenStore } from '../sync/stores';
import { loadBuildConfig } from './build-config';
import { registerIpc } from './ipc';
import { nodeFileIo, runCommand } from './node-io';
import { createAgentTray } from './tray';
import type { TrayAction } from './tray-model';
import { createAgentWindow, hardenApp, showWindow } from './window';

// Development and the agent e2e test keep their data apart from a real install.
if (!app.isPackaged && process.env.LK_AGENT_USER_DATA) {
  app.setPath('userData', process.env.LK_AGENT_USER_DATA);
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
    systemRoot: process.env.SystemRoot,
  };
  if (process.platform === 'darwin') return createMacOs(deps);
  if (process.platform === 'win32') return createWindowsOs(deps);
  log('unsupported OS, using a stand-in', { platform: process.platform });
  return createFakeOs();
}

function deviceFacts(version: string): DeviceFacts {
  return {
    os: process.platform === 'darwin' ? 'macos' : 'windows',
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

async function main(): Promise<void> {
  await app.whenReady();
  const build = loadBuildConfig(app.isPackaged, process.env);
  const userData = app.getPath('userData');
  const tokens = createTokenStore(join(userData, 'device-token.bin'), safeStorage, nodeFileIo);
  if (!tokens.persistent) log('OS encryption unavailable: sign-in will not be remembered');
  const now = () => new Date();
  const os = osAdapter();
  const core = new AgentCore({
    api: createAgentApi({
      baseUrl: build.serverUrl,
      agentVersion: build.version,
      token: () => tokens.get(),
    }),
    tokens,
    prefs: createPrefsStore(join(userData, 'agent.json'), nodeFileIo),
    queue: new HeartbeatQueue(
      {
        load: () => {
          const data = nodeFileIo.read(join(userData, 'queue.json'));
          try {
            return data ? (JSON.parse(data.toString('utf8')) as unknown) : [];
          } catch {
            return [];
          }
        },
        save: (beats) => nodeFileIo.write(join(userData, 'queue.json'), JSON.stringify(beats)),
      },
      now,
      (err) =>
        log('could not save the heartbeat queue; keeping it in memory', {
          code: (err as NodeJS.ErrnoException | undefined)?.code,
        }),
    ),
    os,
    device: deviceFacts(build.version),
    serverUrl: build.serverUrl,
    now,
    scheduler: {
      every(ms, fn) {
        const id = setInterval(fn, ms);
        return () => clearInterval(id);
      },
    },
    log,
  });

  let quitting = false;
  const dashboardUrl = build.webUrl;
  const openDashboard = () => void shell.openExternal(dashboardUrl);
  hardenApp((url) => url.startsWith(`${dashboardUrl}/`) || url === dashboardUrl);
  if (process.platform === 'darwin') app.dock?.hide();

  const win: BrowserWindow = createAgentWindow(() => quitting);
  registerIpc(core, { openDashboard });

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
    if (state.screen === 'home' && state.session) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: ['Quit', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Quit Leaders Key Agent?',
        message: 'Quitting stops time tracking.',
        detail:
          'Your work session ends about 3 minutes after you quit. Use "Stop session (break)" for a break instead.',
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
        case 'quit':
          void confirmQuit();
          return;
      }
    },
  });

  // State -> window and tray. The window pops up when the employee has to do something.
  let lastScreen = core.getState().screen;
  let lastPrompt = false;
  core.onChange((state) => {
    if (!win.isDestroyed()) win.webContents.send(IPC.state, state);
    tray.refresh();
    const needsEmployee =
      (state.screen !== 'home' && state.screen !== lastScreen) ||
      (state.startPrompt && !lastPrompt);
    if (needsEmployee) showWindow(win);
    lastScreen = state.screen;
    lastPrompt = state.startPrompt;
  });

  powerMonitor.on('suspend', () => core.suspend());
  powerMonitor.on('resume', () => void core.resume());
  app.on('second-instance', () => showWindow(win));
  app.on('before-quit', () => {
    quitting = true;
    core.stop();
    tray.destroy();
  });
  // Tray app: closing the window never quits.
  app.on('window-all-closed', () => undefined);

  enableAutostart();
  await core.start(CONSENT_VERSION);
  const state = core.getState();
  if (!openedAtLogin() || state.screen !== 'home' || state.startPrompt) {
    win.once('ready-to-show', () => showWindow(win));
    if (!win.webContents.isLoading()) showWindow(win);
  }
}
