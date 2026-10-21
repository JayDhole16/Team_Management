import { describe, expect, it } from 'vitest';
import { deriveDayStatus } from './day-status';

// 2026-10-21 15:30 IST
const NOW = new Date('2026-10-21T10:00:00.000Z');
const at = (iso: string) => new Date(iso);

describe('deriveDayStatus', () => {
  it('NOT_STARTED with no session today (yesterday does not count)', () => {
    expect(deriveDayStatus({ now: NOW, sessions: [], dayEndedAt: null })).toBe('NOT_STARTED');
    const yesterday = {
      startedAt: at('2026-10-20T04:00:00Z'),
      endedAt: at('2026-10-20T12:00:00Z'),
    };
    expect(deriveDayStatus({ now: NOW, sessions: [yesterday], dayEndedAt: null })).toBe(
      'NOT_STARTED',
    );
  });

  it('WORKING while a session is open, also one started yesterday', () => {
    const open = { startedAt: at('2026-10-20T17:00:00Z'), endedAt: null };
    expect(deriveDayStatus({ now: NOW, sessions: [open], dayEndedAt: null })).toBe('WORKING');
  });

  it('PAUSED after a break or a session that ended today', () => {
    const morning = { startedAt: at('2026-10-21T04:00:00Z'), endedAt: at('2026-10-21T07:00:00Z') };
    expect(deriveDayStatus({ now: NOW, sessions: [morning], dayEndedAt: null })).toBe('PAUSED');
    // A night session that ran past India midnight counts for today too.
    const night = { startedAt: at('2026-10-20T17:00:00Z'), endedAt: at('2026-10-20T19:00:00Z') };
    expect(deriveDayStatus({ now: NOW, sessions: [night], dayEndedAt: null })).toBe('PAUSED');
  });

  it('ENDED after End day, until the employee starts again', () => {
    const morning = { startedAt: at('2026-10-21T04:00:00Z'), endedAt: at('2026-10-21T09:00:00Z') };
    const endedAt = at('2026-10-21T09:00:00Z');
    expect(deriveDayStatus({ now: NOW, sessions: [morning], dayEndedAt: endedAt })).toBe('ENDED');
    // Ended while on break: the mark is later than the last session.
    expect(
      deriveDayStatus({ now: NOW, sessions: [morning], dayEndedAt: at('2026-10-21T09:30:00Z') }),
    ).toBe('ENDED');
    // Started again after ending: working, then on break.
    const again = { startedAt: at('2026-10-21T09:40:00Z'), endedAt: null };
    expect(deriveDayStatus({ now: NOW, sessions: [morning, again], dayEndedAt: endedAt })).toBe(
      'WORKING',
    );
    const againStopped = { ...again, endedAt: at('2026-10-21T09:50:00Z') };
    expect(
      deriveDayStatus({ now: NOW, sessions: [morning, againStopped], dayEndedAt: endedAt }),
    ).toBe('PAUSED');
  });
});
