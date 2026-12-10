import {
  DayInfoSchema,
  SessionCurrentSchema,
  WorkSessionSchema,
  type DayInfo,
  type EndDayBody,
  type SessionCurrent,
  type SessionStartBody,
  type StopSessionBody,
  type WorkSession,
} from '@lk/shared';
import { apiGet, apiPost } from './client';

/** The open session, if any. */
export const fetchCurrentSession = (): Promise<SessionCurrent> =>
  apiGet('/sessions/current', SessionCurrentSchema);

/**
 * Idempotent: returns the open session if there already is one. A field worker sends the
 * location read at the press (Phase 15); everyone else sends no body.
 */
export const startSession = (body?: SessionStartBody): Promise<WorkSession> =>
  apiPost('/sessions/start', WorkSessionSchema, body);

/**
 * Returns null when nothing was open. Phase 16: Office and Field workers send the break they
 * picked (LUNCH, TEA, or EXTRA for a break the owner approved); freelancers send nothing.
 */
export const stopSession = (body?: StopSessionBody): Promise<WorkSession | null> =>
  apiPost('/sessions/stop', WorkSessionSchema.nullable(), body);

/** "End day": stops work and marks today finished. Returns the day with today's total. */
export const endDay = (body?: EndDayBody): Promise<DayInfo> =>
  apiPost('/sessions/end-day', DayInfoSchema, body);
