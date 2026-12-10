import type { WorkdayState } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { NOTICE_FRESH_MS, pickNewNotices, sameShown } from './workday-notices';

const NOW = Date.parse('2026-10-20T09:00:00.000Z');
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();

function day(notices: WorkdayState['notices'], date = '2026-10-20'): WorkdayState {
  return {
    date,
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
    notices,
    quitAnswerSec: 180,
    quitBreaksOverAnswerSec: 300,
    serverTime: new Date(NOW).toISOString(),
  };
}

const timeUp = {
  key: 'break-time-up:b1',
  kind: 'BREAK_TIME_UP' as const,
  at: at(10_000),
  minutes: 15,
};
const eight = {
  key: 'eight-hours:2026-10-20',
  kind: 'EIGHT_HOURS' as const,
  at: at(60_000),
  minutes: null,
};

describe('pickNewNotices', () => {
  it('shows fresh notices not shown yet, in order, with the shared words', () => {
    const { popups, shown } = pickNewNotices(day([eight, timeUp]), null);
    expect(popups.map((p) => p.title)).toEqual(['Your 8 hours are done', 'Your break time is up']);
    expect(shown).toEqual({ date: '2026-10-20', keys: [eight.key, timeUp.key] });
  });

  it('never shows a notice twice', () => {
    const first = pickNewNotices(day([eight]), null);
    const second = pickNewNotices(day([eight, timeUp]), first.shown);
    expect(second.popups.map((p) => p.title)).toEqual(['Your break time is up']);
    expect(pickNewNotices(day([eight, timeUp]), second.shown).popups).toEqual([]);
  });

  it('marks old notices as shown without popping them up', () => {
    const old = { ...eight, at: at(NOTICE_FRESH_MS + 1000) };
    const { popups, shown } = pickNewNotices(day([old]), null);
    expect(popups).toEqual([]);
    expect(shown.keys).toEqual([old.key]);
  });

  it('starts again on a new day', () => {
    const yesterday = { date: '2026-10-19', keys: [timeUp.key] };
    const { popups, shown } = pickNewNotices(day([timeUp]), yesterday);
    expect(popups).toHaveLength(1);
    expect(shown.date).toBe('2026-10-20');
  });

  it('sameShown says when there is nothing to save', () => {
    const s = { date: '2026-10-20', keys: ['a'] };
    expect(sameShown(s, { date: '2026-10-20', keys: ['a'] })).toBe(true);
    expect(sameShown(null, s)).toBe(false);
    expect(sameShown(s, { date: '2026-10-20', keys: ['a', 'b'] })).toBe(false);
  });
});
