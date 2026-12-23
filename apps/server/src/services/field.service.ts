// Phase 15: field workers. Location at Start day, "Check in here" and End day, and since
// 2026-12-11 (consent v7) TRACK points while working with My Day open (never in the background,
// paused on breaks). Coordinates for the owner and the sub-admin of the worker's department;
// the worker sees their own km and route link. Kept FIELD_POINT_RETENTION_MONTHS; never logged
// (only ids and counts are).
import {
  CHECK_IN_MAX_PER_DAY,
  CHECK_IN_MIN_INTERVAL_SEC,
  CONSENT_HISTORY,
  CONSENT_TEXT,
  CONSENT_VERSION,
  consentAtLeast,
  FIELD_POINT_RETENTION_MONTHS,
  FIELD_START_END_MAX_PER_DAY,
  KM_TRACK_MAX_ACCURACY_M,
  LOCATION_MIN_CONSENT,
  routeMapUrl,
  TRACK_MAX_AGE_SEC,
  TRACK_MAX_PER_DAY,
  TRACK_MAX_SKEW_SEC,
  TRACK_MIN_DISTANCE_M,
  TRACK_MIN_INTERVAL_SEC,
  TRACKING_MIN_CONSENT,
  type CheckInBody,
  type ConsentAcceptBody,
  type FieldLocation,
  type FieldPointKind,
  type FieldVisits,
  type FieldVisitsQuery,
  type FieldWorkerOption,
  type KmNote,
  type MyConsent,
  type MyFieldDay,
  type MyFieldPoint,
  type MyTravel,
  type TrackBody,
  type TrackResult,
} from '@lk/shared';
import type { FieldPoint, User } from '../generated/prisma/client';
import { istDateString, monthsBefore } from '../lib/clock';
import { AppError, badRequest, conflict, forbidden, notFound, rateLimited } from '../lib/errors';
import type { Repos } from '../repositories';
import type { ServiceContext } from './context';
import type { WorkViewer } from './viewer';
import { deriveDayStatus } from './day-status';
import { haversineKm, kmPerDay, roundKm } from './field-distance';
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

/** True when this employee accepted the consent that covers route tracking (v7 or later). */
export async function hasTrackingConsent(repos: Repos, userId: string): Promise<boolean> {
  const versions = await repos.consent.versionsOf(userId);
  return versions.some((v) => consentAtLeast(v, TRACKING_MIN_CONSENT));
}

/** The consent versions that cover route tracking (v7 and later). */
const TRACKING_VERSIONS = CONSENT_HISTORY.filter((v) => consentAtLeast(v, TRACKING_MIN_CONSENT));

/**
 * When the worker first accepted v7 or later: a sub-admin sees their locations only from then
 * (before, they were told only the owner sees them).
 */
async function trackingConsentSince(repos: Repos, userId: string): Promise<Date | null> {
  return repos.consent.firstAcceptedOf(userId, TRACKING_VERSIONS);
}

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

/** km of one IST day so far (a trip that came across midnight in one session included). */
async function dayKmSoFar(repos: Repos, userId: string, day: string): Promise<number> {
  const dayBefore = istDateString(new Date(istDayRange(day).start.getTime() - 1));
  const points = await repos.fieldPoints.listForUserDays(userId, dayBefore, day);
  return kmPerDay(points).find((d) => d.date === day)?.km ?? 0;
}

/**
 * The field worker's own day: Start day, check-ins and End day (times and place names, never
 * coordinates) and today's km so far.
 */
export async function myFieldDay(ctx: ServiceContext, user: User): Promise<MyFieldDay> {
  if (user.workType !== 'FIELD') throw notFieldWorker();
  const { repos } = ctx.data;
  const today = istDateString(ctx.clock());
  const points = await repos.fieldPoints.listForUserDays(user.id, today, today);
  return {
    points: points.filter((p) => p.kind !== 'TRACK').map(toMyFieldPoint),
    km: await dayKmSoFar(repos, user.id, today),
  };
}

/**
 * POST /field/track: points the phone measured while the worker was working (decided
 * 2026-12-11). A point is kept only when it lies inside one of their own work sessions (so never
 * before Start day, on a break or after End day), is at most TRACK_MAX_AGE_SEC old and not later
 * than the server clock plus TRACK_MAX_SKEW_SEC, is newer than the session's last tracked point,
 * and the day has fewer than TRACK_MAX_PER_DAY. Anything else is dropped silently (a queued
 * batch after a break is normal).
 */
export async function recordTrack(
  ctx: ServiceContext,
  user: User,
  body: TrackBody,
): Promise<TrackResult> {
  if (user.workType !== 'FIELD') throw notFieldWorker();
  if (ctx.limiters.track.isBlocked(user.id)) throw rateLimited();
  // Counted before any await, so parallel requests cannot all slip under the limit.
  ctx.limiters.track.recordFailure(user.id);
  const now = ctx.clock();
  const stored = await ctx.data.transaction(async (repos) => {
    await repos.sessions.lockUser(user.id);
    if ((await lockedWorkType(repos, user)) !== 'FIELD') throw notFieldWorker();
    if (!(await hasTrackingConsent(repos, user.id))) throw consentRequired();
    const earliest = now.getTime() - TRACK_MAX_AGE_SEC * 1000;
    const latest = now.getTime() + TRACK_MAX_SKEW_SEC * 1000;
    // Too inaccurate to count (GPS jitter): not kept at all.
    const points = body.points
      .map((p) => ({ ...p, time: Date.parse(p.at) }))
      .filter((p) => p.time >= earliest && p.time <= latest)
      .filter((p) => p.accuracyM <= KM_TRACK_MAX_ACCURACY_M)
      .sort((a, b) => a.time - b.time);
    const first = points[0];
    const last = points.at(-1);
    if (!first || !last) return 0;
    const sessions = await repos.sessions.listOverlapping(
      user.id,
      new Date(first.time),
      new Date(last.time + 1),
    );
    const lastBySession = new Map<string, { time: number; lat: number; lng: number } | null>();
    const leftByDay = new Map<string, number>();
    const rows: Parameters<Repos['fieldPoints']['createTrack']>[0] = [];
    for (const p of points) {
      // An open session reaches the server clock plus the allowed skew of the phone's clock.
      const session = sessions.find(
        (s) => s.startedAt.getTime() <= p.time && p.time <= (s.endedAt?.getTime() ?? latest),
      );
      if (!session) continue;
      let previous = lastBySession.get(session.id);
      if (previous === undefined) {
        const row = await repos.fieldPoints.lastTrack(session.id);
        previous =
          row && row.lat !== null && row.lng !== null
            ? { time: row.at.getTime(), lat: row.lat, lng: row.lng }
            : null;
      }
      // The phone's own spacing rules, checked here too: a later point, at least
      // TRACK_MIN_INTERVAL_SEC after and TRACK_MIN_DISTANCE_M away from the last kept one.
      if (previous) {
        if (p.time - previous.time < TRACK_MIN_INTERVAL_SEC * 1000) continue;
        if (haversineKm(previous, p) * 1000 < TRACK_MIN_DISTANCE_M) continue;
      }
      const day = istDateString(new Date(p.time));
      let left = leftByDay.get(day);
      if (left === undefined) {
        left = TRACK_MAX_PER_DAY - (await repos.fieldPoints.countTrackForDay(user.id, day));
      }
      if (left <= 0) continue;
      rows.push({
        userId: user.id,
        sessionId: session.id,
        at: new Date(p.time),
        day,
        lat: p.lat,
        lng: p.lng,
        accuracyM: p.accuracyM,
      });
      lastBySession.set(session.id, { time: p.time, lat: p.lat, lng: p.lng });
      leftByDay.set(day, left - 1);
    }
    if (rows.length > 0) await repos.fieldPoints.createTrack(rows);
    return rows.length;
  });
  return { stored, todayKm: await dayKmSoFar(ctx.data.repos, user.id, istDateString(now)) };
}

/** A usable route point: located and counted in km (not too inaccurate, not a jump). */
const onRoute = (p: { lat: number | null; lng: number | null; kmNote: KmNote | null }) =>
  p.lat !== null && p.lng !== null && p.kmNote === null;

/** GET /me/field/travel: the field worker's own km per day, check-ins and route links. */
export async function myTravel(ctx: ServiceContext, user: User, month: string): Promise<MyTravel> {
  if (user.workType !== 'FIELD') throw notFieldWorker();
  const days = (await monthKmDays(ctx.data.repos, user.id, month)).reverse();
  return {
    month,
    totalKm: roundKm(days.reduce((sum, d) => sum + d.km, 0)),
    days: days.map((d) => ({
      date: d.date,
      km: d.km,
      checkIns: d.points
        .filter((p) => p.kind === 'CHECK_IN')
        .map((p) => ({ at: p.at.toISOString(), placeName: p.placeName })),
      routeUrl: routeMapUrl(d.points.filter(onRoute)),
    })),
  };
}

/** GET /team/field-workers: a sub-admin's field workers, for the Field visits picker. */
export async function teamFieldWorkers(
  ctx: ServiceContext,
  departmentIds: string[],
): Promise<FieldWorkerOption[]> {
  const { repos } = ctx.data;
  const workers = await repos.users.listTeamFieldWorkers(departmentIds);
  // Only workers who accepted that their department's sub-admin sees their visits (v7).
  const shown: FieldWorkerOption[] = [];
  for (const w of workers) if (await trackingConsentSince(repos, w.id)) shown.push(w);
  return shown;
}

/**
 * km per IST day of a month with the km rules (field-distance.ts), oldest first. The Field visits
 * page and the Phase 17 travelling allowance both use it, so they always show the same km.
 */
export async function monthKmDays(repos: Repos, userId: string, month: string, since?: Date) {
  const range = istMonthRange(month);
  const first = istDateString(range.start);
  const last = istDateString(new Date(range.end.getTime() - 1));
  // From the day before: a trip across midnight into the 1st (one work session) counts on it.
  const dayBefore = istDateString(new Date(range.start.getTime() - 1));
  const points = await repos.fieldPoints.listForUserDays(userId, dayBefore, last);
  const visible = since ? points.filter((p) => p.at >= since) : points;
  return kmPerDay(visible).filter((d) => d.date >= first);
}

/**
 * One employee's visits and km per day in a month: the owner, or a sub-admin for a worker of
 * their departments (anyone else is 404, like something that does not exist). Tracked points
 * are not listed one by one: each day carries their count and a route link.
 */
export async function fieldVisits(
  ctx: ServiceContext,
  viewer: WorkViewer,
  query: FieldVisitsQuery,
): Promise<FieldVisits> {
  const { repos } = ctx.data;
  const user = await repos.users.findById(query.userId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  let since: Date | undefined;
  if (viewer.kind !== 'owner') {
    const member =
      viewer.kind === 'manager'
        ? await repos.users.findTeamMember(viewer.departmentIds, user.id)
        : null;
    // A sub-admin sees the locations only of a worker who accepted v7, and only from then on.
    const consented = member ? await trackingConsentSince(repos, user.id) : null;
    if (!member || !consented) throw notFound('Team member');
    since = consented;
  }
  const days = (await monthKmDays(repos, user.id, query.month, since)).reverse();
  return {
    userId: user.id,
    month: query.month,
    totalKm: roundKm(days.reduce((sum, d) => sum + d.km, 0)),
    days: days.map((d) => ({
      date: d.date,
      km: d.km,
      trackedPoints: d.points.filter((p) => p.kind === 'TRACK').length,
      routeUrl: routeMapUrl(d.points.filter(onRoute)),
      points: d.points
        .filter((p) => p.kind !== 'TRACK')
        .map((p) => ({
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
