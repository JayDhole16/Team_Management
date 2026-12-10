import { describe, expect, it } from 'vitest';
import type { AgentViewState } from '../shared/ipc-contract';
import { formatClock, formatDuration, sessionSeconds } from '../shared/timer';
import { buildTrayModel, type TrayItem } from './tray-model';

const NOW = Date.parse('2026-10-20T06:15:00.000Z');

const base: AgentViewState = {
  screen: 'home',
  agentVersion: '0.8.0',
  serverUrl: 'http://localhost:4000',
  connection: 'online',
  employeeName: 'Rahul Sharma',
  session: { startedAt: '2026-10-20T04:00:00.000Z', countedFrom: '2026-10-20T04:00:00.000Z' },
  day: { status: 'WORKING', endedAt: null, todaySec: 0 },
  serverOffsetMs: 0,
  queued: 0,
  busy: false,
  message: null,
  startPrompt: false,
  idlePrompt: null,
  checking: false,
  face: 'enrolled',
  cameraTest: { status: 'done' },
  restricted: { state: 'NOT_APPLICABLE', filterOn: false, scope: null },
  workType: 'OFFICE',
  workingOn: null,
  workday: null,
};

const labels = (items: TrayItem[]) =>
  items.map((i) =>
    i.kind === 'separator' ? '---' : i.kind === 'action' ? `[${i.label}]` : i.label,
  );
const action = (items: TrayItem[], id: string) =>
  items.find((i) => i.kind === 'action' && i.id === id);

describe('timer helpers', () => {
  it('formats durations and clocks', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(14 * 60 + 59)).toBe('14m');
    expect(formatDuration(2 * 3600 + 5 * 60)).toBe('2h 05m');
    expect(formatClock(2 * 3600 + 5 * 60 + 9)).toBe('2:05:09');
  });

  it('uses the server clock, like the web timer', () => {
    expect(sessionSeconds(base, NOW)).toBe(8100);
    // This laptop is 60 s behind the server.
    expect(sessionSeconds({ ...base, serverOffsetMs: 60_000 }, NOW)).toBe(8160);
    expect(sessionSeconds({ ...base, session: null }, NOW)).toBeNull();
  });

  it('counts only from when the time started counting (the agent was running)', () => {
    const startedAt = '2026-10-20T04:00:00.000Z';
    // Started on the web; the server has no heartbeat from this agent yet.
    expect(sessionSeconds({ ...base, session: { startedAt, countedFrom: null } }, NOW)).toBe(0);
    // The agent was opened 40 minutes after Start day.
    const late = { startedAt, countedFrom: '2026-10-20T04:40:00.000Z' };
    expect(sessionSeconds({ ...base, session: late }, NOW)).toBe(8100 - 40 * 60);
  });
});

describe('tray menu', () => {
  it('working: timer in the menu bar, status line, Stop session', () => {
    const model = buildTrayModel(base, NOW, { devMenu: false });
    expect(model.title).toBe('2h 15m');
    expect(model.tooltip).toBe('Leaders Key Agent · Working 2h 15m');
    expect(labels(model.items)).toEqual([
      'Connected · Working 2h 15m',
      'Rahul Sharma',
      'Restricted mode: not used on this computer',
      '---',
      '[Stop session (break)]',
      '[End day]',
      '---',
      '[Show window]',
      '[Open dashboard]',
      '[Sign out]',
      '---',
      'Version 0.8.0',
      '[Quit Leaders Key Agent]',
    ]);
  });

  it('on break: Resume work and End day', () => {
    const model = buildTrayModel(
      { ...base, session: null, day: { status: 'PAUSED', endedAt: null, todaySec: 60 } },
      NOW,
      { devMenu: false },
    );
    expect(model.title).toBe('On break');
    expect(action(model.items, 'start')).toMatchObject({ label: 'Resume work', enabled: true });
    expect(action(model.items, 'endDay')).toMatchObject({ label: 'End day' });
    expect(action(model.items, 'stop')).toBeUndefined();
  });

  it('before Start day: only Start day; after End day: only Start work again', () => {
    const fresh = buildTrayModel(
      { ...base, session: null, day: { status: 'NOT_STARTED', endedAt: null, todaySec: 0 } },
      NOW,
      { devMenu: false },
    );
    expect(fresh.title).toBe('Not started');
    expect(action(fresh.items, 'start')).toMatchObject({ label: 'Start day' });
    expect(action(fresh.items, 'endDay')).toBeUndefined();

    const ended = buildTrayModel(
      {
        ...base,
        session: null,
        day: { status: 'ENDED', endedAt: '2026-10-20T13:00:00.000Z', todaySec: 27_000 },
      },
      NOW,
      { devMenu: false },
    );
    expect(ended.title).toBe('Day ended');
    expect(ended.items[0]).toEqual({ kind: 'label', label: 'Connected · Day ended' });
    expect(action(ended.items, 'restart')).toMatchObject({ label: 'Start work again' });
    expect(action(ended.items, 'start')).toBeUndefined();
    expect(action(ended.items, 'endDay')).toBeUndefined();
  });

  it('offline: shows the waiting heartbeats and disables Start/Stop', () => {
    const model = buildTrayModel({ ...base, connection: 'offline', queued: 4 }, NOW, {
      devMenu: false,
    });
    expect(model.items[0]).toEqual({
      kind: 'label',
      label: 'Offline (4 waiting) · Working 2h 15m',
    });
    expect(action(model.items, 'stop')).toMatchObject({ enabled: false });
  });

  it('not signed in: no session actions, no Sign out; dev menu adds Test beep', () => {
    const model = buildTrayModel({ ...base, screen: 'login', session: null }, NOW, {
      devMenu: true,
    });
    expect(model.title).toBe('');
    expect(model.items[0]).toEqual({ kind: 'label', label: 'Not signed in' });
    expect(action(model.items, 'signOut')).toBeUndefined();
    expect(action(model.items, 'start')).toBeUndefined();
    expect(action(model.items, 'testBeep')).toBeDefined();
  });

  it('shows restricted mode, also while signed out on a company MacBook', () => {
    const on = buildTrayModel(
      { ...base, restricted: { state: 'ENFORCING', filterOn: true, scope: 'COMPANY' } },
      NOW,
      { devMenu: false },
    );
    expect(labels(on.items)).toContain('Restricted mode: on');
    const signedOut = buildTrayModel(
      {
        ...base,
        screen: 'login',
        restricted: { state: 'LEARN', filterOn: true, scope: 'COMPANY' },
      },
      NOW,
      { devMenu: false },
    );
    expect(labels(signedOut.items).slice(0, 2)).toEqual([
      'Not signed in',
      'Restricted mode: log only',
    ]);
    const personal = buildTrayModel({ ...base, screen: 'login' }, NOW, { devMenu: false });
    expect(labels(personal.items).join()).not.toContain('Restricted');
  });
});

describe('tray menu: freelancers (Phase 15)', () => {
  const task = (i: number) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    title: `Task ${i}`,
    status: 'IN_PROGRESS' as const,
    projectTitle: null,
  });
  const freelancer = (current: number | null, count = 2): AgentViewState => ({
    ...base,
    workType: 'FREELANCER',
    restricted: { state: 'OFF', filterOn: false, scope: 'OWN' },
    workingOn: {
      current:
        current === null
          ? null
          : {
              taskId: task(current).id,
              title: task(current).title,
              since: base.session?.startedAt ?? '',
              trackedMs: 0,
            },
      sessionOpen: true,
      choices: Array.from({ length: count }, (_, i) => task(i + 1)),
    },
  });

  it('shows the task and a submenu to change it; never says restricted', () => {
    const { items } = buildTrayModel(freelancer(2), NOW, { devMenu: false });
    expect(labels(items)).toContain('Working on: Task 2');
    expect(labels(items)).toContain('Restricted mode: not used (freelancer)');
    const menu = items.find((i) => i.kind === 'workingOn');
    expect(menu?.kind === 'workingOn' && menu.choices.map((c) => [c.label, c.checked])).toEqual([
      ['Not on a task', false],
      ['Task 1', false],
      ['Task 2', true],
    ]);
  });

  it('keeps the menu short but always offers the current task', () => {
    const { items } = buildTrayModel(freelancer(20, 30), NOW, { devMenu: false });
    const menu = items.find((i) => i.kind === 'workingOn');
    const choices = menu?.kind === 'workingOn' ? menu.choices : [];
    // "Not on a task" + 15 tasks + the current one.
    expect(choices).toHaveLength(17);
    expect(choices.find((c) => c.checked)?.label).toBe('Task 20');
  });

  it('has no submenu on a break or for an office worker', () => {
    const onBreak: AgentViewState = {
      ...freelancer(null),
      session: null,
      day: { status: 'WORKING' as const, endedAt: null, todaySec: 0 },
    };
    expect(
      buildTrayModel(onBreak, NOW, { devMenu: false }).items.some((i) => i.kind === 'workingOn'),
    ).toBe(false);
    expect(
      buildTrayModel(base, NOW, { devMenu: false }).items.some((i) => i.kind === 'workingOn'),
    ).toBe(false);
  });
});

describe('tray menu: breaks (Phase 16)', () => {
  const workday: NonNullable<AgentViewState['workday']> = {
    date: '2026-10-20',
    rulesOn: true,
    offReason: null,
    holidayName: null,
    breakUsedSec: 0,
    breakLeftSec: 3600,
    lunchTaken: false,
    teasTaken: 0,
    choices: ['LUNCH', 'TEA'],
    breaksOver: false,
    currentBreak: null,
    request: null,
    notices: [],
    quitAnswerSec: 180,
    quitBreaksOverAnswerSec: 300,
    serverTime: '2026-10-20T06:15:00.000Z',
  };
  const request = (status: 'PENDING' | 'APPROVED') => ({
    id: '66666666-6666-4666-8666-666666666666',
    minutes: 20,
    status,
    requestedAt: '2026-10-20T06:00:00.000Z',
    decidedAt: null,
  });
  const menu = (patch: Partial<AgentViewState>) =>
    buildTrayModel({ ...base, ...patch }, NOW, { devMenu: false }).items;

  it('offers the choices that fit instead of a plain Stop', () => {
    const items = menu({ workday });
    expect(labels(items)).toContain('[Lunch break (30 min)]');
    expect(labels(items)).toContain('[Tea break (15 min)]');
    expect(action(items, 'stop')).toBeUndefined();
    const teaOnly = menu({ workday: { ...workday, choices: ['TEA'], lunchTaken: true } });
    expect(action(teaOnly, 'breakLunch')).toBeUndefined();
    expect(action(teaOnly, 'breakTea')).toBeDefined();
  });

  it('breaks over: one item that asks what to do; an approved break can be started', () => {
    const over = { ...workday, choices: [], breaksOver: true, breakLeftSec: 0 };
    expect(action(menu({ workday: over }), 'breaksOver')).toMatchObject({
      label: 'Take a break…',
      enabled: true,
    });
    expect(
      action(menu({ workday: { ...over, request: request('APPROVED') } }), 'breakExtra'),
    ).toMatchObject({ label: 'Start approved break (20 min)' });
    const waiting = menu({ workday: { ...over, request: request('PENDING') } });
    expect(labels(waiting)).toContain('Extra break (20 min): waiting for the owner');
    expect(action(waiting, 'breaksOver')).toBeUndefined();
  });

  it('days without rules (and older servers) keep the plain Stop', () => {
    expect(action(menu({ workday: null }), 'stop')).toBeDefined();
    expect(
      action(menu({ workday: { ...workday, rulesOn: false, offReason: 'HOLIDAY' } }), 'stop'),
    ).toBeDefined();
  });

  it('on a break: the break and when it ends, in India time', () => {
    const items = menu({
      session: null,
      day: { status: 'WORKING', endedAt: null, todaySec: 0 },
      workday: {
        ...workday,
        choices: [],
        currentBreak: {
          kind: 'LUNCH',
          startedAt: '2026-10-20T07:30:00.000Z',
          plannedEndAt: '2026-10-20T08:00:00.000Z',
          awayReason: null,
        },
      },
    });
    expect(labels(items)).toContain('Lunch break · back by 13:30');
    expect(action(items, 'start')).toMatchObject({ label: 'Resume work' });
  });
});
