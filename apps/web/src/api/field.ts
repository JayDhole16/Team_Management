import {
  FieldVisitsSchema,
  FieldWorkerOptionSchema,
  MyConsentSchema,
  MyFieldDaySchema,
  MyFieldPointSchema,
  MyTravelSchema,
  TrackResultSchema,
  type CheckInBody,
  type FieldVisits,
  type FieldVisitsQuery,
  type FieldWorkerOption,
  type MyConsent,
  type MyFieldDay,
  type MyFieldPoint,
  type MyTravel,
  type TrackPoint,
  type TrackResult,
} from '@lk/shared';
import { z } from 'zod';
import { apiGet, apiPost } from './client';
import { toQuery } from './query';

/** Phase 15: field workers' "Check in here" (the location is read just before). */
export const checkIn = (body: CheckInBody): Promise<MyFieldPoint> =>
  apiPost('/field/check-in', MyFieldPointSchema, body);

/** The field worker's own points today: times and place names, never coordinates. */
export const getMyFieldDay = (): Promise<MyFieldDay> => apiGet('/field/today', MyFieldDaySchema);

/** Points measured while working (2026-12-11); answers with today's km so far. */
export const sendTrack = (points: TrackPoint[]): Promise<TrackResult> =>
  apiPost('/field/track', TrackResultSchema, { points });

/** The field worker's own km per day of a month, check-ins and route links. */
export const getMyTravel = (month: string): Promise<MyTravel> =>
  apiGet(`/me/field/travel${toQuery({ month })}`, MyTravelSchema);

/** A sub-admin's field workers (the Field visits picker). */
export const getTeamFieldWorkers = (): Promise<FieldWorkerOption[]> =>
  apiGet('/team/field-workers', z.array(FieldWorkerOptionSchema));

/** The owner, or a sub-admin for their departments: one field worker's points and km a month. */
export const getFieldVisits = (query: FieldVisitsQuery): Promise<FieldVisits> =>
  apiGet(`/field/visits${toQuery(query)}`, FieldVisitsSchema);

/** The current consent text and whether this employee accepted it (field workers, website). */
export const getMyConsent = (): Promise<MyConsent> => apiGet('/me/consent', MyConsentSchema);

export const acceptMyConsent = (version: string): Promise<MyConsent> =>
  apiPost('/me/consent', MyConsentSchema, { version, accepted: true });
