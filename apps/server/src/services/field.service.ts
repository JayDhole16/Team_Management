// Phase 15: field workers. Location only at Start day, "Check in here" and End day (never in
// the background); coordinates only for the owner; kept FIELD_POINT_RETENTION_MONTHS; never
// logged (only ids and counts are).
import {
  CHECK_IN_MAX_PER_DAY,
  CHECK_IN_MIN_INTERVAL_SEC,
  CONSENT_TEXT,
  CONSENT_VERSION,
  consentAtLeast,
  FIELD_POINT_RETENTION_MONTHS,
  FIELD_START_END_MAX_PER_DAY,
  LOCATION_MIN_CONSENT,
  type CheckInBody,
  type ConsentAcceptBody,
  type FieldLocation,
  type FieldPointKind,
  type FieldVisits,
  type FieldVisitsQuery,
  type MyConsent,
  type MyFieldDay,
  type MyFieldPoint,
} from '@lk/shared';
import type { FieldPoint, User } from '../generated/prisma/client';
import { istDateString, monthsBefore } from '../lib/clock';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import type { Repos } from '../repositories';
import type { ServiceContext } from './context';
import { deriveDayStatus } from './day-status';
import { kmPerDay, roundKm } from './field-distance';
import { istDayRange, istMonthRange } from './hours';

/** A field worker has no desktop agent: sign-in, heartbeats and idle events are refused. */
export const fieldWorkerNoAgent = () =>
  new AppError(
    403,
    'AGENT_FIELD_ACCOUNT',
    'Field workers use the Leaders Key website on their phone, not the desktop agent.',
  );

export const notFieldWorker = () =>
  new AppError(403, 'NOT_FIELD_WORKER', 'Only field workers check in from the website.');

/** A request with a location from someone who is not a field worker: nothing is stored. */
export const locationNotAllowed = () =>
  badRequest('Location is recorded only for field workers.', 'LOCATION_NOT_ALLOWED');

export const consentRequired = () =>
  conflict(
    'Please read and accept the updated terms (consent) before you start your day.',
    'CONSENT_REQUIRED',
  );

/** True when this employee accepted a consent version that covers location (v6 or later). */
export async function hasLocationConsent(repos: Repos, userId: string): Promise<boolean> {
  const versions = await repos.consent.versionsOf(userId);
  return versions.some((v) => consentAtLeast(v, LOCATION_MIN_CONSENT));
}

/**
 * Stores one point. Call inside the transaction of the action it belongs to (start, check-in,
 * End day). `location` undefined: the request carried none (NOT_SENT).
 */
export async function recordFieldPoint(
  repos: Repos,
  input: {
    userId: string;
    sessionId: string | null;
    kind: FieldPointKind;
    location: FieldLocation | undefined;
    placeName?: string | undefined;
    at: Date;
  },
): Promise<FieldPoint> {
  const { location } = input;
  const ok = location?.status === 'OK' ? location : null;
  return repos.fieldPoints.create({
    userId: input.userId,
    sessionId: input.sessionId,
    kind: input.kind,
    at: input.at,
    day: istDateString(input.at),
    locationStatus: location ? location.status : 'NOT_SENT',
    lat: ok ? ok.lat : null,
    lng: ok ? ok.lng : null,
    accuracyM: ok ? ok.accuracyM : null,
    placeName: input.placeName ?? null,
  });
}

/**
 * A Start day or End day point, unless the day already has FIELD_START_END_MAX_PER_DAY of them
 * (then the day still starts or ends, only without a point). Inside the transaction, after
 * `sessions.lockUser`.
 */
export async function recordStartEndPoint(
  repos: Repos,
  input: {
    userId: string;
    sessionId: string | null;
    kind: 'START' | 'END';
    location: FieldLocation | undefined;
    at: Date;
  },
): Promise<FieldPoint | null> {
  const count = await repos.fieldPoints.countStartEndForDay(input.userId, istDateString(input.at));
  if (count >= FIELD_START_END_MAX_PER_DAY) return null;
  return recordFieldPoint(repos, input);
}

/**
 * The employee as stored now, read inside the transaction after `sessions.lockUser`: the owner's
 * work-type change takes the same lock, so a start, End day or check-in in flight decides on
 * the work type the change left (not the one read when the request was signed in).
 */
export async function lockedWorkType(repos: Repos, user: User): Promise<User['workType']> {
  const fresh = await repos.users.findById(user.id);
  return fresh?.workType ?? user.workType;
}

/** The day state inside a transaction (after `sessions.lockUser`). */
export async function dayStatusIn(repos: Repos, userId: string, now: Date) {
  const today = istDateString(now);
  const range = istDayRange(today);
  const sessions = await repos.sessions.listOverlapping(userId, range.start, range.end);
  const mark = await repos.dayEnds.findForDay(userId, today);
  return deriveDayStatus({ now, sessions, dayEndedAt: mark?.endedAt ?? null });
}

/**
 * "Check in here": while the day is started and not ended (working or on a break), at most one
 * a minute and CHECK_IN_MAX_PER_DAY a day.
 */
export async function checkIn(
  ctx: ServiceContext,
  user: User,
  body: CheckInBody,
): Promise<MyFieldPoint> {
  if (user.workType !== 'FIELD') throw notFieldWorker();
  if (!(await hasLocationConsent(ctx.data.repos, user.id))) throw consentRequired();
  const now = ctx.clock();
  const point = await ctx.data.transaction(async (repos) => {
    await repos.sessions.lockUser(user.id);
    if ((await lockedWorkType(repos, user)) !== 'FIELD') throw notFieldWorker();
    const status = await dayStatusIn(repos, user.id, now);
    if (status !== 'WORKING' && status !== 'PAUSED') {
      throw conflict(
        'Start your day first. Check-ins are for the time between Start day and End day.',
        'DAY_NOT_ACTIVE',
      );
    }
    const today = await repos.fieldPoints.listCheckInsForDay(user.id, istDateString(now));
    const last = today[0];
    if (
      today.length >= CHECK_IN_MAX_PER_DAY ||
      (last && now.getTime() - last.at.getTime() < CHECK_IN_MIN_INTERVAL_SEC * 1000)
    ) {
      throw new AppError(
        429,
        'CHECK_IN_TOO_SOON',
        today.length >= CHECK_IN_MAX_PER_DAY
          ? 'You have checked in too many times today.'
          : 'You just checked in. Wait a minute before checking in again.',
      );
    }
    const open = await repos.sessions.findOpen(user.id);
    return recordFieldPoint(repos, {
      userId: user.id,
      sessionId: open?.id ?? null,
      kind: 'CHECK_IN',
      location: body.location,
      placeName: body.placeName,
      at: now,
    });
  });
  return toMyFieldPoint(point);
}

function toMyFieldPoint(point: FieldPoint): MyFieldPoint {
  return {
    id: point.id,
    kind: point.kind,
    at: point.at.toISOString(),
    placeName: point.placeName,
    located: point.locationStatus === 'OK',
  };
}

/** The field worker's own points today: times and place names, never coordinates. */
export async function myFieldDay(ctx: ServiceContext, user: User): Promise<MyFieldDay> {
  if (user.workType !== 'FIELD') throw notFieldWorker();
  const today = istDateString(ctx.clock());
  const points = await ctx.data.repos.fieldPoints.listForUserDays(user.id, today, today);
  return { points: points.map(toMyFieldPoint) };
}

/**
 * km per IST day of a month with the km rules (field-distance.ts), oldest first. The Field visits
 * page and the Phase 17 travelling allowance both use it, so they always show the same km.
 */
export async function monthKmDays(repos: Repos, userId: string, month: string) {
  const range = istMonthRange(month);
  const first = istDateString(range.start);
  const last = istDateString(new Date(range.end.getTime() - 1));
  // From the day before: a trip across midnight into the 1st (one work session) counts on it.
  const dayBefore = istDateString(new Date(range.start.getTime() - 1));
  const points = await repos.fieldPoints.listForUserDays(userId, dayBefore, last);
  return kmPerDay(points).filter((d) => d.date >= first);
}

/** Owner only (enforced by the route): one employee's visits and km per day in a month. */
export async function fieldVisits(
  ctx: ServiceContext,
  query: FieldVisitsQuery,
): Promise<FieldVisits> {
  const user = await ctx.data.repos.users.findById(query.userId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Employee');
  const days = (await monthKmDays(ctx.data.repos, user.id, query.month)).reverse();
  return {
    userId: user.id,
    month: query.month,
    totalKm: roundKm(days.reduce((sum, d) => sum + d.km, 0)),
    days: days.map((d) => ({
      date: d.date,
      km: d.km,
      points: d.points.map((p) => ({
        id: p.id,
        kind: p.kind,
        at: p.at.toISOString(),
        status: p.locationStatus,
        lat: p.lat,
        lng: p.lng,
        accuracyM: p.accuracyM,
        placeName: p.placeName,
        kmNote: p.kmNote,
      })),
    })),
  };
}

/**
 * Hourly clean-up: points of IST days more than FIELD_POINT_RETENTION_MONTHS ago are deleted
 * (whole days: everything before the start of that day).
 */
export async function pruneFieldPoints(ctx: ServiceContext): Promise<number> {
  const cutoffDay = istDateString(monthsBefore(ctx.clock(), FIELD_POINT_RETENTION_MONTHS));
  return ctx.data.repos.fieldPoints.deleteBefore(istDayRange(cutoffDay).start);
}

/** GET /me/consent: the current text and whether this employee accepted it already. */
export async function myConsent(ctx: ServiceContext, user: User): Promise<MyConsent> {
  return {
    version: CONSENT_VERSION,
    text: CONSENT_TEXT,
    accepted: await ctx.data.repos.consent.hasVersion(user.id, CONSENT_VERSION),
  };
}

/**
 * POST /me/consent: accept the current version on the website (field workers have no agent to
 * accept it in). Idempotent; an old version is refused.
 */
export async function acceptConsent(
  ctx: ServiceContext,
  user: User,
  body: ConsentAcceptBody,
): Promise<MyConsent> {
  if (user.role !== 'EMPLOYEE') throw forbidden();
  if (body.version !== CONSENT_VERSION) {
    throw conflict(
      'The consent text has changed. Please read it again and accept.',
      'CONSENT_OUTDATED',
    );
  }
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    if (await repos.consent.hasVersion(user.id, CONSENT_VERSION)) return;
    await repos.consent.create({
      userId: user.id,
      consentVersion: CONSENT_VERSION,
      acceptedAt: now,
    });
    await repos.audit.record({
      actorUserId: user.id,
      action: 'consent.accepted',
      entity: 'user',
      entityId: user.id,
      meta: { consentVersion: CONSENT_VERSION, via: 'web' },
      at: now,
    });
  });
  return myConsent(ctx, user);
}
