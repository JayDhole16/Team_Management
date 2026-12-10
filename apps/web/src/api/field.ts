import {
  FieldVisitsSchema,
  MyConsentSchema,
  MyFieldDaySchema,
  MyFieldPointSchema,
  type CheckInBody,
  type FieldVisits,
  type FieldVisitsQuery,
  type MyConsent,
  type MyFieldDay,
  type MyFieldPoint,
} from '@lk/shared';
import { apiGet, apiPost } from './client';
import { toQuery } from './query';

/** Phase 15: field workers' "Check in here" (the location is read just before). */
export const checkIn = (body: CheckInBody): Promise<MyFieldPoint> =>
  apiPost('/field/check-in', MyFieldPointSchema, body);

/** The field worker's own points today: times and place names, never coordinates. */
export const getMyFieldDay = (): Promise<MyFieldDay> => apiGet('/field/today', MyFieldDaySchema);

/** Owner only: one field worker's points and km for a month. */
export const getFieldVisits = (query: FieldVisitsQuery): Promise<FieldVisits> =>
  apiGet(`/field/visits${toQuery(query)}`, FieldVisitsSchema);

/** The current consent text and whether this employee accepted it (field workers, website). */
export const getMyConsent = (): Promise<MyConsent> => apiGet('/me/consent', MyConsentSchema);

export const acceptMyConsent = (version: string): Promise<MyConsent> =>
  apiPost('/me/consent', MyConsentSchema, { version, accepted: true });
