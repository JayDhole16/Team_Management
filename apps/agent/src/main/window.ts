import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, session, shell } from 'electron';

/** Where the agent's own page comes from: the Vite dev server (dev) or the packaged files. */
export function rendererUrl(): string {
  const dev = !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : undefined;
  return dev ?? pathToFileURL(join(__dirname, '../renderer/index.html')).toString();
}

/** True for a frame showing our own page (IPC sender check). */
export function isOwnPage(url: string | undefined): boolean {
  if (!url) return false;
  const own = new URL(rendererUrl());
  try {
    const u = new URL(url);
    return own.protocol === 'file:'
      ? u.protocol === 'file:' && u.pathname === own.pathname
      : u.origin === own.origin;
  } catch {
    return false;
  }
}

/**
 * App-wide hardening: no permissions (camera arrives in Phase 9, with its own indicator), no
 * new windows, no navigation away from our page, no <webview>.
 */
export function hardenApp(allowedExternal: (url: string) => boolean): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (allowedExternal(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (!isOwnPage(url)) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

/** The small agent window. Closing it only hides it; the agent keeps running in the tray. */
export function createAgentWindow(shouldReallyClose: () => boolean): BrowserWindow {
  const win = new BrowserWindow({
    width: 420,
    height: 600,
    minWidth: 360,
    minHeight: 480,
    show: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    title: 'Leaders Key Agent',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  win.removeMenu();
  win.on('close', (event) => {
    if (shouldReallyClose()) return;
    event.preventDefault();
    win.hide();
  });
  void win.loadURL(rendererUrl());
  return win;
}

export function showWindow(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
