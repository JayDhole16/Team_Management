import { join } from 'node:path';
import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import type { AgentViewState } from '../shared/ipc-contract';
import { buildTrayModel, type TrayAction } from './tray-model';

function trayIcon() {
  const assets = join(__dirname, '../../assets');
  if (process.platform === 'darwin') {
    // Black "template" image: macOS tints it for a light or dark menu bar.
    const image = nativeImage.createFromPath(join(assets, 'trayTemplate.png'));
    image.setTemplateImage(true);
    return image;
  }
  return nativeImage.createFromPath(join(assets, 'tray.png'));
}

/** Tray icon and menu. Re-rendered on every state change and once a minute for the timer. */
export function createAgentTray(options: {
  getState: () => AgentViewState;
  onAction: (action: TrayAction) => void;
  /** Freelancers: a "Working on" pick from the tray. */
  onWorkingOn: (taskId: string | null) => void;
  devMenu: boolean;
}): { refresh: () => void; destroy: () => void } {
  const tray = new Tray(trayIcon());
  let lastKey = '';

  function refresh() {
    const model = buildTrayModel(options.getState(), Date.now(), { devMenu: options.devMenu });
    // Rebuilding a menu while it is open closes it, so only when something changed.
    const key = JSON.stringify(model);
    if (key === lastKey) return;
    lastKey = key;
    const template: MenuItemConstructorOptions[] = model.items.map((item) => {
      switch (item.kind) {
        case 'separator':
          return { type: 'separator' };
        case 'label':
          return { label: item.label, enabled: false };
        case 'action':
          return {
            label: item.label,
            enabled: item.enabled,
            click: () => options.onAction(item.id),
          };
        case 'workingOn':
          return {
            label: item.label,
            enabled: item.enabled,
            submenu: item.choices.map((choice) => ({
              type: 'radio' as const,
              label: choice.label,
              checked: choice.checked,
              click: () => options.onWorkingOn(choice.taskId),
            })),
          };
      }
    });
    tray.setContextMenu(Menu.buildFromTemplate(template));
    tray.setToolTip(model.tooltip);
    if (process.platform === 'darwin') tray.setTitle(model.title);
  }

  // Windows: a left click opens the window (the menu is on right click).
  tray.on('click', () => {
    if (process.platform !== 'darwin') options.onAction('show');
  });
  const timer = setInterval(refresh, 30_000);
  refresh();
  return {
    refresh,
    destroy: () => {
      clearInterval(timer);
      tray.destroy();
    },
  };
}
