import type { AgentViewState } from '../shared/ipc-contract';
import { RESTRICTION_LINE } from '../shared/restriction-text';
import { formatDuration, sessionSeconds, viewDayStatus } from '../shared/timer';

export type TrayAction =
  | 'start'
  | 'stop'
  | 'endDay'
  | 'restart'
  | 'show'
  | 'dashboard'
  | 'signOut'
  | 'testBeep'
  | 'checkNow'
  | 'imHere'
  | 'quit';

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
    // Restricted mode keeps running while signed out.
    if (state.restricted.state !== 'NOT_APPLICABLE') {
      items.push({ kind: 'label', label: RESTRICTION_LINE[state.restricted.state] });
    }
  } else {
    const connection =
      state.connection === 'offline'
        ? `Offline${state.queued > 0 ? ` (${state.queued} waiting)` : ''}`
        : 'Connected';
    const status = viewDayStatus(state);
    const work = {
      NOT_STARTED: 'Day not started',
      WORKING: `Working ${timer ?? ''}`.trim(),
      PAUSED: 'On break',
      ENDED: 'Day ended',
    }[status];
    items.push({ kind: 'label', label: `${connection} · ${work}` });
    if (state.employeeName) items.push({ kind: 'label', label: state.employeeName });
    if (state.checking) items.push({ kind: 'label', label: 'Camera on: presence check' });
    if (state.idlePrompt) {
      items.push({ kind: 'action', id: 'imHere', label: "Are you there? I'm here", enabled: true });
    }
    items.push({ kind: 'label', label: RESTRICTION_LINE[state.restricted.state] });
    items.push({ kind: 'separator' });
    const canAct = state.connection !== 'offline' && !state.busy;
    const act = (id: TrayAction, label: string): TrayItem => ({
      kind: 'action',
      id,
      label,
      enabled: canAct,
    });
    if (status === 'NOT_STARTED') items.push(act('start', 'Start day'));
    if (status === 'WORKING') items.push(act('stop', 'Stop session (break)'));
    if (status === 'PAUSED') items.push(act('start', 'Resume work'));
    if (status === 'WORKING' || status === 'PAUSED') items.push(act('endDay', 'End day'));
    if (status === 'ENDED') items.push(act('restart', 'Start work again'));
    title = {
      NOT_STARTED: 'Not started',
      WORKING: timer ?? '',
      PAUSED: 'On break',
      ENDED: 'Day ended',
    }[status];
    tooltip = `${app} · ${work}${state.connection === 'offline' ? ' · Offline' : ''}`;
    if (state.idlePrompt) title = 'Are you there?';
  }

  items.push({ kind: 'separator' });
  items.push({ kind: 'action', id: 'show', label: 'Show window', enabled: true });
  items.push({ kind: 'action', id: 'dashboard', label: 'Open dashboard', enabled: true });
  if (options.devMenu) {
    items.push({ kind: 'action', id: 'testBeep', label: 'Test beep (dev)', enabled: true });
    if (signedIn) {
      items.push({
        kind: 'action',
        id: 'checkNow',
        label: 'Run presence check now (dev)',
        enabled: state.session !== null && !state.checking,
      });
    }
  }
  if (signedIn) {
    items.push({ kind: 'action', id: 'signOut', label: 'Sign out', enabled: !state.busy });
  }
  items.push({ kind: 'separator' });
  items.push({ kind: 'label', label: `Version ${state.agentVersion}` });
  items.push({ kind: 'action', id: 'quit', label: `Quit ${app}`, enabled: true });
  return { title, tooltip, items };
}
