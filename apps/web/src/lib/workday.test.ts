import type { WorkdayState } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import {
  breakLeftText,
  breakPickerView,
  breakStatus,
  choiceLabel,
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
