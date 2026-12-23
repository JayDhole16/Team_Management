// Phase 16: breaks, extra-break requests and the working-hours notices and alerts.
// The rules are pure (workday-rules.ts); counted hours come from services/hours.ts through
// report.service.ts. Decided with the user 2026-12-09/10 (docs/PROGRESS.md, Decisions).
import {
  AWAY_BREAK_MIN,
  BREAK_CHOICE_MIN,
  BREAK_REQUESTS_PER_DAY,
  QUIT_ANSWER_MIN,
  QUIT_BREAKS_OVER_ANSWER_MIN,
  type Alert,
  type AwayReason,
  type BreakRequestBody,
  type BreakRequestView,
  type StopSessionBody,
  type WorkdayAlertKind,
  type WorkdayNotice,
  type WorkdayNoticeKind,
  type WorkdayOffReason,
  type WorkdayState,
} from '@lk/shared';
import type {
  BreakKind,
  BreakRequest,
  BreakRequestStatus,
  User,
  WorkBreak,
} from '../generated/prisma/client';
import { dbDateToString, istDateString } from '../lib/clock';
import { conflict, notFound } from '../lib/errors';
import { isUniqueViolation, type Repos } from '../repositories';
import type { ServiceContext } from './context';
import { deriveDayStatus } from './day-status';
import { lockedWorkType } from './field.service';
import type { MergePlan, MergeSession } from './heartbeat-merge';
import { istDayRange } from './hours';
import { toAlert } from './mappers';
import { countedOnDay } from './report.service';
import { planOf } from './schedule';
import {
  atWorkMs,
  breakSummary,
  dayRulesOff,
  dayStart,
  dueBreakChecks,
  dueDayChecks,
  isShortDay,
  plannedEnd,
  type BreakSpan,
} from './workday-rules';

type RuleUser = Pick<
  User,
  'id' | 'workType' | 'employmentType' | 'partTimeDayMinutes' | 'lunchBreaks' | 'teaBreaks'
>;

const minutesOf = (ms: number) => Math.floor(ms / 60_000);

export const BREAKS_OVER_MESSAGE =
  'Your breaks for today are over. Ask the owner for an extra break, or end your day.';

/** Whether the day rules apply to this employee on `day` (and the holiday's name). */
export async function rulesOffFor(
  repos: Repos,
  user: Pick<User, 'id' | 'workType'>,
  day: string,
): Promise<{ off: WorkdayOffReason | null; holidayName: string | null }> {
  // One after the other: inside a transaction the queries share one connection anyway.
  const holiday = await repos.holidays.findByDay(day);
  const onPaidLeave = await repos.paidLeaves.has(user.id, day);
  const holidayName = holiday?.name ?? null;
  return {
    off: dayRulesOff({ workType: user.workType, day, holidayName, onPaidLeave }),
    holidayName,
  };
}

const toSpan = (b: WorkBreak): BreakSpan => ({
  kind: b.kind,
  startedAt: b.startedAt,
  endedAt: b.endedAt,
  plannedMin: b.plannedMin,
});

function toRequestView(r: BreakRequest): BreakRequestView {
  return {
    id: r.id,
    minutes: r.minutes,
    status: r.status,
    requestedAt: r.requestedAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
  };
}

const isOpenRequest = (r: Pick<BreakRequest, 'status'>) =>
  r.status === 'PENDING' || r.status === 'APPROVED';

/** GET /me/workday, and `workday` in the desktop agent's config and heartbeat answers. */
export async function workdayState(
  ctx: ServiceContext,
  user: RuleUser,
  now: Date = ctx.clock(),
): Promise<WorkdayState> {
  const repos = ctx.data.repos;
  const scale = ctx.env.WORKDAY_TEST_SCALE;
  const day = istDateString(now);
  const range = istDayRange(day);
  const { off, holidayName } = await rulesOffFor(repos, user, day);
  const breaks = await repos.breaks.listForDay(user.id, day);
  const requests = await repos.breakRequests.listForDay(user.id, day);
  const marks = await repos.dayMarks.find(user.id, day);

  const plan = planOf(user);
  const summary = breakSummary(breaks.map(toSpan), range, now, scale, plan);
  const current = breaks.find((b) => b.endedAt === null) ?? null;
  const rulesOn = off === null;
  const openRequest = requests.find(isOpenRequest) ?? null;

  const notices: WorkdayNotice[] = [];
  const notice = (key: string, kind: WorkdayNoticeKind, at: Date, minutes: number | null) =>
    notices.push({ key, kind, at: at.toISOString(), minutes });
  for (const b of breaks) {
    if (b.remindedAt) notice(`break-time-up:${b.id}`, 'BREAK_TIME_UP', b.remindedAt, b.plannedMin);
  }
  // The employee's own hours (2026-12-15): "Your N hours are done", "passed N+1 hours".
  if (marks?.eightHoursAt) {
    notice(`eight-hours:${day}`, 'EIGHT_HOURS', marks.eightHoursAt, plan.targetMinutes);
  }
  if (marks?.overNineAt) {
    notice(`day-over-9h:${day}`, 'DAY_OVER_9H', marks.overNineAt, plan.maxMinutes);
  }
  for (const r of requests) {
    if (!r.decidedAt) continue;
    // A decided request that was later used, cancelled or expired had been approved.
    const kind = r.status === 'REJECTED' ? 'BREAK_REJECTED' : 'BREAK_APPROVED';
    notice(`break-request:${r.id}`, kind, r.decidedAt, r.minutes);
  }
  notices.sort((a, b) => a.at.localeCompare(b.at));

  const end = current ? plannedEnd(current, scale) : null;
  const answerSec = (min: number) => Math.max(1, Math.round((min * 60) / Math.max(1, scale)));
  return {
    date: day,
    rulesOn,
    offReason: off,
    holidayName,
    breakUsedSec: Math.floor(summary.usedMs / 1000),
    breakLeftSec: Math.floor(summary.leftMs / 1000),
    breakAllowanceSec: Math.round((plan.allowanceMinutes * 60) / Math.max(1, scale)),
    lunchTaken: summary.lunchTaken,
    teasTaken: summary.teasTaken,
    choices: rulesOn && !current ? summary.choices : [],
    breaksOver: rulesOn && !current && summary.breaksOver,
    currentBreak: current
      ? {
          kind: current.kind,
          startedAt: current.startedAt.toISOString(),
          plannedEndAt: end?.toISOString() ?? null,
          awayReason: current.awayReason,
        }
      : null,
    request: openRequest ? toRequestView(openRequest) : null,
    notices,
    quitAnswerSec: answerSec(QUIT_ANSWER_MIN),
    quitBreaksOverAnswerSec: answerSec(QUIT_BREAKS_OVER_ANSWER_MIN),
    serverTime: now.toISOString(),
  };
}

export interface BreakPlan {
  kind: BreakKind;
  plannedMin: number | null;
  /** EXTRA: the approved request it uses. */
  requestId: string | null;
  /** Set when the employee left (quit, sign-out, agent silent) instead of choosing a break. */
  awayReason: AwayReason | null;
  /** They left with the breaks over and no approved extra break: the owner is told. */
  unapproved: boolean;
}

/**
 * What a Stop starts, decided inside the Stop's transaction (after `sessions.lockUser`). Null on
 * a day without break rules (a plain stop, nothing stored). 409 when the choice is not offered:
 * - LUNCH / TEA: only while it is one of today's choices;
 * - EXTRA: only with the owner's approval;
 * - no choice (an older desktop agent): a plain break while a choice still fits, else the
 *   approved extra break, else refused (the breaks are over).
 * - AWAY (quit, sign-out, the agent went silent; decided 2026-12-11): never refused. The
 *   approved extra break if there is one (not for a silent agent: the break may be removed again),
 *   else a Tea while one is offered, else a 15-min Away break, unapproved when the breaks are over.
 */
export async function planBreak(
  repos: Repos,
  user: User,
  choice: StopSessionBody['breakKind'],
  now: Date,
  scale: number,
  awayReason: AwayReason = 'QUIT',
): Promise<BreakPlan | null> {
  const day = istDateString(now);
  // Read again under the caller's lock: the owner may have just changed the work type or the
  // schedule (security review 2026-12-15).
  const fresh = (await repos.users.findById(user.id)) ?? user;
  const { off } = await rulesOffFor(repos, { id: user.id, workType: fresh.workType }, day);
  if (off) return null;
  const breaks = await repos.breaks.listForDay(user.id, day);
  const summary = breakSummary(breaks.map(toSpan), istDayRange(day), now, scale, planOf(fresh));
  const open = await repos.breakRequests.findOpen(user.id);
  const approved =
    open && open.status === 'APPROVED' && dbDateToString(open.day) === day ? open : null;
  const chosen = { awayReason: null, unapproved: false };

  if (choice === 'AWAY') {
    if (approved && awayReason !== 'AGENT_SILENT') {
      return {
        kind: 'EXTRA',
        plannedMin: approved.minutes,
        requestId: approved.id,
        awayReason,
        unapproved: false,
      };
    }
    if (summary.choices.includes('TEA')) {
      return {
        kind: 'TEA',
        plannedMin: BREAK_CHOICE_MIN.TEA,
        requestId: null,
        awayReason,
        unapproved: false,
      };
    }
    return {
      kind: 'AWAY',
      plannedMin: AWAY_BREAK_MIN,
      requestId: null,
      awayReason,
      unapproved: summary.breaksOver,
    };
  }
  if (choice === 'LUNCH' || choice === 'TEA') {
    if (!summary.choices.includes(choice)) {
      throw conflict(
        summary.breaksOver
          ? BREAKS_OVER_MESSAGE
          : 'That break is not available any more today. Choose another one.',
        'BREAK_NOT_AVAILABLE',
      );
    }
    return { kind: choice, plannedMin: BREAK_CHOICE_MIN[choice], requestId: null, ...chosen };
  }
  if (choice === 'EXTRA' || summary.choices.length === 0) {
    if (!approved) throw conflict(BREAKS_OVER_MESSAGE, 'BREAK_NEEDS_APPROVAL');
    return { kind: 'EXTRA', plannedMin: approved.minutes, requestId: approved.id, ...chosen };
  }
  // A plain Stop (an older agent, or a request without a choice) still gets a reminder and an
  // overrun alert: it is planned as the longest choice that fits (security review 2026-12-10).
  const plannedMin = Math.max(...summary.choices.map((c) => BREAK_CHOICE_MIN[c]));
  return { kind: 'UNSPECIFIED', plannedMin, requestId: null, ...chosen };
}

/** Stores the break a Stop started (same transaction); an approved request becomes USED. */
export async function startBreak(
  repos: Repos,
  userId: string,
  plan: BreakPlan,
  startedAt: Date,
): Promise<void> {
  const created = await repos.breaks.create({
    userId,
    day: istDateString(startedAt),
    kind: plan.kind,
    plannedMin: plan.plannedMin,
    startedAt,
    awayReason: plan.awayReason,
  });
  if (plan.requestId) {
    const used = await repos.breakRequests.transition(plan.requestId, ['APPROVED'], {
      status: 'USED',
      breakId: created.id,
      closedAt: startedAt,
    });
    if (used === 0) {
      // Leaving is never refused (security review 2026-12-11): a sign-out must not fail, and
      // so keep its device token alive, because the request expired at that moment.
      if (plan.awayReason === null) throw conflict(BREAKS_OVER_MESSAGE, 'BREAK_NEEDS_APPROVAL');
      await repos.breaks.replan(created.id, 'AWAY', AWAY_BREAK_MIN);
    }
  }
}

/**
 * The session ended without a break being chosen (sign-out, or the auto-close for a silent
 * agent; decided 2026-12-11): the time away is a break. Call inside the transaction that closed
 * the session, at the session's end. Null when nothing was started (no day rules, not an active
 * employee, a break already running).
 */
export async function startAwayBreak(
  repos: Repos,
  userId: string,
  at: Date,
  reason: AwayReason,
  scale: number,
): Promise<BreakPlan | null> {
  const user = await repos.users.findById(userId);
  if (!isActiveEmployee(user)) return null;
  if (await repos.breaks.findOpen(userId)) return null;
  const plan = await planBreak(repos, user, 'AWAY', at, scale, reason);
  if (plan) await startBreak(repos, userId, plan, at);
  return plan;
}

/**
 * After the commit: an employee who left with the breaks over and no approval is reported to the
 * owner and sub-admins (BREAK_UNAPPROVED). Not for a silent agent (a dropped Wi-Fi must not
 * alert; BREAK_OVERRUN still comes if they stay away). Never throws.
 */
export function announceAwayBreak(
  ctx: ServiceContext,
  userId: string,
  plan: BreakPlan | null,
  at: Date,
): void {
  if (!plan?.unapproved || plan.awayReason === 'AGENT_SILENT') return;
  ctx.background.spawn('unapproved break alert', () =>
    raiseUnapprovedAlert(ctx, userId, plan.plannedMin, at),
  );
}

/**
 * BREAK_UNAPPROVED: every one is stored, but only the first of the IST day beeps and pushes
 * (security review 2026-12-11: a Start / Stop AWAY loop must not flood the owner).
 */
async function raiseUnapprovedAlert(
  ctx: ServiceContext,
  userId: string,
  minutes: number | null,
  at: Date,
): Promise<void> {
  const dayStartsAt = istDayRange(istDateString(at)).start;
  await raiseWorkdayAlert(
    ctx,
    userId,
    'BREAK_UNAPPROVED',
    minutes,
    null,
    at,
    async () => true,
    undefined,
    async (repos) =>
      (await repos.alerts.count({
        userId,
        kind: 'WORKDAY',
        workdayKind: 'BREAK_UNAPPROVED',
        at: { gte: dayStartsAt },
      })) === 0,
  );
}

/**
 * After the commit of Start or End day that closed a break: a silent agent's break taken with
 * the breaks over is reported now (security review 2026-12-11). At the auto-close it was not, as
 * the agent may only have been offline; a break still there when the employee comes back was
 * real (force quit, crash, shutdown). Never throws.
 */
export function announceClosedSilentBreak(ctx: ServiceContext, closed: WorkBreak | null): void {
  if (!closed || closed.kind !== 'AWAY' || closed.awayReason !== 'AGENT_SILENT') return;
  ctx.background.spawn('silent break alert', async () => {
    const day = dbDateToString(closed.day);
    const before = (await ctx.data.repos.breaks.listForDay(closed.userId, day)).filter(
      (b) => b.id !== closed.id && b.startedAt < closed.startedAt,
    );
    const scale = ctx.env.WORKDAY_TEST_SCALE;
    const user = await ctx.data.repos.users.findById(closed.userId);
    if (!user) return;
    const atStart = breakSummary(
      before.map(toSpan),
      istDayRange(day),
      closed.startedAt,
      scale,
      planOf(user),
    );
    if (!atStart.breaksOver) return;
    await raiseUnapprovedAlert(ctx, closed.userId, closed.plannedMin, ctx.clock());
  });
}

/**
 * Replayed heartbeats changed sessions (see heartbeat-merge.ts). Inside `recordHeartbeats`'s
 * transaction, after the session updates:
 * - an auto-closed session that was reopened: its AGENT_SILENT break is removed (the agent was
 *   only offline), and its overrun alert closed; one that was extended: the break starts at the
 *   new end (removed if nothing is left of it);
 * - an open session the merge closed as silent: the break starts, as in the auto-close job.
 * Returns the alerts closed.
 */
export async function reconcileSilentBreaks(
  repos: Repos,
  userId: string,
  before: readonly MergeSession[],
  updates: MergePlan['sessionUpdates'],
  now: Date,
  scale: number,
): Promise<number> {
  let alertsClosed = 0;
  for (const [id, update] of updates) {
    const old = before.find((s) => s.id === id);
    if (!old) continue;
    const oldEnd = old.endedAt;
    if (old.endReason === 'AUTO_CLOSED' && oldEnd && (!update.endedAt || update.endedAt > oldEnd)) {
      const silent = await repos.breaks.findSilentAt(userId, oldEnd);
      if (silent) {
        const gone =
          !update.endedAt || (silent.endedAt !== null && silent.endedAt <= update.endedAt);
        if (gone) {
          await repos.breaks.delete(silent.id);
          const closed = silent.overrunAlertId
            ? await repos.alerts.ackQuietly(silent.overrunAlertId, now, null)
            : 0;
          alertsClosed += closed;
          // Traceable (security review 2026-12-11): the owner may have seen that alert.
          await repos.audit.record({
            actorUserId: null,
            action: 'work_break.removed_agent_offline',
            entity: 'user',
            entityId: userId,
            meta: {
              breakId: silent.id,
              kind: silent.kind,
              startedAt: silent.startedAt.toISOString(),
              overrunAlertId: silent.overrunAlertId,
              overrunAlertClosed: closed > 0,
              sessionId: id,
            },
            at: now,
          });
        } else if (update.endedAt) {
          await repos.breaks.moveStart(silent.id, update.endedAt);
          // The old start's overrun alert was about time they were working.
          if (silent.overrunAlertId) {
            alertsClosed += await repos.alerts.ackQuietly(silent.overrunAlertId, now, null);
          }
        }
      }
    }
    // Closed as silent by this batch (newly, or again later than before, e.g. after the old
    // break was cut at midnight and removed): the time away is a break. Not while a later
    // session runs; `startAwayBreak` does nothing while another break is open.
    const closedLater =
      update.endedAt !== null &&
      update.endReason === 'AUTO_CLOSED' &&
      (oldEnd === null || update.endedAt > oldEnd);
    if (closedLater && update.endedAt && !(await repos.sessions.findOpen(userId))) {
      await startAwayBreak(repos, userId, update.endedAt, 'AGENT_SILENT', scale);
    }
  }
  return alertsClosed;
}

/**
 * Ends the user's running break (Resume, Start work again, End day, Remove employee). A break
 * from an earlier day ends at that day's midnight. Call inside the transaction.
 */
export async function closeOpenBreak(
  repos: Repos,
  userId: string,
  now: Date,
): Promise<WorkBreak | null> {
  const open = await repos.breaks.findOpen(userId);
  if (!open) return null;
  const dayEnd = istDayRange(dbDateToString(open.day)).end;
  const endedAt = now < dayEnd ? now : dayEnd;
  return (await repos.breaks.closeIfOpen(open.id, endedAt)) > 0 ? { ...open, endedAt } : null;
}

/**
 * End day, Remove employee and midnight: a waiting or approved (unused) extra-break request
 * expires, and its alert closes. Returns how many expired.
 */
export async function expireOpenRequests(
  repos: Repos,
  where: { userId?: string; beforeDay?: string },
  now: Date,
): Promise<number> {
  let expired = 0;
  for (const r of await repos.breakRequests.listOpen(where)) {
    const changed = await repos.breakRequests.transition(r.id, ['PENDING', 'APPROVED'], {
      status: 'EXPIRED',
      closedAt: now,
    });
    if (changed === 0) continue;
    expired += 1;
    if (r.alertId) await repos.alerts.ackQuietly(r.alertId, now, null);
    await repos.audit.record({
      actorUserId: null,
      action: 'break_request.expired',
      entity: 'break_request',
      entityId: r.id,
      meta: { employeeId: r.userId, minutes: r.minutes },
      at: now,
    });
  }
  return expired;
}

/** Stores a working-day alert and announces it (beep, toast, push). Outside a transaction. */
async function raiseWorkdayAlert(
  ctx: ServiceContext,
  userId: string,
  kind: WorkdayAlertKind,
  minutes: number | null,
  /** DAY_SHORT: their daily target; DAY_OVER_9H: their at-work limit (minutes); else null. */
  targetMinutes: number | null,
  at: Date,
  claim: (repos: Repos) => Promise<boolean>,
  /** Same transaction, after the insert (e.g. the break keeps its overrun alert). */
  link?: (repos: Repos, alertId: string) => Promise<unknown>,
  /** Whether it beeps and pushes (default yes); a quiet one is only listed. */
  loud?: (repos: Repos) => Promise<boolean>,
): Promise<boolean> {
  // The once-only mark and the alert commit together (code review 2026-12-10): a failed insert
  // leaves the mark unset, so the next check tries again.
  const row = await ctx.data.transaction(async (repos) => {
    if (!(await claim(repos))) return null;
    const created = await repos.alerts.create({
      kind: 'WORKDAY',
      userId,
      workdayKind: kind,
      workdayMinutes: minutes,
      workdayTargetMinutes: targetMinutes,
      at,
      receivedAt: at,
      notified: loud ? await loud(repos) : true,
    });
    if (link) await link(repos, created.id);
    return created;
  });
  if (!row) return false;
  ctx.bus.emit('alert:created', { alert: toAlert(row) });
  return true;
}

function notify(
  ctx: ServiceContext,
  userId: string,
  kind: WorkdayNoticeKind,
  minutes: number | null,
  at: Date,
) {
  ctx.bus.emit('workday:notice', { userId, kind, minutes, at: at.toISOString() });
}

/** After End day: under the day's target (8 counted hours, or a part-timer's own) raises DAY_SHORT (once a day). */
export async function checkShortDayAtEnd(
  ctx: ServiceContext,
  user: RuleUser,
  now: Date,
): Promise<void> {
  const repos = ctx.data.repos;
  const day = istDateString(now);
  const fresh = (await repos.users.findById(user.id)) ?? user;
  if ((await rulesOffFor(repos, fresh, day)).off) return;
  const { countedMs, sessions } = await countedOnDay(ctx, user.id, day, now);
  // End day after midnight with no work started today: the time belongs to yesterday's work,
  // not a short day today (code review 2026-12-10).
  if (dayStart(sessions, istDayRange(day)) === null) return;
  const plan = planOf(fresh);
  if (!isShortDay(countedMs, ctx.env.WORKDAY_TEST_SCALE, plan)) return;
  await raiseWorkdayAlert(
    ctx,
    user.id,
    'DAY_SHORT',
    minutesOf(countedMs),
    plan.targetMinutes,
    now,
    (r) => r.dayMarks.claim(user.id, day, 'shortAlertedAt', now),
  );
}

// --- Extra-break requests ---

/**
 * POST /me/break-requests: after the day's breaks are over, while working, the employee asks the
 * owner for an extra break of `minutes`. One open request at a time.
 */
export async function requestExtraBreak(
  ctx: ServiceContext,
  user: User,
  body: BreakRequestBody,
): Promise<BreakRequestView> {
  const now = ctx.clock();
  const day = istDateString(now);
  const scale = ctx.env.WORKDAY_TEST_SCALE;
  let created: { request: BreakRequest; alertId: string };
  try {
    created = await ctx.data.transaction(async (repos) => {
      await repos.sessions.lockUser(user.id);
      const workType = await lockedWorkType(repos, user);
      if ((await rulesOffFor(repos, { id: user.id, workType }, day)).off) {
        throw conflict(
          'There are no break rules today: you can simply take a break.',
          'NO_BREAK_RULES',
        );
      }
      if (!(await repos.sessions.findOpen(user.id))) {
        throw conflict('You can ask for an extra break while you are working.', 'NOT_WORKING');
      }
      const breaks = await repos.breaks.listForDay(user.id, day);
      const plan = planOf((await repos.users.findById(user.id)) ?? user);
      if (!breakSummary(breaks.map(toSpan), istDayRange(day), now, scale, plan).breaksOver) {
        throw conflict('You still have a break left today: take that one.', 'BREAK_CHOICES_LEFT');
      }
      if (await repos.breakRequests.findOpen(user.id)) {
        throw conflict('You already asked for an extra break.', 'BREAK_REQUEST_OPEN');
      }
      if ((await repos.breakRequests.countForDay(user.id, day)) >= BREAK_REQUESTS_PER_DAY) {
        throw conflict('You cannot ask for more extra breaks today.', 'TOO_MANY_BREAK_REQUESTS');
      }
      const request = await repos.breakRequests.create({
        userId: user.id,
        day,
        minutes: body.minutes,
        requestedAt: now,
      });
      const alert = await repos.alerts.create({
        kind: 'WORKDAY',
        userId: user.id,
        workdayKind: 'BREAK_REQUEST',
        workdayMinutes: body.minutes,
        at: now,
        receivedAt: now,
        notified: true,
      });
      await repos.breakRequests.linkAlert(request.id, alert.id);
      await repos.audit.record({
        actorUserId: user.id,
        action: 'break_request.created',
        entity: 'break_request',
        entityId: request.id,
        meta: { minutes: body.minutes },
        at: now,
      });
      return { request, alertId: alert.id };
    });
  } catch (err) {
    // Two requests at the same moment: the partial unique index lets one through.
    if (isUniqueViolation(err))
      throw conflict('You already asked for an extra break.', 'BREAK_REQUEST_OPEN');
    throw err;
  }
  const alert = await ctx.data.repos.alerts.findById(created.alertId);
  if (alert) ctx.bus.emit('alert:created', { alert: toAlert(alert) });
  ctx.bus.emit('session:changed', { userId: user.id, at: now.toISOString() });
  return toRequestView(created.request);
}

/** DELETE /me/break-requests/:id: the employee takes back a waiting or approved request. */
export async function cancelBreakRequest(
  ctx: ServiceContext,
  userId: string,
  id: string,
): Promise<BreakRequestView> {
  const now = ctx.clock();
  const updated = await ctx.data.transaction(async (repos) => {
    await repos.sessions.lockUser(userId);
    const request = await repos.breakRequests.findById(id);
    if (!request || request.userId !== userId) throw notFound('Request');
    const changed = await repos.breakRequests.transition(id, ['PENDING', 'APPROVED'], {
      status: 'CANCELLED',
      closedAt: now,
    });
    if (changed === 0) throw conflict(closedMessage(request.status), 'BREAK_REQUEST_CLOSED');
    if (request.alertId) await repos.alerts.ackQuietly(request.alertId, now, null);
    await repos.audit.record({
      actorUserId: userId,
      action: 'break_request.cancelled',
      entity: 'break_request',
      entityId: id,
      meta: { minutes: request.minutes },
      at: now,
    });
    return repos.breakRequests.findById(id);
  });
  if (!updated) throw notFound('Request');
  ctx.bus.emit('alert:acked', { at: now.toISOString() });
  ctx.bus.emit('session:changed', { userId, at: now.toISOString() });
  return toRequestView(updated);
}

function closedMessage(status: BreakRequestStatus): string {
  switch (status) {
    case 'CANCELLED':
      return 'The team member cancelled this request.';
    case 'EXPIRED':
      return 'This request expired (the day ended).';
    case 'USED':
      return 'This extra break was already taken.';
    default:
      return 'This request was already answered.';
  }
}

/**
 * POST /break-requests/:id/approve | reject (owner only). Only a waiting request; the alert
 * closes, the answer is audited and the employee is told (web toast, desktop agent notice).
 */
export async function decideBreakRequest(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  approve: boolean,
): Promise<Alert> {
  const now = ctx.clock();
  const first = await ctx.data.repos.breakRequests.findById(id);
  if (!first) throw notFound('Request');
  const decided = await ctx.data.transaction(async (repos) => {
    // The same lock as Stop, End day and cancel: the answer and those cannot interleave.
    await repos.sessions.lockUser(first.userId);
    const current = await repos.breakRequests.findById(id);
    if (!current) throw notFound('Request');
    if (current.status === 'PENDING' && dbDateToString(current.day) !== istDateString(now)) {
      // Asked on an earlier day (the midnight job has not run yet): it can no longer be taken.
      await expireOpenRequests(
        repos,
        { userId: current.userId, beforeDay: istDateString(now) },
        now,
      );
      return { stale: true as const, request: current };
    }
    const changed = await repos.breakRequests.transition(
      id,
      ['PENDING'],
      approve
        ? { status: 'APPROVED', decidedAt: now, decidedById: ownerId }
        : { status: 'REJECTED', decidedAt: now, decidedById: ownerId, closedAt: now },
    );
    if (changed === 0) throw conflict(closedMessage(current.status), 'BREAK_REQUEST_CLOSED');
    if (current.alertId) await repos.alerts.ackQuietly(current.alertId, now, ownerId);
    await repos.audit.record({
      actorUserId: ownerId,
      action: approve ? 'break_request.approved' : 'break_request.rejected',
      entity: 'break_request',
      entityId: id,
      meta: { employeeId: current.userId, minutes: current.minutes },
      at: now,
    });
    return { stale: false as const, request: current };
  });
  if (decided.stale) {
    ctx.bus.emit('alert:acked', { at: now.toISOString() });
    throw conflict(closedMessage('EXPIRED'), 'BREAK_REQUEST_CLOSED');
  }
  const request = decided.request;
  notify(ctx, request.userId, approve ? 'BREAK_APPROVED' : 'BREAK_REJECTED', request.minutes, now);
  ctx.bus.emit('alert:acked', { at: now.toISOString() });
  const alert = request.alertId ? await ctx.data.repos.alerts.findById(request.alertId) : null;
  if (!alert) throw notFound('Alert');
  return toAlert(alert);
}

// --- Background checks (jobs/workday.ts) ---

export interface WorkdayCheckResult {
  reminded: number;
  overrun: number;
  eightHours: number;
  overNine: number;
  breaksClosed: number;
  requestsExpired: number;
}

const isActiveEmployee = (u: User | null): u is User =>
  u !== null && u.role === 'EMPLOYEE' && u.status === 'ACTIVE';

/**
 * Every 30 s: break reminders (at the planned end) and overrun alerts (5 min later); "Your 8
 * hours are done"; DAY_OVER_9H; breaks and requests left open from an earlier day are closed.
 * Each notice and alert goes out once (guarded marks), never on a day without rules.
 */
export async function runWorkdayChecks(ctx: ServiceContext): Promise<WorkdayCheckResult> {
  const repos = ctx.data.repos;
  const now = ctx.clock();
  const today = istDateString(now);
  const scale = ctx.env.WORKDAY_TEST_SCALE;
  const result: WorkdayCheckResult = {
    reminded: 0,
    overrun: 0,
    eightHours: 0,
    overNine: 0,
    breaksClosed: 0,
    requestsExpired: 0,
  };

  for (const b of await repos.breaks.listOpen()) {
    const breakDay = dbDateToString(b.day);
    if (breakDay !== today) {
      const closed = await repos.breaks.closeIfOpen(b.id, istDayRange(breakDay).end);
      result.breaksClosed += closed;
      if (closed > 0) ctx.bus.emit('session:changed', { userId: b.userId, at: now.toISOString() });
      continue;
    }
    const user = await repos.users.findById(b.userId);
    if (!isActiveEmployee(user) || (await rulesOffFor(repos, user, today)).off) continue;
    const due = dueBreakChecks(b, now, scale);
    if (due.remind && (await repos.breaks.markReminded(b.id, now))) {
      notify(ctx, b.userId, 'BREAK_TIME_UP', b.plannedMin, now);
      result.reminded += 1;
    }
    if (
      due.overrun &&
      (await raiseWorkdayAlert(
        ctx,
        b.userId,
        'BREAK_OVERRUN',
        b.plannedMin,
        null,
        now,
        // Under the user's lock and on a fresh read (code review 2026-12-11): saved heartbeats
        // may have just removed the break or moved its start.
        async (r) => {
          await r.sessions.lockUser(b.userId);
          const fresh = await r.breaks.findById(b.id);
          if (!fresh || !dueBreakChecks(fresh, now, scale).overrun) return false;
          return r.breaks.markOverrunAlerted(b.id, now);
        },
        (r, alertId) => r.breaks.linkOverrunAlert(b.id, alertId),
      ))
    ) {
      result.overrun += 1;
    }
  }

  result.requestsExpired = await expireOpenRequests(repos, { beforeDay: today }, now);
  if (result.requestsExpired > 0) ctx.bus.emit('alert:acked', { at: now.toISOString() });

  const range = istDayRange(today);
  for (const userId of await repos.sessions.userIdsOverlapping(range.start, now)) {
    const marks = await repos.dayMarks.find(userId, today);
    if (marks?.eightHoursAt && marks.overNineAt) continue;
    // Cheap first (security review 2026-12-10): today's sessions and the day's status. A day
    // that ended or never started needs nothing; heartbeats are read only when a check may fire.
    const sessions = await repos.sessions.listOverlapping(userId, range.start, range.end);
    const ended = await repos.dayEnds.findForDay(userId, today);
    const status = deriveDayStatus({ now, sessions, dayEndedAt: ended?.endedAt ?? null });
    if (status === 'ENDED' || status === 'NOT_STARTED') continue;
    // The 9-hour clock (2026-12-11): working and breaks from the first Start day; End day
    // pauses it.
    const startedAt = dayStart(sessions, range);
    const breaks = startedAt ? await repos.breaks.listForDay(userId, today) : [];
    const atWork = startedAt ? atWorkMs([...sessions, ...breaks], startedAt, now) : 0;
    // The employee's own day (2026-12-15): a part-timer's limit comes before 9 hours.
    const user = await repos.users.findById(userId);
    if (!isActiveEmployee(user)) continue;
    const plan = planOf(user);
    const nineDue = dueDayChecks({
      status,
      countedMs: 0,
      atWorkMs: atWork,
      eightHoursAt: now,
      overNineAt: marks?.overNineAt ?? null,
      scale,
      plan,
    }).overNine;
    if (marks?.eightHoursAt && !nineDue) continue;
    if ((await rulesOffFor(repos, user, today)).off) continue;
    const { countedMs } = await countedOnDay(ctx, userId, today, now);
    const due = dueDayChecks({
      status,
      countedMs,
      atWorkMs: atWork,
      eightHoursAt: marks?.eightHoursAt ?? null,
      overNineAt: marks?.overNineAt ?? null,
      scale,
      plan,
    });
    if (due.eightHours && (await repos.dayMarks.claim(userId, today, 'eightHoursAt', now))) {
      notify(ctx, userId, 'EIGHT_HOURS', plan.targetMinutes, now);
      result.eightHours += 1;
    }
    if (
      due.overNine &&
      (await raiseWorkdayAlert(
        ctx,
        userId,
        'DAY_OVER_9H',
        minutesOf(countedMs),
        plan.maxMinutes,
        now,
        (r) => r.dayMarks.claim(userId, today, 'overNineAt', now),
      ))
    ) {
      notify(ctx, userId, 'DAY_OVER_9H', plan.maxMinutes, now);
      result.overNine += 1;
    }
  }
  return result;
}

/**
 * At 00:05 IST (jobs/workday.ts), for `day` (yesterday): DAY_SHORT for every employee who worked
 * that day, never pressed End day and counted under 8 hours. Once per employee and day.
 */
export async function sweepShortDays(ctx: ServiceContext, day: string): Promise<number> {
  const repos = ctx.data.repos;
  const now = ctx.clock();
  const range = istDayRange(day);
  let raised = 0;
  for (const userId of await repos.sessions.userIdsOverlapping(range.start, range.end)) {
    if (await repos.dayEnds.findForDay(userId, day)) continue;
    if ((await repos.dayMarks.find(userId, day))?.shortAlertedAt) continue;
    const user = await repos.users.findById(userId);
    if (!isActiveEmployee(user) || (await rulesOffFor(repos, user, day)).off) continue;
    const { countedMs, sessions } = await countedOnDay(ctx, userId, day, now);
    // Still working in a session from that day (past midnight): their day is not over yet.
    if (sessions.some((s) => s.endedAt === null)) continue;
    const plan = planOf(user);
    if (!isShortDay(countedMs, ctx.env.WORKDAY_TEST_SCALE, plan)) continue;
    const claimed = await raiseWorkdayAlert(
      ctx,
      userId,
      'DAY_SHORT',
      minutesOf(countedMs),
      plan.targetMinutes,
      now,
      (r) => r.dayMarks.claim(userId, day, 'shortAlertedAt', now),
    );
    if (claimed) raised += 1;
  }
  return raised;
}
