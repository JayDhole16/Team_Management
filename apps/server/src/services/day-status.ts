// "Start day" / "End day" (decided with the user 2026-10-21). Pure, so every rule has a test.
import type { DayStatus } from '@lk/shared';
import { istDateString } from '../lib/clock';

export interface DayStatusInput {
  now: Date;
  /** The employee's sessions that may touch today (any extra older ones are ignored). */
  sessions: readonly { startedAt: Date; endedAt: Date | null }[];
  /** When the employee pressed End day today, if they did. */
  dayEndedAt: Date | null;
}

/**
 * - WORKING: a session is open.
 * - ENDED: End day was pressed today and no session started after it.
 * - PAUSED: some work today (a session that started or ended today), not running now.
 * - NOT_STARTED: no work today yet. Nothing starts by itself (no auto-start at login).
 */
export function deriveDayStatus(input: DayStatusInput): DayStatus {
  const { now, sessions, dayEndedAt } = input;
  if (sessions.some((s) => s.endedAt === null)) return 'WORKING';
  if (dayEndedAt && sessions.every((s) => s.startedAt <= dayEndedAt)) return 'ENDED';
  const today = istDateString(now);
  const workedToday = sessions.some(
    (s) =>
      istDateString(s.startedAt) === today ||
      (s.endedAt !== null && istDateString(s.endedAt) === today),
  );
  return workedToday ? 'PAUSED' : 'NOT_STARTED';
}
