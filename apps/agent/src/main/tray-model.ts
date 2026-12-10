import { breakLine, breakOffer, choiceLabel } from '../shared/break-text';
import type { AgentViewState } from '../shared/ipc-contract';
import { RESTRICTION_LINE, restrictionLine } from '../shared/restriction-text';
import { formatDuration, sessionSeconds, viewDayStatus } from '../shared/timer';

export type TrayAction =
  | 'start'
  | 'stop'
  /** Phase 16: the break picker (Office and Field workers on days with rules). */
  | 'breakLunch'
  | 'breakTea'
  | 'breakExtra'
  /** No choice fits: a dialog offers an extra break (asked in the window) or End day. */
  | 'breaksOver'
  | 'endDay'
  | 'restart'
  | 'show'
  | 'dashboard'
  | 'signOut'
  | 'testBeep'
  | 'checkNow'
  | 'imHere'
  | 'quit';

/** One radio item of the "Working on" submenu (freelancers): a task id, or null for none. */
export interface TrayTaskChoice {
  taskId: string | null;
  label: string;
  checked: boolean;
}

export type TrayItem =
  | { kind: 'label'; label: string }
  | { kind: 'action'; id: TrayAction; label: string; enabled: boolean }
  | { kind: 'workingOn'; label: string; enabled: boolean; choices: TrayTaskChoice[] }
  | { kind: 'separator' };

/** A tray menu stays short: the rest are on the agent window and the website. */
export const TRAY_TASK_MAX = 15;
const TRAY_TITLE_MAX = 50;

const shorten = (text: string) =>
  text.length > TRAY_TITLE_MAX ? `${text.slice(0, TRAY_TITLE_MAX - 1)}…` : text;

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
    items.push({ kind: 'label', label: restrictionLine(state) });
    const canAct = state.connection !== 'offline' && !state.busy;
    // Freelancers (Phase 15): which task the time goes to, changeable from the tray.
    if (state.workingOn && status === 'WORKING') {
      const current = state.workingOn.current;
      items.push({
        kind: 'label',
        label: `Working on: ${current ? shorten(current.title) : 'not on a task'}`,
      });
      const choices = state.workingOn.choices.slice(0, TRAY_TASK_MAX);
      // The current task is always offered, even past the limit.
      if (current && !choices.some((c) => c.id === current.taskId)) {
        choices.push({
          id: current.taskId,
          title: current.title,
          status: 'IN_PROGRESS',
          projectTitle: null,
        });
      }
      items.push({
        kind: 'workingOn',
        label: 'Change task',
        enabled: canAct,
        choices: [
          { taskId: null, label: 'Not on a task', checked: current === null },
          ...choices.map((c) => ({
            taskId: c.id,
            label: shorten(c.title),
            checked: current?.taskId === c.id,
          })),
        ],
      });
    }
    items.push({ kind: 'separator' });
    const act = (id: TrayAction, label: string): TrayItem => ({
      kind: 'action',
      id,
      label,
      enabled: canAct,
    });
    if (status === 'NOT_STARTED') items.push(act('start', 'Start day'));
    if (status === 'WORKING') {
      const offer = breakOffer(state.workday);
      switch (offer.kind) {
        case 'plain':
          items.push(act('stop', 'Stop session (break)'));
          break;
        case 'choices':
          for (const choice of offer.choices) {
            items.push(act(choice === 'LUNCH' ? 'breakLunch' : 'breakTea', choiceLabel(choice)));
          }
          break;
        case 'approved':
          items.push(act('breakExtra', `Start approved break (${offer.minutes} min)`));
          break;
        case 'waiting':
          items.push({
            kind: 'label',
            label: `Extra break (${offer.minutes} min): waiting for the owner`,
          });
          break;
        case 'over':
          items.push(act('breaksOver', 'Take a break…'));
          break;
      }
    }
    if (status === 'PAUSED') {
      const current = state.workday?.currentBreak;
      if (current) items.push({ kind: 'label', label: breakLine(current) });
      items.push(act('start', 'Resume work'));
    }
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
