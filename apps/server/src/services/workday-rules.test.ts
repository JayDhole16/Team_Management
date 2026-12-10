import { describe, expect, it } from 'vitest';
import { istDayRange } from './hours';
import {
  breakSummary,
  breakUsedMs,
  dayRulesOff,
  dayStart,
  daysBetween,
  dueBreakChecks,
  dueDayChecks,
  isShortDay,
  isSunday,
  plannedEnd,
  previousDay,
  ruleMs,
  type BreakSpan,
} from './workday-rules';

// Monday 2026-10-19 (IST). 10:00 IST = 04:30 UTC.
const DAY = '2026-10-19';
const RANGE = istDayRange(DAY);
const ist = (hhmm: string, day = DAY) => new Date(`${day}T${hhmm}:00.000+05:30`);
const MIN = 60_000;

const brk = (
  kind: BreakSpan['kind'],
  from: string,
  to: string | null,
  plannedMin: number | null = kind === 'LUNCH' ? 30 : kind === 'TEA' ? 15 : null,
): BreakSpan => ({ kind, startedAt: ist(from), endedAt: to ? ist(to) : null, plannedMin });

describe('dayRulesOff', () => {
  const base = { workType: 'OFFICE' as const, day: DAY, holidayName: null, onPaidLeave: false };

  it('applies to office and field workers on a normal weekday (Saturday too)', () => {
    expect(dayRulesOff(base)).toBeNull();
    expect(dayRulesOff({ ...base, workType: 'FIELD' })).toBeNull();
    expect(dayRulesOff({ ...base, day: '2026-10-24' })).toBeNull(); // Saturday
  });

  it('is off for freelancers, holidays, paid leave and Sundays', () => {
    expect(dayRulesOff({ ...base, workType: 'FREELANCER' })).toBe('FREELANCER');
    expect(dayRulesOff({ ...base, holidayName: 'Diwali' })).toBe('HOLIDAY');
    expect(dayRulesOff({ ...base, onPaidLeave: true })).toBe('PAID_LEAVE');
    expect(dayRulesOff({ ...base, day: '2026-10-18' })).toBe('SUNDAY');
    // A holiday on a Sunday says holiday.
    expect(dayRulesOff({ ...base, day: '2026-10-18', holidayName: 'Diwali' })).toBe('HOLIDAY');
  });

  it('isSunday reads the calendar date', () => {
    expect(isSunday('2026-10-18')).toBe(true);
    expect(isSunday('2026-10-19')).toBe(false);
    expect(isSunday('2026-12-13')).toBe(true);
  });
});

describe('breakSummary', () => {
  const now = ist('16:00');

  it('offers Lunch and Tea before any break', () => {
    const s = breakSummary([], RANGE, now, 1);
    expect(s.choices).toEqual(['LUNCH', 'TEA']);
    expect(s.leftMs).toBe(60 * MIN);
    expect(s.breaksOver).toBe(false);
  });

  it('lunch once, tea twice, then the breaks are over', () => {
    const lunch = brk('LUNCH', '13:00', '13:30');
    expect(breakSummary([lunch], RANGE, now, 1).choices).toEqual(['TEA']);
    const tea1 = brk('TEA', '11:00', '11:15');
    expect(breakSummary([lunch, tea1], RANGE, now, 1).choices).toEqual(['TEA']);
    const tea2 = brk('TEA', '16:00', '16:15');
    const all = breakSummary([lunch, tea1, tea2], RANGE, ist('17:00'), 1);
    expect(all.choices).toEqual([]);
    expect(all.breaksOver).toBe(true);
    expect(all.leftMs).toBe(0);
  });

  it('uses the real length: a short tea leaves room, a long lunch takes it away', () => {
    // Tea of 5 min: 55 left, lunch and another tea still fit.
    const shortTea = brk('TEA', '11:00', '11:05');
    expect(breakSummary([shortTea], RANGE, now, 1).choices).toEqual(['LUNCH', 'TEA']);
    // Lunch of 50 min: 10 left, a tea (15) does not fit: breaks over (user, 2026-12-10).
    const longLunch = brk('LUNCH', '13:00', '13:50');
    const s = breakSummary([longLunch], RANGE, now, 1);
    expect(s.leftMs).toBe(10 * MIN);
    expect(s.choices).toEqual([]);
    expect(s.breaksOver).toBe(true);
  });

  it('35 min lunch and a 15 min tea leave 10 min: breaks over', () => {
    const s = breakSummary(
      [brk('LUNCH', '13:00', '13:35'), brk('TEA', '16:00', '16:15')],
      RANGE,
      ist('17:00'),
      1,
    );
    expect(s.leftMs).toBe(10 * MIN);
    expect(s.breaksOver).toBe(true);
  });

  it('a plain or extra break counts toward the hour but is no lunch or tea', () => {
    const plain = brk('UNSPECIFIED', '11:00', '11:40');
    const s = breakSummary([plain], RANGE, now, 1);
    expect(s.lunchTaken).toBe(false);
    expect(s.teasTaken).toBe(0);
    expect(s.leftMs).toBe(20 * MIN);
    expect(s.choices).toEqual(['TEA']);
  });

  it('a running break counts up to now', () => {
    const running = brk('LUNCH', '15:40', null);
    expect(breakUsedMs([running], RANGE, ist('16:00'))).toBe(20 * MIN);
  });

  it('only time inside the day counts', () => {
    const lateNight = {
      kind: 'UNSPECIFIED' as const,
      startedAt: ist('23:50', '2026-10-18'),
      endedAt: ist('00:20'),
      plannedMin: null,
    };
    expect(breakUsedMs([lateNight], RANGE, now)).toBe(20 * MIN);
  });

  it('the test scale shrinks the hour and the choices', () => {
    // Scale 60: the hour is 60 s, lunch 30 s, tea 15 s.
    const s = breakSummary([brk('LUNCH', '13:00', '13:00')], RANGE, now, 60);
    expect(s.leftMs).toBe(60_000);
    expect(ruleMs(30, 60)).toBe(30_000);
  });
});

describe('dueBreakChecks', () => {
  const lunch = {
    startedAt: ist('13:00'),
    plannedMin: 30,
    remindedAt: null,
    overrunAlertedAt: null,
  };

  it('nothing before the planned end', () => {
    expect(dueBreakChecks(lunch, ist('13:29'), 1)).toEqual({ remind: false, overrun: false });
  });

  it('reminds at the planned end, alerts 5 minutes later', () => {
    expect(dueBreakChecks(lunch, ist('13:30'), 1)).toEqual({ remind: true, overrun: false });
    expect(dueBreakChecks(lunch, ist('13:34'), 1)).toEqual({ remind: true, overrun: false });
    expect(dueBreakChecks(lunch, ist('13:35'), 1)).toEqual({ remind: true, overrun: true });
  });

  it('each only once', () => {
    const reminded = { ...lunch, remindedAt: ist('13:30') };
    expect(dueBreakChecks(reminded, ist('13:31'), 1)).toEqual({ remind: false, overrun: false });
    const both = { ...reminded, overrunAlertedAt: ist('13:35') };
    expect(dueBreakChecks(both, ist('14:00'), 1)).toEqual({ remind: false, overrun: false });
  });

  it('a plain break has no planned end, so no reminder', () => {
    expect(plannedEnd({ startedAt: ist('13:00'), plannedMin: null }, 1)).toBeNull();
    expect(dueBreakChecks({ ...lunch, plannedMin: null }, ist('18:00'), 1)).toEqual({
      remind: false,
      overrun: false,
    });
  });

  it('follows the test scale', () => {
    // Scale 60: a 15 min tea is 15 s, the grace 5 s.
    const tea = { ...lunch, plannedMin: 15 };
    const start = tea.startedAt.getTime();
    expect(dueBreakChecks(tea, new Date(start + 15_000), 60).remind).toBe(true);
    expect(dueBreakChecks(tea, new Date(start + 19_000), 60).overrun).toBe(false);
    expect(dueBreakChecks(tea, new Date(start + 20_000), 60).overrun).toBe(true);
  });
});

describe('dayStart', () => {
  it('is the first session of the day', () => {
    const sessions = [
      { startedAt: ist('13:30'), endedAt: ist('18:00') },
      { startedAt: ist('09:05'), endedAt: ist('13:00') },
    ];
    expect(dayStart(sessions, RANGE)).toEqual(ist('09:05'));
  });

  it('ignores a session running on from yesterday (its 9 hours were checked yesterday)', () => {
    const night = { startedAt: ist('22:00', '2026-10-18'), endedAt: ist('00:30') };
    expect(dayStart([night], RANGE)).toBeNull();
    const morning = { startedAt: ist('10:00'), endedAt: null };
    expect(dayStart([night, morning], RANGE)).toEqual(ist('10:00'));
  });

  it('ignores yesterday and is null before any work', () => {
    const yesterday = {
      startedAt: ist('09:00', '2026-10-18'),
      endedAt: ist('18:00', '2026-10-18'),
    };
    expect(dayStart([yesterday], RANGE)).toBeNull();
    expect(dayStart([], RANGE)).toBeNull();
  });
});

describe('dueDayChecks', () => {
  const base = {
    now: ist('17:00'),
    startedAt: ist('09:00'),
    status: 'WORKING' as const,
    countedMs: 7 * 60 * MIN,
    eightHoursAt: null,
    overNineAt: null,
    scale: 1,
  };

  it('8 hours: at 8 counted hours, once', () => {
    expect(dueDayChecks(base).eightHours).toBe(false);
    expect(dueDayChecks({ ...base, countedMs: 8 * 60 * MIN }).eightHours).toBe(true);
    expect(
      dueDayChecks({ ...base, countedMs: 9 * 60 * MIN, eightHoursAt: ist('17:00') }).eightHours,
    ).toBe(false);
  });

  it('9 hours: wall time since the first Start day, while the day is not ended, once', () => {
    expect(dueDayChecks({ ...base, now: ist('17:59') }).overNine).toBe(false);
    expect(dueDayChecks({ ...base, now: ist('18:00') }).overNine).toBe(true);
    // On a break still counts (the day is not ended).
    expect(dueDayChecks({ ...base, now: ist('18:30'), status: 'PAUSED' }).overNine).toBe(true);
    expect(dueDayChecks({ ...base, now: ist('18:30'), status: 'ENDED' }).overNine).toBe(false);
    expect(dueDayChecks({ ...base, now: ist('19:00'), overNineAt: ist('18:00') }).overNine).toBe(
      false,
    );
  });

  it('follows the test scale', () => {
    const scaled = { ...base, scale: 60, now: new Date(ist('09:00').getTime() + 9 * MIN) };
    expect(dueDayChecks({ ...scaled, countedMs: 8 * MIN })).toEqual({
      eightHours: true,
      overNine: true,
    });
  });
});

describe('isShortDay and dates', () => {
  it('under 8 counted hours is short', () => {
    expect(isShortDay(8 * 60 * MIN - 1, 1)).toBe(true);
    expect(isShortDay(8 * 60 * MIN, 1)).toBe(false);
    expect(isShortDay(8 * MIN, 60)).toBe(false);
  });

  it('previousDay and daysBetween cross months and years', () => {
    expect(previousDay('2026-11-01')).toBe('2026-10-31');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
    expect(daysBetween('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(daysBetween('2026-10-19', '2026-10-19')).toEqual(['2026-10-19']);
  });
});
