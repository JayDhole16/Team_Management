import { dayPlanFor } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { istDayRange } from './hours';
import {
  atWorkMs,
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

describe('atWorkMs (the 9-hour clock, decided 2026-12-11)', () => {
  const span = (from: string, to: string | null) => ({
    startedAt: ist(from),
    endedAt: to ? ist(to) : null,
  });
  const hours = (ms: number) => ms / (60 * MIN);

  it('a normal day: working and breaks from the first Start day', () => {
    const spans = [span('09:00', '13:00'), span('13:00', '13:30'), span('13:30', null)];
    expect(hours(atWorkMs(spans, ist('09:00'), ist('18:00')))).toBe(9);
  });

  it('End day pauses it: the gap until Start work again does not count', () => {
    // 09:00 to 17:30, End day; Start work again at 21:00.
    const spans = [span('09:00', '17:30'), span('21:00', null)];
    expect(hours(atWorkMs(spans, ist('09:00'), ist('21:15')))).toBe(8.75);
    expect(hours(atWorkMs(spans, ist('09:00'), ist('21:30')))).toBe(9);
  });

  it('a running break counts up to now; overlaps count once', () => {
    const spans = [span('09:00', '12:00'), span('12:00', null), span('11:30', '12:30')];
    expect(hours(atWorkMs(spans, ist('09:00'), ist('13:00')))).toBe(4);
  });

  it('nothing before the first Start day (a session from yesterday) or after now', () => {
    const night = { startedAt: ist('22:00', '2026-10-18'), endedAt: ist('00:30') };
    expect(hours(atWorkMs([night, span('09:00', null)], ist('09:00'), ist('10:00')))).toBe(1);
    expect(atWorkMs([], ist('09:00'), ist('10:00'))).toBe(0);
  });
});

describe('dueDayChecks', () => {
  const base = {
    status: 'WORKING' as const,
    countedMs: 7 * 60 * MIN,
    atWorkMs: 8 * 60 * MIN,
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

  it('9 hours at work, while the day is not ended, once', () => {
    const nine = 9 * 60 * MIN;
    expect(dueDayChecks({ ...base, atWorkMs: nine - MIN }).overNine).toBe(false);
    expect(dueDayChecks({ ...base, atWorkMs: nine }).overNine).toBe(true);
    // On a break still counts (the day is not ended).
    expect(dueDayChecks({ ...base, atWorkMs: nine, status: 'PAUSED' }).overNine).toBe(true);
    expect(dueDayChecks({ ...base, atWorkMs: nine, status: 'ENDED' }).overNine).toBe(false);
    expect(dueDayChecks({ ...base, atWorkMs: nine, status: 'NOT_STARTED' }).overNine).toBe(false);
    expect(dueDayChecks({ ...base, atWorkMs: nine, overNineAt: ist('18:00') }).overNine).toBe(
      false,
    );
  });

  it('follows the test scale', () => {
    const scaled = { ...base, scale: 60, atWorkMs: 9 * MIN };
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

describe('part time (2026-12-15)', () => {
  // 4h 30m a day with 1 Lunch and 2 Tea breaks: 1 hour of breaks, a day past 5h 30m.
  const part = dayPlanFor({
    employmentType: 'PART_TIME',
    dayMinutes: 270,
    lunchBreaks: 1,
    teaBreaks: 2,
  });
  const now = ist('16:00');

  it('offers only the breaks the owner gave, within their minutes', () => {
    const teaOnly = dayPlanFor({
      employmentType: 'PART_TIME',
      dayMinutes: 240,
      lunchBreaks: 0,
      teaBreaks: 1,
    });
    const s = breakSummary([], RANGE, now, 1, teaOnly);
    expect(s.choices).toEqual(['TEA']);
    expect(s.leftMs).toBe(15 * MIN);
    const after = breakSummary([brk('TEA', '12:00', '12:15')], RANGE, now, 1, teaOnly);
    expect(after.choices).toEqual([]);
    expect(after.breaksOver).toBe(true);
  });

  it('two Lunch breaks when the owner gives two', () => {
    const twoLunches = dayPlanFor({
      employmentType: 'PART_TIME',
      dayMinutes: 420,
      lunchBreaks: 2,
      teaBreaks: 0,
    });
    const s = breakSummary([brk('LUNCH', '12:00', '12:30')], RANGE, now, 1, twoLunches);
    expect(s.choices).toEqual(['LUNCH']);
    expect(s.leftMs).toBe(30 * MIN);
  });

  it('no breaks: the breaks are over from the start', () => {
    const none = dayPlanFor({
      employmentType: 'PART_TIME',
      dayMinutes: 180,
      lunchBreaks: 0,
      teaBreaks: 0,
    });
    const s = breakSummary([], RANGE, now, 1, none);
    expect(s.choices).toEqual([]);
    expect(s.leftMs).toBe(0);
    expect(s.breaksOver).toBe(true);
  });

  it('their hours are done at their target; the day is past at target + 1 hour', () => {
    const base = {
      status: 'WORKING' as const,
      countedMs: 270 * MIN - 1,
      atWorkMs: 330 * MIN - 1,
      eightHoursAt: null,
      overNineAt: null,
      scale: 1,
      plan: part,
    };
    expect(dueDayChecks(base)).toEqual({ eightHours: false, overNine: false });
    expect(dueDayChecks({ ...base, countedMs: 270 * MIN, atWorkMs: 330 * MIN })).toEqual({
      eightHours: true,
      overNine: true,
    });
  });

  it('a short day is under their own hours', () => {
    expect(isShortDay(270 * MIN - 1, 1, part)).toBe(true);
    expect(isShortDay(270 * MIN, 1, part)).toBe(false);
    expect(isShortDay(5 * 60 * MIN, 1, part)).toBe(false);
  });
});
