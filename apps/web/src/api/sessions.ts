import {
  DayInfoSchema,
  WorkSessionSchema,
  type DayInfo,
  type EndDayBody,
  type SessionStartBody,
  type WorkSession,
} from '@lk/shared';
import { apiPost } from './client';

/**
 * Idempotent: returns the open session if there already is one. A field worker sends the
 * location read at the press (Phase 15); everyone else sends no body.
 */
export const startSession = (body?: SessionStartBody): Promise<WorkSession> =>
  apiPost('/sessions/start', WorkSessionSchema, body);

/** Returns null when nothing was open. */
export const stopSession = (): Promise<WorkSession | null> =>
  apiPost('/sessions/stop', WorkSessionSchema.nullable());

/** "End day": stops work and marks today finished. Returns the day with today's total. */
export const endDay = (body?: EndDayBody): Promise<DayInfo> =>
  apiPost('/sessions/end-day', DayInfoSchema, body);
