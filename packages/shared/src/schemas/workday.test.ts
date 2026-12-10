import { describe, expect, it } from 'vitest';
import { AgentConfigSchema } from './agent';
import { alertGoesToTeam, AlertKindSchema, describeAlert } from './alerts';
import { HeartbeatResultSchema } from './sessions';
import {
  breakLabel,
  BreakRequestBodySchema,
  formatMinutes,
  HolidayAddResultSchema,
  HolidayBodySchema,
  PaidLeaveRangeBodySchema,
  StopSessionBodySchema,
  workdayAlertText,
  workdayNoticeText,
} from './workday';

describe('Phase 16 schemas', () => {
  it('Stop takes an optional break choice, nothing else', () => {
    expect(StopSessionBodySchema.parse({})).toEqual({});
    expect(StopSessionBodySchema.parse({ breakKind: 'LUNCH' }).breakKind).toBe('LUNCH');
    expect(StopSessionBodySchema.parse({ breakKind: 'EXTRA' }).breakKind).toBe('EXTRA');
    // UNSPECIFIED is only what an older agent's empty Stop becomes; it cannot be sent.
    expect(StopSessionBodySchema.safeParse({ breakKind: 'UNSPECIFIED' }).success).toBe(false);
    expect(StopSessionBodySchema.safeParse({ breakKind: 'WHOLE_HOUR' }).success).toBe(false);
    expect(StopSessionBodySchema.safeParse({ minutes: 10 }).success).toBe(false);
  });

  it('Stop AWAY (quit or sign-out) may say why; the reason needs AWAY', () => {
    expect(StopSessionBodySchema.parse({ breakKind: 'AWAY' })).toEqual({ breakKind: 'AWAY' });
    expect(
      StopSessionBodySchema.parse({ breakKind: 'AWAY', awayReason: 'SIGN_OUT' }).awayReason,
    ).toBe('SIGN_OUT');
    expect(StopSessionBodySchema.safeParse({ awayReason: 'QUIT' }).success).toBe(false);
    expect(StopSessionBodySchema.safeParse({ breakKind: 'TEA', awayReason: 'QUIT' }).success).toBe(
      false,
    );
    // The server alone decides that the agent went silent.
    expect(
      StopSessionBodySchema.safeParse({ breakKind: 'AWAY', awayReason: 'AGENT_SILENT' }).success,
    ).toBe(false);
  });

  it('break labels say why a break started without a choice', () => {
    expect(breakLabel('TEA')).toBe('Tea break');
    expect(breakLabel('TEA', 'QUIT')).toBe('Tea break (agent closed)');
    expect(breakLabel('AWAY', 'SIGN_OUT')).toBe('Away (signed out)');
    expect(breakLabel('AWAY', 'AGENT_SILENT')).toBe('Away (agent offline)');
  });

  it('adding a holiday says how many paid-leave days it replaced', () => {
    const ok = {
      id: '0b6b4f4e-6a2e-4c1e-9a3b-2f1d5c7e8a90',
      day: '2026-11-08',
      name: 'Diwali',
      paidLeaveRemoved: 2,
    };
    expect(HolidayAddResultSchema.parse(ok).paidLeaveRemoved).toBe(2);
    expect(HolidayAddResultSchema.safeParse({ ...ok, paidLeaveRemoved: -1 }).success).toBe(false);
  });

  it('an extra break is 5 to 60 whole minutes', () => {
    expect(BreakRequestBodySchema.safeParse({ minutes: 5 }).success).toBe(true);
    expect(BreakRequestBodySchema.safeParse({ minutes: 60 }).success).toBe(true);
    expect(BreakRequestBodySchema.safeParse({ minutes: 4 }).success).toBe(false);
    expect(BreakRequestBodySchema.safeParse({ minutes: 61 }).success).toBe(false);
    expect(BreakRequestBodySchema.safeParse({ minutes: 10.5 }).success).toBe(false);
  });

  it('holidays need a real date and a name without hidden characters', () => {
    expect(HolidayBodySchema.safeParse({ day: '2026-11-08', name: ' Diwali ' }).data?.name).toBe(
      'Diwali',
    );
    expect(HolidayBodySchema.safeParse({ day: '2026-02-30', name: 'X' }).success).toBe(false);
    expect(HolidayBodySchema.safeParse({ day: '2026-11-08', name: 'a‮b' }).success).toBe(false);
  });

  it('a paid-leave range runs forward and at most 62 days', () => {
    expect(
      PaidLeaveRangeBodySchema.safeParse({ from: '2026-11-02', to: '2026-11-02' }).success,
    ).toBe(true);
    expect(
      PaidLeaveRangeBodySchema.safeParse({ from: '2026-11-03', to: '2026-11-02' }).success,
    ).toBe(false);
    expect(
      PaidLeaveRangeBodySchema.safeParse({ from: '2026-11-01', to: '2027-01-01' }).success,
    ).toBe(true); // 62 days
    expect(
      PaidLeaveRangeBodySchema.safeParse({ from: '2026-11-01', to: '2027-01-02' }).success,
    ).toBe(false);
  });

  it('an older server sends no workday: read as null', () => {
    const result = HeartbeatResultSchema.parse({
      accepted: 1,
      ignored: 0,
      session: null,
      configRev: 'r1',
    });
    expect(result.workday).toBeNull();
    expect(AgentConfigSchema.shape.workday.parse(undefined)).toBeNull();
  });

  it('describes working-day alerts in plain words', () => {
    expect(AlertKindSchema.options).toContain('WORKDAY');
    const base = {
      kind: 'WORKDAY' as const,
      employeeName: 'Rahul',
      idleReason: null,
      message: null,
    };
    expect(describeAlert({ ...base, workdayKind: 'BREAK_REQUEST', workdayMinutes: 20 })).toBe(
      'Rahul: asks for an extra break (20 min)',
    );
    expect(describeAlert({ ...base, workdayKind: 'DAY_SHORT', workdayMinutes: 400 })).toBe(
      'Rahul: day ended short: 6h 40m worked (under 8h)',
    );
    expect(describeAlert({ ...base, workdayKind: 'BREAK_OVERRUN', workdayMinutes: 15 })).toContain(
      '15 min break',
    );
    expect(describeAlert({ ...base, workdayKind: 'DAY_OVER_9H', workdayMinutes: 480 })).toContain(
      'more than 9 hours',
    );
    expect(describeAlert({ ...base, workdayKind: 'BREAK_UNAPPROVED', workdayMinutes: 15 })).toBe(
      'Rahul: left work with no breaks left, without your approval (counted as a 15 min break)',
    );
    expect(describeAlert({ ...base, workdayKind: 'NOPE' })).toBe('Rahul: working hours alert');
    expect(workdayAlertText('DAY_SHORT', null)).toContain('less than 8h');
  });

  it('extra-break requests go to the owner only; the other working-day alerts to the team too', () => {
    expect(alertGoesToTeam({ kind: 'WORKDAY', workdayKind: 'BREAK_REQUEST' })).toBe(false);
    for (const kind of ['BREAK_OVERRUN', 'DAY_SHORT', 'DAY_OVER_9H', 'BREAK_UNAPPROVED']) {
      expect(alertGoesToTeam({ kind: 'WORKDAY', workdayKind: kind })).toBe(true);
    }
    expect(alertGoesToTeam({ kind: 'IDLE' })).toBe(true);
    expect(alertGoesToTeam({ kind: 'TAMPER' })).toBe(true);
    expect(alertGoesToTeam({ kind: 'SECURITY' })).toBe(false);
  });

  it('notice texts and minutes', () => {
    expect(workdayNoticeText({ kind: 'EIGHT_HOURS', minutes: null }).title).toBe(
      'Your 8 hours are done',
    );
    expect(workdayNoticeText({ kind: 'BREAK_APPROVED', minutes: 20 }).body).toContain('20 min');
    expect(formatMinutes(0)).toBe('0m');
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(125)).toBe('2h 5m');
  });
});
