import { DayInfoSchema, WorkSessionSchema, type DayInfo, type WorkSession } from '@lk/shared';
import { apiPost } from './client';

/** Idempotent: returns the open session if there already is one. */
export const startSession = (): Promise<WorkSession> =>
  apiPost('/sessions/start', WorkSessionSchema);

/** Returns null when nothing was open. */
export const stopSession = (): Promise<WorkSession | null> =>
  apiPost('/sessions/stop', WorkSessionSchema.nullable());

/** "End day": stops work and marks today finished. Returns the day with today's total. */
export const endDay = (): Promise<DayInfo> => apiPost('/sessions/end-day', DayInfoSchema);
