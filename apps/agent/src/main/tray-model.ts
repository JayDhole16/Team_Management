import type { AgentViewState } from '../shared/ipc-contract';
import { formatDuration, sessionSeconds } from '../shared/timer';

export type TrayAction = 'start' | 'stop' | 'show' | 'dashboard' | 'signOut' | 'testBeep' | 'quit';

export type TrayItem =
  | { kind: 'label'; label: string }
  | { kind: 'action'; id: TrayAction; label: string; enabled: boolean }
  | { kind: 'separator' };

export interface TrayModel {
  /** macOS menu-bar text next to the icon (Windows has none). */
  title: string;
  /** Hover text (Windows shows the timer here). */
  tooltip: string;
  items: TrayItem[];
}

/** The tray menu and title for a state. Pure, so it has unit tests. */
export function buildTrayModel(
  state: AgentViewState,
  nowMs: number,
  options: { devMenu: boolean },
): TrayModel {
  const app = 'Leaders Key Agent';
  const items: TrayItem[] = [];
  const signedIn = state.screen === 'home';
  const elapsed = sessionSeconds(state, nowMs);
  const timer = elapsed === null ? null : formatDuration(elapsed);

  let title = '';
  let tooltip = app;
  if (!signedIn) {
    items.push({ kind: 'label', label: 'Not signed in' });
  } else {
    const connection =
      state.connection === 'offline'
        ? `Offline${state.queued > 0 ? ` (${state.queued} waiting)` : ''}`
        : 'Connected';
    const work = timer ? `Working ${timer}` : 'On break';
    items.push({ kind: 'label', label: `${connection} · ${work}` });
    if (state.employeeName) items.push({ kind: 'label', label: state.employeeName });
    // Restricted mode arrives in Phase 10; until then nothing is ever blocked.
    items.push({ kind: 'label', label: 'Restricted mode: off' });
    items.push({ kind: 'separator' });
    const canAct = state.connection !== 'offline' && !state.busy;
    items.push(
      timer
        ? { kind: 'action', id: 'stop', label: 'Stop session (break)', enabled: canAct }
        : { kind: 'action', id: 'start', label: 'Start work', enabled: canAct },
    );
    title = timer ?? 'On break';
    tooltip = `${app} · ${work}${state.connection === 'offline' ? ' · Offline' : ''}`;
  }

  items.push({ kind: 'separator' });
  items.push({ kind: 'action', id: 'show', label: 'Show window', enabled: true });
  items.push({ kind: 'action', id: 'dashboard', label: 'Open dashboard', enabled: true });
  if (options.devMenu) {
    items.push({ kind: 'action', id: 'testBeep', label: 'Test beep (dev)', enabled: true });
  }
  if (signedIn) {
    items.push({ kind: 'action', id: 'signOut', label: 'Sign out', enabled: !state.busy });
  }
  items.push({ kind: 'separator' });
  items.push({ kind: 'label', label: `Version ${state.agentVersion}` });
  items.push({ kind: 'action', id: 'quit', label: `Quit ${app}`, enabled: true });
  return { title, tooltip, items };
}
