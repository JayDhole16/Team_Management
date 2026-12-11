import type {
  DayInfo,
  EndDayBody,
  FieldLocation,
  HeartbeatBatchBody,
  HeartbeatResult,
  SessionCurrent,
  SessionEndReason,
  SessionStartBody,
  StopSessionBody,
  WorkSession,
} from '@lk/shared';
import type { Device, User, WorkBreak } from '../generated/prisma/client';
import { istDateString } from '../lib/clock';
import { conflict } from '../lib/errors';
import { isUniqueViolation, type Repos } from '../repositories';
import { agentConfigRev } from './agent-config';
import type { ServiceContext } from './context';
import {
  consentRequired,
  dayStatusIn,
  fieldWorkerNoAgent,
  hasLocationConsent,
  locationNotAllowed,
  lockedWorkType,
  recordStartEndPoint,
} from './field.service';
import { HEARTBEAT_MAX_AGE_MS, planHeartbeatMerge } from './heartbeat-merge';
import { toWorkSession } from './mappers';
import { loadToday } from './report.service';
import { restrictionPolicyFor } from './restriction.service';
import {
  announceAwayBreak,
  announceClosedSilentBreak,
  checkShortDayAtEnd,
  closeOpenBreak,
  expireOpenRequests,
  planBreak,
  reconcileSilentBreaks,
  startAwayBreak,
  startBreak,
  workdayState,
  type BreakPlan,
} from './workday.service';

/** Heartbeats are kept 90 days (ARCHITECTURE section 4). */
export const HEARTBEAT_RETENTION_MS = 90 * 24 * 60 * 60_000;

/**
 * E-1 / E-2: starts the employee's session. Idempotent: if one is open it is returned, so
 * calling start twice (two tabs, web + agent) never creates a second open session.
 *
 * Field workers (Phase 15): the session counts from its start (no desktop agent), and Start day
 * or "Start work again" (not Resume after a break) stores the location sent with it.
 */
export async function startSession(
  ctx: ServiceContext,
  user: User,
  /** Set when the desktop agent starts it (`work_sessions.device_id`). */
  deviceId: string | null = null,
  body: SessionStartBody = {},
): Promise<WorkSession> {
  // Quick answers from the signed-in user; startSessionTx decides again under the lock.
  if (body.location && user.workType !== 'FIELD') throw locationNotAllowed();
  const { session, created, closedBreak } = await startSessionTx(
    ctx,
    user,
    deviceId,
    body.location,
  );
  const userId = user.id;
  announceClosedSilentBreak(ctx, closedBreak);
  ctx.bus.emit('presence:changed', { userId });
  // Start is idempotent (the agent calls it at every sign-in): only a new session is news.
  if (created) ctx.bus.emit('session:changed', { userId, at: ctx.clock().toISOString() });
  return session;
}

async function startSessionTx(
  ctx: ServiceContext,
  user: User,
  deviceId: string | null,
  location: FieldLocation | undefined,
): Promise<{ session: WorkSession; created: boolean; closedBreak: WorkBreak | null }> {
  const now = ctx.clock();
  const userId = user.id;
  try {
    return await ctx.data.transaction(async (repos) => {
      await repos.sessions.lockUser(userId);
      // The owner's work-type change takes the same lock: decide on the work type it left.
      const field = (await lockedWorkType(repos, user)) === 'FIELD';
      if (location && !field) throw locationNotAllowed();
      // A field worker has no desktop agent (a start that was in flight when they were switched).
      if (field && deviceId !== null) throw fieldWorkerNoAgent();
      const open = await repos.sessions.findOpen(userId);
      if (open) return { session: toWorkSession(open), created: false, closedBreak: null };
      if (field && !(await hasLocationConsent(repos, userId))) throw consentRequired();
      // Phase 16: Resume or Start work again ends the running break.
      const closedBreak = await closeOpenBreak(repos, userId, now);
      const dayBefore = field ? await dayStatusIn(repos, userId, now) : null;
      const session = await repos.sessions.create({
        userId,
        startedAt: now,
        deviceId,
        // Field workers have no desktop agent: their time counts from Start day.
        ...(field ? { countedFrom: now } : {}),
      });
      if (field && (dayBefore === 'NOT_STARTED' || dayBefore === 'ENDED')) {
        await recordStartEndPoint(repos, {
          userId,
          sessionId: session.id,
          kind: 'START',
          location,
          at: now,
        });
      }
      return { session: toWorkSession(session), created: true, closedBreak };
    });
  } catch (err) {
    // The lock serialises starts; the partial unique index is the last line of defence.
    if (!isUniqueViolation(err)) throw err;
    const open = await ctx.data.repos.sessions.findOpen(userId);
    if (!open) throw err;
    return { session: toWorkSession(open), created: false, closedBreak: null };
  }
}

/** Closes the user's open session, if any. Call inside a transaction. */
export async function closeOpenSession(
  repos: Repos,
  userId: string,
  endedAt: Date,
  reason: SessionEndReason,
): Promise<WorkSession | null> {
  await repos.sessions.lockUser(userId);
  const open = await repos.sessions.findOpen(userId);
  if (!open) return null;
  // Never end before the session's own start or its newest heartbeat.
  const lastSeen = open.lastHeartbeatAt ?? open.startedAt;
  const end = endedAt < lastSeen ? lastSeen : endedAt;
  await repos.sessions.close(open.id, end, reason);
  return toWorkSession({ ...open, endedAt: end, endReason: reason });
}

/**
 * Sign-out (web or desktop agent) ends the open session (LOGOUT). On a day with break rules the
 * time away is a break (decided 2026-12-11; see `startAwayBreak`). Call inside a transaction;
 * after the commit pass the plan to `announceAwayBreak`.
 */
export async function closeSessionAtSignOut(
  ctx: ServiceContext,
  repos: Repos,
  userId: string,
  now: Date,
): Promise<{ closed: WorkSession | null; plan: BreakPlan | null }> {
  const closed = await closeOpenSession(repos, userId, now, 'LOGOUT');
  if (!closed) return { closed, plan: null };
  const at = new Date(closed.endedAt ?? now);
  const plan = await startAwayBreak(repos, userId, at, 'SIGN_OUT', ctx.env.WORKDAY_TEST_SCALE);
  return { closed, plan };
}

/**
 * "Stop session" (break). Idempotent: returns null when nothing was open.
 *
 * Phase 16: on a day with break rules the Stop starts the chosen break (Lunch, Tea, or the extra
 * break the owner approved); without a choice (an older desktop agent) a plain break while a
 * choice still fits. 409 when the choice is not available (see `planBreak`); nothing changes then.
 * AWAY (the agent's quit or sign-out question, 2026-12-11) is never refused; with the breaks
 * over the owner is told.
 */
export async function stopSession(
  ctx: ServiceContext,
  user: User,
  body: StopSessionBody = {},
): Promise<WorkSession | null> {
  const now = ctx.clock();
  const userId = user.id;
  const { closed, plan } = await ctx.data.transaction(async (repos) => {
    await repos.sessions.lockUser(userId);
    if (!(await repos.sessions.findOpen(userId))) return { closed: null, plan: null };
    const plan = await planBreak(
      repos,
      user,
      body.breakKind,
      now,
      ctx.env.WORKDAY_TEST_SCALE,
      body.awayReason ?? 'QUIT',
    );
    const session = await closeOpenSession(repos, userId, now, 'MANUAL_STOP');
    if (session && plan) await startBreak(repos, userId, plan, new Date(session.endedAt ?? now));
    return { closed: session, plan: session ? plan : null };
  });
  ctx.bus.emit('presence:changed', { userId });
  if (closed) ctx.bus.emit('session:changed', { userId, at: now.toISOString() });
  announceAwayBreak(ctx, userId, plan, now);
  return closed;
}

/**
 * "End day" (decided with the user 2026-10-21): ends the open session (END_OF_DAY) and marks
 * today as finished, also when the employee is on a break. The employee may start again later;
 * ending again moves the mark forward. Nothing to end before any work today. A field worker's
 * location is stored with it (Phase 15; without their location consent, no coordinates).
 */
export async function endDay(
  ctx: ServiceContext,
  user: User,
  body: EndDayBody = {},
): Promise<DayInfo> {
  const userId = user.id;
  if (body.location && user.workType !== 'FIELD') throw locationNotAllowed();
  const now = ctx.clock();
  // The day state is read under the lock, so a double click (or the web and the agent at once)
  // ends the day, and stores a field worker's END point, only once.
  let requestsExpired = 0;
  let closedBreak: WorkBreak | null = null;
  const ended = await ctx.data.transaction(async (repos) => {
    await repos.sessions.lockUser(userId);
    const field = (await lockedWorkType(repos, user)) === 'FIELD';
    if (body.location && !field) throw locationNotAllowed();
    const status = await dayStatusIn(repos, userId, now);
    if (status === 'NOT_STARTED') {
      throw conflict('You have not started work today.', 'DAY_NOT_STARTED');
    }
    // Already ended: nothing changes.
    if (status === 'ENDED') return false;
    const closed = await closeOpenSession(repos, userId, now, 'END_OF_DAY');
    await repos.dayEnds.record(userId, istDateString(now), now);
    // Phase 16: the break ends, and a waiting or approved extra break expires.
    closedBreak = await closeOpenBreak(repos, userId, now);
    requestsExpired = await expireOpenRequests(repos, { userId }, now);
    if (field) {
      // Without their location consent no coordinates are kept (the point says NOT_SENT).
      const consented = await hasLocationConsent(repos, userId);
      await recordStartEndPoint(repos, {
        userId,
        sessionId: closed?.id ?? null,
        kind: 'END',
        location: consented ? body.location : undefined,
        at: now,
      });
    }
    return true;
  });
  if (!ended) return (await loadToday(ctx, userId, now)).day;
  announceClosedSilentBreak(ctx, closedBreak);
  // Phase 16: under 8 counted hours tells the owner (once a day).
  if (requestsExpired > 0) ctx.bus.emit('alert:acked', { at: now.toISOString() });
  // In the background: the day is already ended, so a failure here must not turn it into a 500.
  ctx.background.spawn('short day check', () => checkShortDayAtEnd(ctx, user, now));
  ctx.bus.emit('presence:changed', { userId });
  // Their tabs and agents refresh the day state even when only the mark changed (on a break).
  ctx.bus.emit('session:changed', { userId, at: now.toISOString() });
  return (await loadToday(ctx, userId, now)).day;
}

export async function currentSession(ctx: ServiceContext, userId: string): Promise<SessionCurrent> {
  const open = await ctx.data.repos.sessions.findOpen(userId);
  return { session: open ? toWorkSession(open) : null, serverTime: ctx.clock().toISOString() };
}

/** Agent heartbeats, live or replayed from the offline queue. See heartbeat-merge.ts. */
export async function recordHeartbeats(
  ctx: ServiceContext,
  user: User,
  body: HeartbeatBatchBody,
  /** The agent's device (null with a web access token, e.g. the dev simulator). */
  device: Device | null = null,
): Promise<HeartbeatResult> {
  const userId = user.id;
  // Field workers have no desktop agent (Phase 15): their time counts without heartbeats.
  if (user.workType === 'FIELD') throw fieldWorkerNoAgent();
  const now = ctx.clock();
  // Same inputs as GET /agent/config, so the fingerprint matches what the agent holds.
  const restriction = await restrictionPolicyFor(ctx.data.repos, user, device);
  const autocloseSec = ctx.env.SESSION_AUTOCLOSE_AFTER_SEC;
  const { result, openBefore, countingStarted, alertsClosed } = await ctx.data.transaction(
    async (repos) => {
      await repos.sessions.lockUser(userId);
      const openBefore = (await repos.sessions.findOpen(userId))?.id ?? null;
      const since = new Date(now.getTime() - HEARTBEAT_MAX_AGE_MS - autocloseSec * 1000);
      const sessions = await repos.sessions.listForMerge(userId, since);
      const plan = planHeartbeatMerge({
        sessions,
        heartbeats: body.heartbeats.map((hb) => ({ at: new Date(hb.at), state: hb.state })),
        now,
        autocloseSec,
      });

      await repos.heartbeats.createMany(
        plan.attach.map((hb) => ({ ...hb, userId, receivedAt: now })),
      );
      for (const [id, update] of plan.sessionUpdates) {
        await repos.sessions.update(id, update);
      }
      await repos.sessionGaps.createMany(plan.gaps);
      // 2026-12-11: the break a silent agent got goes again when its saved heartbeats reopen
      // the session (and starts when the merge closes a silent session itself).
      const alertsClosed = await reconcileSilentBreaks(
        repos,
        userId,
        sessions,
        plan.sessionUpdates,
        now,
        ctx.env.WORKDAY_TEST_SCALE,
      );

      const open = await repos.sessions.findOpen(userId);
      return {
        alertsClosed,
        openBefore,
        countingStarted: plan.countingStarted.length > 0,
        result: {
          accepted: plan.attach.length,
          ignored: plan.ignored,
          session: open ? toWorkSession(open) : null,
          configRev: agentConfigRev(user, ctx.env, restriction),
          workday: null,
        } satisfies HeartbeatResult,
      };
    },
  );
  ctx.bus.emit('presence:changed', { userId });
  if (alertsClosed > 0) ctx.bus.emit('alert:acked', { at: now.toISOString() });
  // Replayed heartbeats can reopen an auto-closed session. The agent's first heartbeat starts
  // the counting of a session begun on the web: its timers there refresh.
  if ((result.session?.id ?? null) !== openBefore || countingStarted) {
    ctx.bus.emit('session:changed', { userId, at: now.toISOString() });
  }
  // Phase 16: break reminders and notices reach the agent with its heartbeat answers.
  return { ...result, workday: await workdayState(ctx, user, now) };
}

/**
 * Background job:
 * - a session whose agent has been silent for SESSION_AUTOCLOSE_AFTER_SEC is closed at its
 *   last heartbeat (AUTO_CLOSED); on a day with break rules the time away is a break from
 *   that heartbeat (AGENT_SILENT, 2026-12-11), removed again if saved heartbeats reopen it;
 * - a session that never got a heartbeat is closed SESSION_NO_HEARTBEAT_MAX_HOURS after it
 *   started (MAX_DURATION, flagged in reports).
 */
export async function autoCloseSessions(
  ctx: ServiceContext,
): Promise<{ autoClosed: number; maxDuration: number }> {
  const now = ctx.clock();
  const repos = ctx.data.repos;
  const silentCutoff = new Date(now.getTime() - ctx.env.SESSION_AUTOCLOSE_AFTER_SEC * 1000);
  const capMs = ctx.env.SESSION_NO_HEARTBEAT_MAX_HOURS * 60 * 60_000;

  let autoClosed = 0;
  for (const s of await repos.sessions.listSilentOpen(silentCutoff)) {
    // `lastHeartbeatAt` is non-null by the query. The update is guarded on it, so a heartbeat
    // that arrived since the query wins.
    const last = s.lastHeartbeatAt as Date;
    const closed = await ctx.data.transaction(async (tx) => {
      await tx.sessions.lockUser(s.userId);
      const count = await tx.sessions.closeIfSilent(s.id, last);
      if (count > 0) {
        await startAwayBreak(tx, s.userId, last, 'AGENT_SILENT', ctx.env.WORKDAY_TEST_SCALE);
      }
      return count;
    });
    autoClosed += closed;
    if (closed > 0) {
      ctx.bus.emit('presence:changed', { userId: s.userId });
      ctx.bus.emit('session:changed', { userId: s.userId, at: now.toISOString() });
    }
  }

  let maxDuration = 0;
  for (const s of await repos.sessions.listNoHeartbeatOpen(new Date(now.getTime() - capMs))) {
    const closed = await ctx.data.transaction(async (tx) => {
      await tx.sessions.lockUser(s.userId);
      const endedAt = new Date(s.startedAt.getTime() + capMs);
      const count = await tx.sessions.closeIfNoHeartbeat(s.id, endedAt);
      // A field worker's route tracked after the end set here is no longer inside the session.
      if (count > 0) await tx.fieldPoints.deleteTrackAfter(s.id, endedAt);
      return count;
    });
    maxDuration += closed;
    if (closed > 0) {
      ctx.bus.emit('presence:changed', { userId: s.userId });
      ctx.bus.emit('session:changed', { userId: s.userId, at: now.toISOString() });
    }
  }
  return { autoClosed, maxDuration };
}

export async function pruneHeartbeats(ctx: ServiceContext): Promise<number> {
  const cutoff = new Date(ctx.clock().getTime() - HEARTBEAT_RETENTION_MS);
  return ctx.data.repos.heartbeats.deleteOlderThan(cutoff);
}
