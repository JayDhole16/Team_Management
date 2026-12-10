import { z } from 'zod';
import { DateOnlySchema, IdSchema, safeText } from './common';
import { MonthSchema } from './reports';

/**
 * Phase 15: field workers. The website records the location only at Start day, "Check in here"
 * and End day, never in the background. Only the owner reads coordinates.
 */

/** Points older than this are deleted by the hourly clean-up. */
export const FIELD_POINT_RETENTION_MONTHS = 13;

/** "Check in here": at most one a minute and 50 a day per field worker. */
export const CHECK_IN_MIN_INTERVAL_SEC = 60;
export const CHECK_IN_MAX_PER_DAY = 50;
/**
 * Start day and End day points a day (5 rounds of End day and "Start work again"). Later ones
 * still start and end the day; they only store no point, so a day's points stay bounded.
 */
export const FIELD_START_END_MAX_PER_DAY = 10;

export const FieldPointKindSchema = z.enum(['START', 'CHECK_IN', 'END']);
export type FieldPointKind = z.infer<typeof FieldPointKindSchema>;

/**
 * OK: the phone gave a position. DENIED / UNAVAILABLE / TIMEOUT: the browser's answer, the day
 * still counts. NOT_SENT: the request carried no location at all (e.g. an old page).
 */
export const FieldLocationStatusSchema = z.enum([
  'OK',
  'DENIED',
  'UNAVAILABLE',
  'TIMEOUT',
  'NOT_SENT',
]);
export type FieldLocationStatus = z.infer<typeof FieldLocationStatusSchema>;

/** What the phone sends: a position, or why there is none. */
export const FieldLocationSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('OK'),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      /** Metres, as the browser reports it. */
      accuracyM: z.number().min(0).max(100_000),
    })
    .strict(),
  z.object({ status: z.enum(['DENIED', 'UNAVAILABLE', 'TIMEOUT']) }).strict(),
]);
export type FieldLocation = z.infer<typeof FieldLocationSchema>;

/** POST /sessions/start and /sessions/end-day: a field worker's page sends the location. */
export const SessionStartBodySchema = z
  .object({ location: FieldLocationSchema.optional() })
  .strict();
export type SessionStartBody = z.infer<typeof SessionStartBodySchema>;

export const EndDayBodySchema = SessionStartBodySchema;
export type EndDayBody = SessionStartBody;

export const PLACE_NAME_MAX = 80;

export const CheckInBodySchema = z
  .object({
    location: FieldLocationSchema,
    /** Optional, e.g. "Sharma Traders". */
    placeName: safeText(1, PLACE_NAME_MAX).optional(),
  })
  .strict();
export type CheckInBody = z.infer<typeof CheckInBodySchema>;

/** What the field worker sees of their own day: times and place names, never coordinates. */
export const MyFieldPointSchema = z.object({
  id: IdSchema,
  kind: FieldPointKindSchema,
  at: z.iso.datetime(),
  placeName: z.string().nullable(),
  /** True when a position was saved. */
  located: z.boolean(),
});
export type MyFieldPoint = z.infer<typeof MyFieldPointSchema>;

export const MyFieldDaySchema = z.object({ points: z.array(MyFieldPointSchema) });
export type MyFieldDay = z.infer<typeof MyFieldDaySchema>;

/** The owner's view of one point. */
export const FieldPointSchema = z.object({
  id: IdSchema,
  kind: FieldPointKindSchema,
  at: z.iso.datetime(),
  status: FieldLocationStatusSchema,
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  accuracyM: z.number().nullable(),
  placeName: z.string().nullable(),
});
export type FieldPoint = z.infer<typeof FieldPointSchema>;

export const FieldVisitDaySchema = z.object({
  date: DateOnlySchema,
  /** Straight-line km between consecutive located points of the day, rounded to 0.1. */
  km: z.number().min(0),
  points: z.array(FieldPointSchema),
});
export type FieldVisitDay = z.infer<typeof FieldVisitDaySchema>;

export const FieldVisitsQuerySchema = z
  .object({
    userId: IdSchema,
    month: MonthSchema,
  })
  .strict();
export type FieldVisitsQuery = z.infer<typeof FieldVisitsQuerySchema>;

/** GET /field/visits (owner only). Days with points, newest first. */
export const FieldVisitsSchema = z.object({
  userId: IdSchema,
  month: MonthSchema,
  totalKm: z.number().min(0),
  days: z.array(FieldVisitDaySchema),
});
export type FieldVisits = z.infer<typeof FieldVisitsSchema>;
