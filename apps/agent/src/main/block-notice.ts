import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, screen } from 'electron';
import type { BlockNotices } from '../enforcement/controller';
import { IPC, NoInputSchema, type BlockNotice } from '../shared/ipc-contract';
import { appNotice, noticeMs, siteNotice } from './notice-text';
import { isNoticePage, rendererUrl } from './window';

/**
 * Restricted-mode notices: a small always-on-top window in the corner, shown without taking
 * focus (like the camera check window). One at a time: a new notice replaces the old one, except
 * that a website notice never hides an app's "save your work" countdown.
 */
export function createBlockNotices(): BlockNotices {
  let current: { notice: BlockNotice; win: BrowserWindow; timer: NodeJS.Timeout } | null = null;

  ipcMain.handle(IPC.noticeGet, (event, payload: unknown): BlockNotice | null => {
    if (!isNoticePage(event.senderFrame?.url)) throw new Error('Refused: unknown sender');
    if (!NoInputSchema.safeParse(payload).success) throw new Error('Refused: invalid input');
    return current?.notice ?? null;
  });

  function close() {
    if (!current) return;
    clearTimeout(current.timer);
    if (!current.win.isDestroyed()) current.win.destroy();
    current = null;
  }

  function show(notice: BlockNotice) {
    close();
    const width = 320;
    const height = 120;
    const area = screen.getPrimaryDisplay().workArea;
    const win = new BrowserWindow({
      width,
      height,
      x: area.x + area.width - width - 16,
      y: area.y + 16,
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
      title: 'Leaders Key: restricted mode',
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
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.removeMenu();
    win.once('ready-to-show', () => win.showInactive());
    win.on('closed', () => {
      if (current?.win === win) {
        clearTimeout(current.timer);
        current = null;
      }
    });
    const timer = setTimeout(close, noticeMs(notice, Date.now()));
    current = { notice, win, timer };
    void win.loadURL(rendererUrl('notice'));
  }

  return {
    appWillClose: (label, seconds, reason) => show(appNotice(label, seconds, Date.now(), reason)),
    appCloseCancelled: () => {
      if (current && current.notice.closesAt !== null) close();
    },
    siteBlocked: (host) => {
      if (current && current.notice.closesAt !== null && !current.win.isDestroyed()) return;
      show(siteNotice(host));
    },
  };
}
