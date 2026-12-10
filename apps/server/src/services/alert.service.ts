import {
  ALERT_RETENTION_MONTHS,
  IDLE_ALERT_LATE_AFTER_MS,
  IDLE_SCREEN_LOCKED_NOTE,
  type AckAllBody,
  type AckAllResult,
  type Alert,
  type AlertListQuery,
  type AlertPage,
  type IdleEventBody,
  type IdleEventResult,
  type OpenAlertCount,
  type SecurityAlertKind,
} from '@lk/shared';
import type { Prisma, User } from '../generated/prisma/client';
import { monthsBefore } from '../lib/clock';
import { badRequest, conflict, notFound, rateLimited } from '../lib/errors';
import type { AppEvents } from '../lib/events';
import type { ServiceContext } from './context';
import { fieldWorkerNoAgent } from './field.service';
import { HEARTBEAT_MAX_AGE_MS, HEARTBEAT_MAX_FUTURE_MS } from './heartbeat-merge';
import { toAlert } from './mappers';

/**
 * A failed idle check reported by the employee's agent (ARCHITECTURE section 5). Stored as
 * an open alert. Same time limits as heartbeats: up to 12 h old (offline queue), small clock
 * skew clamped to "now", further ahead ignored.
 *
 * The owner gets a beep, a toast and a push only when it is happening now: received within
 * IDLE_ALERT_LATE_AFTER_MS and with a work session open. A late or out-of-session event is
 * stored quietly (`notified: false`); it is still listed until acknowledged.
 */
export async function recordIdleEvent(
  ctx: ServiceContext,
  user: Pick<User, 'id' | 'workType'>,
  body: IdleEventBody,
): Promise<IdleEventResult> {
  // Phase 15: field workers have no desktop agent and no idle checks.
  if (user.workType === 'FIELD') throw fieldWorkerNoAgent();
  const userId = user.id;
  if (ctx.limiters.idleEvents.isBlocked(userId)) throw rateLimited();
  // Counted before any await, so parallel requests cannot all slip under the limit.
  ctx.limiters.idleEvents.recordFailure(userId);

  const now = ctx.clock();
  const sent = new Date(body.at);
  const ageMs = now.getTime() - sent.getTime();
  if (ageMs > HEARTBEAT_MAX_AGE_MS || ageMs < -HEARTBEAT_MAX_FUTURE_MS) {
    return { accepted: false, alertId: null, notified: false };
  }
  const at = sent > now ? now : sent;

  const late = now.getTime() - at.getTime() > IDLE_ALERT_LATE_AFTER_MS;
  const sessionOpen = (await ctx.data.repos.sessions.findOpen(userId)) !== null;
  const row = await ctx.data.repos.alerts.create({
    kind: 'IDLE',
    userId,
    idleReason: body.reason,
    score: body.score ?? null,
    message: body.screenLocked ? IDLE_SCREEN_LOCKED_NOTE : null,
    at,
    receivedAt: now,
    notified: !late && sessionOpen,
    employeeAckAt: body.employeeAckAt ? clampAck(new Date(body.employeeAckAt), at, now) : null,
  });
  const alert = toAlert(row);
  ctx.bus.emit('alert:created', { alert });
  ctx.bus.emit('presence:changed', { userId });
  return { accepted: true, alertId: alert.id, notified: alert.notified };
}

/** An answer can be neither before its alert nor in the future (security review L4). */
const clampAck = (d: Date, alertAt: Date, now: Date) => (d < alertAt ? alertAt : d > now ? now : d);

/**
 * The employee dismissed "Are you there?" on the laptop (PRD A-5). Own IDLE alerts only; the
 * first time is kept. Someone else's alert, or an unknown id, is 404.
 */
export async function employeeAckIdleAlert(
  ctx: ServiceContext,
  userId: string,
  alertId: string,
  at: string,
): Promise<{ ok: true }> {
  const row = await ctx.data.repos.alerts.findById(alertId);
  if (!row || row.userId !== userId || row.kind !== 'IDLE') throw notFound('Alert not found');
  const changed = await ctx.data.repos.alerts.employeeAck(
    alertId,
    userId,
    clampAck(new Date(at), row.at, ctx.clock()),
  );
  // The owner's lists refresh (the employee answered).
  if (changed > 0) ctx.bus.emit('alert:acked', { at: ctx.clock().toISOString() });
  return { ok: true };
}

/** A repeat of an open security alert within this window adds no new alert, beep or push. */
export const SECURITY_ALERT_REPEAT_WINDOW_MS = 15 * 60_000;

/** Kinds anyone can raise without logging in (from many addresses): folded by kind alone.
 *  The others (a locked account, a reused login) are folded only when the text is the same,
 *  so a second employee's incident still shows. */
const FOLD_BY_KIND: ReadonlySet<SecurityAlertKind> = new Set([
  'CLAIM_IP_BLOCKED',
  'RECOVERY_IP_BLOCKED',
  'CLAIM_FAILURE_CAP',
]);

/**
 * Stores a security alert raised on the bus (code abuse, account lock, token reuse). Anyone can
 * trigger some of these without logging in (wrong codes from many addresses), so while one of
 * the same kind (see FOLD_BY_KIND) is open and less than 15 minutes old, a repeat is not
 * stored or announced again; every occurrence is still in the audit log. Runs one at a time
 * (its own background lane). Returns null for a folded repeat.
 */
export async function recordSecurityAlert(
  ctx: ServiceContext,
  event: AppEvents['security:alert'],
): Promise<Alert | null> {
  const since = new Date(ctx.clock().getTime() - SECURITY_ALERT_REPEAT_WINDOW_MS);
  const message = FOLD_BY_KIND.has(event.kind) ? undefined : event.message;
  if (await ctx.data.repos.alerts.findOpenSecuritySince(event.kind, since, message)) return null;
  const row = await ctx.data.repos.alerts.create({
    kind: 'SECURITY',
    securityKind: event.kind,
    message: event.message,
    at: new Date(event.at),
    receivedAt: ctx.clock(),
  });
  const alert = toAlert(row);
  ctx.bus.emit('alert:created', { alert });
  return alert;
}

/**
 * Phase 13: the alerts a sub-admin sees: those of the active employees whose job role is in
 * their departments (never security alerts, which have no employee).
 */
export function teamAlertScope(
  departmentIds: readonly string[],
  viewerId: string,
): Prisma.AlertWhereInput {
  return {
    // Security alerts have no employee; listed anyway so a future one with an employee
    // still stays with the owner. Phase 16: working-day alerts too, except extra-break
    // requests (only the owner answers them, decided 2026-12-10).
    OR: [
      { kind: { in: ['IDLE', 'TAMPER'] } },
      {
        kind: 'WORKDAY',
        workdayKind: { in: ['BREAK_OVERRUN', 'DAY_SHORT', 'DAY_OVER_9H', 'BREAK_UNAPPROVED'] },
      },
    ],
    // Never their own alerts: a sub-admin must not close an alert about themselves.
    userId: { not: viewerId },
    user: {
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      jobRole: { departmentId: { in: [...departmentIds] } },
    },
  };
}

/** O-8: the owner's alert list (or a sub-admin's, with `teamScope`), newest first. */
export async function listAlerts(
  ctx: ServiceContext,
  query: AlertListQuery,
  teamScope: Prisma.AlertWhereInput = {},
): Promise<AlertPage> {
  const scope: Prisma.AlertWhereInput = {
    AND: [
      teamScope,
      {
        ...(query.employeeId ? { userId: query.employeeId } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
      },
    ],
  };
  const filter: Prisma.AlertWhereInput = query.status === 'open' ? { ownerAckAt: null } : {};
  const page = await ctx.data.repos.alerts.page(scope, filter, query.cursor, query.limit);
  if (!page) throw badRequest('This page is no longer available. Reload.', 'INVALID_CURSOR');
  return { items: page.rows.map(toAlert), nextCursor: page.nextCursor };
}

export async function openAlertCount(
  ctx: ServiceContext,
  teamScope: Prisma.AlertWhereInput = {},
): Promise<OpenAlertCount> {
  return { count: await ctx.data.repos.alerts.countOpen(teamScope) };
}

/**
 * Idempotent: a second acknowledge keeps the first time. With `teamScope` (a sub-admin) an
 * alert outside their departments is 404, like one that does not exist.
 */
export async function ackAlert(
  ctx: ServiceContext,
  byUserId: string,
  id: string,
  teamScope?: Prisma.AlertWhereInput,
): Promise<Alert> {
  const { repos } = ctx.data;
  const now = ctx.clock();
  if (teamScope && (await repos.alerts.count({ AND: [teamScope, { id }] })) === 0) {
    throw notFound('Alert');
  }
  // Phase 16: a waiting extra-break request is closed by its answer, not by Acknowledge.
  const pending = await repos.alerts.findById(id);
  if (pending?.breakRequest?.status === 'PENDING') {
    throw conflict('Approve or reject this extra break request.', 'BREAK_REQUEST_PENDING');
  }
  const changed = await ctx.data.transaction(async (tx) => {
    const count = await tx.alerts.ack(id, now, byUserId, teamScope);
    // The owner's own acks are not audited (as before); a sub-admin's are, and the owner
    // sees who acknowledged it on the alert.
    if (count > 0 && teamScope) {
      await tx.audit.record({
        actorUserId: byUserId,
        action: 'alert.acked_by_sub_admin',
        entity: 'alert',
        entityId: id,
        at: now,
      });
    }
    return count;
  });
  const row = await repos.alerts.findById(id);
  if (!row) throw notFound('Alert');
  if (changed > 0) ctx.bus.emit('alert:acked', { at: now.toISOString() });
  return toAlert(row);
}

/** Only alerts received up to `upTo` (the newest one on screen), so a newer alert stays open. */
export async function ackAllAlerts(
  ctx: ServiceContext,
  byUserId: string,
  body: AckAllBody,
  teamScope: Prisma.AlertWhereInput = {},
): Promise<AckAllResult> {
  const now = ctx.clock();
  const team = Object.keys(teamScope).length > 0;
  const acknowledged = await ctx.data.transaction(async (tx) => {
    const count = await tx.alerts.ackAllUpTo(new Date(body.upTo), now, byUserId, teamScope);
    if (count > 0 && team) {
      await tx.audit.record({
        actorUserId: byUserId,
        action: 'alert.acked_by_sub_admin',
        entity: 'alert',
        meta: { all: true, count, upTo: body.upTo },
        at: now,
      });
    }
    return count;
  });
  if (acknowledged > 0) ctx.bus.emit('alert:acked', { at: now.toISOString() });
  return { acknowledged };
}

/** Acknowledged alerts older than ALERT_RETENTION_MONTHS (by when they happened) are deleted.
 *  Open alerts are never deleted. Returns how many went. */
export async function pruneAlerts(ctx: ServiceContext): Promise<number> {
  const cutoff = monthsBefore(ctx.clock(), ALERT_RETENTION_MONTHS);
  return ctx.data.repos.alerts.deleteAcknowledgedBefore(cutoff);
}
