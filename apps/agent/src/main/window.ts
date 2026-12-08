import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, session, shell } from 'electron';
import { isPage, pageUrl, type AgentPage } from './pages';

/** Where the agent's pages come from: the Vite dev server (dev) or the packaged files. */
export function rendererBase(): string {
  const dev = !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : undefined;
  return dev ?? pathToFileURL(join(__dirname, '../renderer/')).toString();
}

export function rendererUrl(page: AgentPage = 'index'): string {
  return pageUrl(rendererBase(), page);
}

/** True for a frame showing our own main page (IPC sender check). */
export function isOwnPage(url: string | undefined): boolean {
  return isPage(url, rendererBase(), 'index');
}

/** True for the restricted-mode notice window. */
export function isNoticePage(url: string | undefined): boolean {
  return isPage(url, rendererBase(), 'notice');
}

/** True for the camera check window (the only page allowed to use the camera). */
export function isCheckPage(url: string | undefined): boolean {
  return isPage(url, rendererBase(), 'check');
}

/**
 * App-wide hardening: no new windows, no navigation away from our pages, no <webview>, and no
 * permissions except the camera (video only) for the camera check window, which shows its own
 * "Camera on" indicator (CLAUDE.md rule 1).
 */
export function hardenApp(allowedExternal: (url: string) => boolean): void {
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
    const videoOnly = types.length > 0 && types.every((t) => t === 'video');
    callback(
      permission === 'media' && videoOnly && isCheckPage(details.requestingUrl ?? wc.getURL()),
    );
  });
  session.defaultSession.setPermissionCheckHandler(
    (wc, permission, _origin, details) =>
      permission === 'media' &&
      details.mediaType !== 'audio' &&
      isCheckPage(details.requestingUrl ?? wc?.getURL()),
  );
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (allowedExternal(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (!isOwnPage(url) && !isCheckPage(url) && !isNoticePage(url)) event.preventDefault();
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
