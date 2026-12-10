import type { WorkdayState } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { leaveQuestion } from './quit-text';

const day = (over: Partial<WorkdayState> = {}): WorkdayState => ({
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
  ...over,
});
const request = (status: 'PENDING' | 'APPROVED') => ({
  id: '0b6b4f4e-6a2e-4c1e-9a3b-2f1d5c7e8a90',
  minutes: 20,
  status,
  requestedAt: '2026-10-20T06:00:00.000Z',
  decidedAt: status === 'APPROVED' ? '2026-10-20T06:05:00.000Z' : null,
});

describe('the quit / sign-out question (decided 2026-12-11)', () => {
  it('nothing about work when no session runs', () => {
    expect(leaveQuestion({ action: 'quit', working: false, workday: day() })).toEqual({
      kind: 'none',
    });
  });

  it('a Tea left: Continue starts a Tea; the break starts on its own after 3 min', () => {
    const q = leaveQuestion({ action: 'quit', working: true, workday: day() });
    expect(q).toEqual({
      kind: 'away',
      title: 'Quit Leaders Key Agent?',
      message: 'Quitting stops your work and starts a break.',
      detail: 'It counts as a Tea break (15 min).',
      autoBreakMs: 180_000,
    });
    const out = leaveQuestion({ action: 'signOut', working: true, workday: day() });
    expect(out).toMatchObject({
      title: 'Sign out?',
      message: expect.stringMatching(/^Signing out/),
    });
  });

  it('only Lunch fits: a 15-min break; an approved extra break is used', () => {
    expect(
      leaveQuestion({ action: 'quit', working: true, workday: day({ choices: ['LUNCH'] }) }),
    ).toMatchObject({ kind: 'away', detail: 'It counts as a 15-min break.' });
    expect(
      leaveQuestion({
        action: 'quit',
        working: true,
        workday: day({ choices: [], breaksOver: true, request: request('APPROVED') }),
      }),
    ).toMatchObject({ kind: 'away', detail: 'It starts your approved extra break (20 min).' });
  });

  it('breaks over: ask the owner or End day; the owner is told after 5 min', () => {
    const over = day({ choices: [], breaksOver: true });
    expect(leaveQuestion({ action: 'quit', working: true, workday: over })).toEqual({
      kind: 'breaksOver',
      title: 'Your breaks for today are over',
      message: 'Your breaks for today are over',
      detail: 'To leave now, ask the owner for a 15-min break, or end your day.',
      canAsk: true,
      endDayLabel: 'End day and quit',
      autoBreakMs: 300_000,
    });
    const waiting = leaveQuestion({
      action: 'signOut',
      working: true,
      workday: { ...over, request: request('PENDING') },
    });
    expect(waiting).toMatchObject({ canAsk: false, endDayLabel: 'End day and sign out' });
  });

  it('the question never mentions the timers', () => {
    for (const workday of [day(), day({ choices: [], breaksOver: true })]) {
      const q = leaveQuestion({ action: 'quit', working: true, workday });
      if (q.kind === 'none') throw new Error('expected a question');
      const words = [q.title, q.message, q.detail].join(' ');
      // "15 min" is the break's length; no wait of 3 or 5 minutes is mentioned.
      expect(words).not.toMatch(/minute|(^|[^0-9])[35] min|automatic|on its own/i);
    }
  });

  it('no day rules (or an older server): the plain question', () => {
    for (const workday of [null, day({ rulesOn: false, choices: [] })]) {
      expect(leaveQuestion({ action: 'quit', working: true, workday })).toEqual({
        kind: 'plain',
        title: 'Quit Leaders Key Agent?',
        message: 'Quitting stops time tracking.',
        detail: 'Use "Stop session (break)" for a break instead.',
      });
    }
  });
});
