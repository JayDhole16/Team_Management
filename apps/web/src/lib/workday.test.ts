import type { WorkdayState } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import {
  breakLeftText,
  breakPickerView,
  breakStatus,
  choiceLabel,
  holidayAddedText,
  logoutWarning,
  parseExtraMinutes,
  rulesOffText,
} from './workday';

const base: WorkdayState = {
  date: '2026-10-19',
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
  serverTime: '2026-10-19T05:00:00.000Z',
};

const request = (status: 'PENDING' | 'APPROVED') => ({
  id: 'r1',
  minutes: 20,
  status,
  requestedAt: '2026-10-19T09:00:00.000Z',
  decidedAt: status === 'APPROVED' ? '2026-10-19T09:01:00.000Z' : null,
});

describe('break picker texts', () => {
  it('labels the two choices with their length', () => {
    expect(choiceLabel('LUNCH')).toBe('Lunch break · 30 min');
    expect(choiceLabel('TEA')).toBe('Tea break · 15 min');
  });

  it('shows the break time left in whole minutes', () => {
    expect(breakLeftText(3600)).toBe('1h of your 1 hour break left');
    expect(breakLeftText(45 * 60 + 59)).toBe('45m of your 1 hour break left');
    expect(breakLeftText(59)).toBe('No break time left');
    expect(breakLeftText(0)).toBe('No break time left');
    // A part-timer's own break time: 1 Lunch + 1 Tea = 45 minutes.
    expect(breakLeftText(30 * 60, 45 * 60)).toBe('30m of your 45m break left');
    expect(breakLeftText(90 * 60, 90 * 60)).toBe('1h 30m of your 1h 30m break left');
  });

  it('says why the rules are off', () => {
    expect(rulesOffText(base)).toBeNull();
    expect(
      rulesOffText({ ...base, rulesOn: false, offReason: 'HOLIDAY', holidayName: 'Diwali' }),
    ).toContain('holiday (Diwali)');
    expect(rulesOffText({ ...base, rulesOn: false, offReason: 'PAID_LEAVE' })).toContain(
      'paid leave',
    );
    expect(rulesOffText({ ...base, rulesOn: false, offReason: 'SUNDAY' })).toContain('Sunday');
    // Freelancers never had break rules: nothing to explain.
    expect(rulesOffText({ ...base, rulesOn: false, offReason: 'FREELANCER' })).toBeNull();
  });
});

describe('breakStatus', () => {
  const lunch = {
    kind: 'LUNCH' as const,
    startedAt: '2026-10-19T07:30:00.000Z',
    plannedEndAt: '2026-10-19T08:00:00.000Z',
    awayReason: null,
  };

  it('counts down to the planned end, in India time', () => {
    const s = breakStatus(lunch, Date.parse('2026-10-19T07:50:00.000Z'));
    expect(s.title).toBe('Lunch break · back by 13:30');
    expect(s.leftSec).toBe(600);
    expect(s.overMin).toBe(0);
  });

  it('shows whole minutes over once the end has passed', () => {
    const s = breakStatus(lunch, Date.parse('2026-10-19T08:03:30.000Z'));
    expect(s.leftSec).toBe(0);
    expect(s.overMin).toBe(3);
  });

  it('has no countdown for a plain break', () => {
    const s = breakStatus({ ...lunch, kind: 'UNSPECIFIED', plannedEndAt: null }, 0);
    expect(s).toEqual({ title: 'Break', leftSec: null, overMin: 0 });
  });

  it('says why a break started without a choice (2026-12-11)', () => {
    const away = { ...lunch, kind: 'AWAY' as const, awayReason: 'SIGN_OUT' as const };
    expect(breakStatus(away, 0).title).toBe('Away (signed out) · back by 13:30');
  });
});

describe('breakPickerView', () => {
  it('offers the server choices while some fit', () => {
    expect(breakPickerView(base)).toEqual({ kind: 'choices', choices: ['LUNCH', 'TEA'] });
  });

  it('says the breaks are over when no choice fits', () => {
    expect(breakPickerView({ ...base, choices: [], breaksOver: true })).toEqual({ kind: 'over' });
  });

  it('shows the waiting and approved requests first', () => {
    const over = { ...base, choices: [], breaksOver: true };
    expect(breakPickerView({ ...over, request: request('PENDING') }).kind).toBe('waiting');
    expect(breakPickerView({ ...over, request: request('APPROVED') }).kind).toBe('approved');
  });
});

describe('parseExtraMinutes', () => {
  it('accepts whole minutes from 5 to 60', () => {
    expect(parseExtraMinutes(' 20 ', 5, 60)).toEqual({ ok: true, minutes: 20 });
    expect(parseExtraMinutes('5', 5, 60)).toEqual({ ok: true, minutes: 5 });
    expect(parseExtraMinutes('60', 5, 60)).toEqual({ ok: true, minutes: 60 });
  });

  it('refuses other input with a plain message', () => {
    expect(parseExtraMinutes('4', 5, 60).ok).toBe(false);
    expect(parseExtraMinutes('61', 5, 60).ok).toBe(false);
    expect(parseExtraMinutes('12.5', 5, 60).ok).toBe(false);
    expect(parseExtraMinutes('', 5, 60).ok).toBe(false);
    expect(parseExtraMinutes('abc', 5, 60).ok).toBe(false);
  });
});

describe('leaving work (decided 2026-12-11)', () => {
  it('the Log out question says the time away is a break', () => {
    expect(logoutWarning(base, false)).toBe('Logging out ends your work session. Log out now?');
    expect(logoutWarning(null, true)).toBe('Logging out ends your work session. Log out now?');
    expect(logoutWarning({ ...base, rulesOn: false }, true)).toContain('ends your work session');
    expect(logoutWarning(base, true)).toBe(
      'Logging out stops your work and starts a break. It counts as a Tea break (15 min). Log out now?',
    );
    expect(logoutWarning({ ...base, choices: ['LUNCH'] }, true)).toContain('a 15-min break');
    expect(
      logoutWarning({ ...base, choices: [], breaksOver: true, request: request('APPROVED') }, true),
    ).toContain('approved extra break (20 min)');
    const over = logoutWarning({ ...base, choices: [], breaksOver: true }, true);
    expect(over).toMatch(/^Your breaks for today are over\./);
    expect(over).toContain('the owner is told');
  });

  it('the Holidays page says how much paid leave a holiday replaced', () => {
    expect(holidayAddedText('Diwali', 0)).toBe('Diwali added.');
    expect(holidayAddedText('Diwali', 1)).toBe(
      'Diwali added. Paid leave on that day was removed for 1 team member.',
    );
    expect(holidayAddedText('Diwali', 3)).toContain('for 3 team members');
  });
});
