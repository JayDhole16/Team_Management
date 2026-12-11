import { z } from 'zod';
import { DateOnlySchema, IdSchema, safeText } from './common';
import { MonthSchema } from './reports';

/**
 * Phase 15: field workers. The website records the location at Start day, "Check in here" and
 * End day; since 2026-12-11 (consent v7) also as TRACK points while the worker is working with
 * My Day open (never in the background, paused on breaks). Coordinates are read by the owner and
 * by the sub-admin of the worker's department; the worker sees their own km and route link.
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

/**
 * km rules (decided with the user 2026-12-10, used for travelling allowance in Phase 17): a
 * point less accurate than this (metres) is not used; a trip faster than this (km/h) is not
 * counted. No daily cap. Days split at midnight (IST); a trip across midnight inside one work
 * session counts on the new day.
 */
export const KM_MAX_ACCURACY_M = 750;
export const KM_MAX_SPEED_KMH = 150;
/** A tracked point less accurate than this (metres) is not used: GPS jitter would add km. */
export const KM_TRACK_MAX_ACCURACY_M = 100;

/**
 * Route tracking while working (decided 2026-12-11). The phone sends a fix after moving at least
 * TRACK_MIN_DISTANCE_M (and at least its accuracy) and at most one every TRACK_MIN_INTERVAL_SEC,
 * in batches every TRACK_SEND_EVERY_SEC.
 */
export const TRACK_MIN_DISTANCE_M = 50;
export const TRACK_MIN_INTERVAL_SEC = 10;
export const TRACK_SEND_EVERY_SEC = 30;
/** Points in one request, and tracked points kept a day (later ones are dropped). */
export const TRACK_BATCH_MAX = 60;
export const TRACK_MAX_PER_DAY = 3000;
/** A queued point older than this, or later than the server clock plus the skew, is dropped. */
export const TRACK_MAX_AGE_SEC = 2 * 60 * 60;
export const TRACK_MAX_SKEW_SEC = 60;

/** Why a located point adds no km: too inaccurate, or the trip to it was impossibly fast. */
export const KmNoteSchema = z.enum(['LOW_ACCURACY', 'TOO_FAST']);
export type KmNote = z.infer<typeof KmNoteSchema>;

export const FieldPointKindSchema = z.enum(['START', 'CHECK_IN', 'END', 'TRACK']);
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

/** A route link is always a Google Maps URL (it becomes an `href` in the page). */
const GoogleMapsUrlSchema = z
  .string()
  .refine((u) => u.startsWith('https://www.google.com/maps/'), 'not a Google Maps link');

/** POST /field/track: points the phone measured while the worker was working. */
export const TrackPointSchema = z
  .object({
    at: z.iso.datetime(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().min(0).max(100_000),
  })
  .strict();
export type TrackPoint = z.infer<typeof TrackPointSchema>;

export const TrackBodySchema = z
  .object({ points: z.array(TrackPointSchema).min(1).max(TRACK_BATCH_MAX) })
  .strict();
export type TrackBody = z.infer<typeof TrackBodySchema>;

export const TrackResultSchema = z.object({
  /** Points kept (the others were outside a work session, duplicates, too old or over the cap). */
  stored: z.number().int().min(0),
  /** Today's km so far, rounded to 0.1. */
  todayKm: z.number().min(0),
});
export type TrackResult = z.infer<typeof TrackResultSchema>;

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

export const MyFieldDaySchema = z.object({
  /** Start day, check-ins and End day (tracked points are not listed). */
  points: z.array(MyFieldPointSchema),
  /** Today's km so far, rounded to 0.1. */
  km: z.number().min(0),
});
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
  /** Set when this located point adds no km (see KM_MAX_ACCURACY_M, KM_MAX_SPEED_KMH). */
  kmNote: KmNoteSchema.nullable(),
});
export type FieldPoint = z.infer<typeof FieldPointSchema>;

export const FieldVisitDaySchema = z.object({
  date: DateOnlySchema,
  /**
   * Straight-line km of the day's trips between consecutive usable points, rounded to 0.1
   * (the km rules above).
   */
  km: z.number().min(0),
  /** Start day, check-ins and End day (tracked points are only counted). */
  points: z.array(FieldPointSchema),
  /** Points tracked while working that day (2026-12-11). */
  trackedPoints: z.number().int().min(0),
  /** A Google Maps link through up to 10 places of the day's route; null with fewer than 2. */
  routeUrl: GoogleMapsUrlSchema.nullable(),
});
export type FieldVisitDay = z.infer<typeof FieldVisitDaySchema>;

export const FieldVisitsQuerySchema = z
  .object({
    userId: IdSchema,
    month: MonthSchema,
  })
  .strict();
export type FieldVisitsQuery = z.infer<typeof FieldVisitsQuerySchema>;

/** GET /me/field/travel?month: a field worker's own km per day, check-ins and route links. */
export const MyTravelQuerySchema = z.object({ month: MonthSchema }).strict();
export type MyTravelQuery = z.infer<typeof MyTravelQuerySchema>;

export const MyTravelDaySchema = z.object({
  date: DateOnlySchema,
  km: z.number().min(0),
  checkIns: z.array(z.object({ at: z.iso.datetime(), placeName: z.string().nullable() })),
  /** A Google Maps link through up to 10 places of the day's route; null with fewer than 2. */
  routeUrl: GoogleMapsUrlSchema.nullable(),
});
export type MyTravelDay = z.infer<typeof MyTravelDaySchema>;

export const MyTravelSchema = z.object({
  month: MonthSchema,
  totalKm: z.number().min(0),
  /** Days with points, newest first. */
  days: z.array(MyTravelDaySchema),
});
export type MyTravel = z.infer<typeof MyTravelSchema>;

/** GET /team/field-workers: a sub-admin's field workers (for the Field visits picker). */
export const FieldWorkerOptionSchema = z.object({ id: IdSchema, name: z.string() });
export type FieldWorkerOption = z.infer<typeof FieldWorkerOptionSchema>;

/** GET /field/visits (owner, or the sub-admin of the worker's department). Newest day first. */
export const FieldVisitsSchema = z.object({
  userId: IdSchema,
  month: MonthSchema,
  totalKm: z.number().min(0),
  days: z.array(FieldVisitDaySchema),
});
export type FieldVisits = z.infer<typeof FieldVisitsSchema>;
