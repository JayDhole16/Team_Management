import { z } from 'zod';
import { IdSchema } from './common';
import { TAMPER_KIND_LABELS, TamperKindSchema } from './restriction';
import { AlertBreakRequestSchema, WorkdayAlertKindSchema, workdayAlertText } from './workday';

/**
 * Owner alerts (PRD O-8): failed idle checks, security alerts, restricted-mode (tamper) alerts
 * and (Phase 16) working-day alerts, open until acknowledged.
 */

export const AlertKindSchema = z.enum(['IDLE', 'SECURITY', 'TAMPER', 'WORKDAY']);
export type AlertKind = z.infer<typeof AlertKindSchema>;

/** Why an idle check failed (ARCHITECTURE section 5). */
export const IdleReasonSchema = z.enum([
  'NO_ACTIVITY',
  'NO_FACE',
  'FACE_MISMATCH',
  'CAMERA_UNAVAILABLE',
]);
export type IdleReason = z.infer<typeof IdleReasonSchema>;

export const SecurityAlertKindSchema = z.enum([
  'CLAIM_FAILURE_CAP',
  'CLAIM_IP_BLOCKED',
  'RECOVERY_IP_BLOCKED',
  'LOGIN_ACCOUNT_LOCKED',
  'REFRESH_TOKEN_REUSE',
  'DUPLICATE_FACE',
]);
export type SecurityAlertKind = z.infer<typeof SecurityAlertKindSchema>;

/** Plain English for the owner (toasts, the Alerts page, push notifications). */
export const IDLE_REASON_LABELS: Record<IdleReason, string> = {
  NO_ACTIVITY: 'no keyboard or mouse activity',
  NO_FACE: 'nobody at the camera',
  FACE_MISMATCH: 'a different person at the camera',
  CAMERA_UNAVAILABLE: 'camera blocked or not available',
};

/** Short and without names or addresses: used on a phone's lock screen (push). */
export const SECURITY_KIND_LABELS: Record<SecurityAlertKind, string> = {
  CLAIM_FAILURE_CAP: 'many wrong access codes were tried',
  CLAIM_IP_BLOCKED: 'wrong access codes from one address',
  RECOVERY_IP_BLOCKED: 'wrong reset codes from one address',
  LOGIN_ACCOUNT_LOCKED: 'an account was locked after wrong passwords',
  REFRESH_TOKEN_REUSE: 'an old login was reused',
  DUPLICATE_FACE: 'the same face was registered twice',
};

/**
 * An idle event beeps, pops up and pushes only when it is happening now: it reached the server
 * within this time and a work session was open. Older ones (the agent's offline queue) and
 * ones outside a session are stored and listed quietly (decided 2026-10-20).
 */
export const IDLE_ALERT_LATE_AFTER_MS = 5 * 60_000;

/** Acknowledged alerts older than this are deleted (decided 2026-10-20: 6 months). Open
 *  alerts are kept until acknowledged. */
export const ALERT_RETENTION_MONTHS = 6;

export const ALERTS_PAGE_DEFAULT = 50;
export const ALERTS_PAGE_MAX = 100;

// --- Request bodies ---

/** Sent by the agent (or the dev simulator) when an idle check fails. */
export const IdleEventBodySchema = z
  .object({
    /** Client time of the check. Accepted up to 12 h old (offline queue). */
    at: z.iso.datetime({ offset: true }),
    reason: IdleReasonSchema,
    /** Face match distance (lower is better), when there was a face. */
    score: z.number().min(0).max(10).optional(),
    /** NO_ACTIVITY only: the screen was locked, so the camera was not opened. */
    screenLocked: z.literal(true).optional(),
    /** The employee already dismissed "Are you there?" before the event could be sent. */
    employeeAckAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict()
  .refine((b) => !b.screenLocked || b.reason === 'NO_ACTIVITY', {
    message: 'screenLocked goes with NO_ACTIVITY only',
    path: ['screenLocked'],
  });
export type IdleEventBody = z.infer<typeof IdleEventBodySchema>;

export const AlertListQuerySchema = z
  .object({
    status: z.enum(['open', 'all']).default('all'),
    employeeId: IdSchema.optional(),
    kind: AlertKindSchema.optional(),
    /** Id of the last alert of the previous page. */
    cursor: IdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(ALERTS_PAGE_MAX).default(ALERTS_PAGE_DEFAULT),
  })
  .strict();
export type AlertListQuery = z.infer<typeof AlertListQuerySchema>;

export const AckAllBodySchema = z
  .object({
    /** Only alerts that reached the server up to this time (the newest `receivedAt` on screen),
     *  so one that arrived after the page loaded stays open, even if it is back-dated. */
    upTo: z.iso.datetime(),
  })
  .strict();
export type AckAllBody = z.infer<typeof AckAllBodySchema>;

// --- Responses ---

export const AlertSchema = z.object({
  id: IdSchema,
  kind: AlertKindSchema,
  /** IDLE: the employee. */
  employeeId: IdSchema.nullable(),
  employeeName: z.string().nullable(),
  /** Phase 13: the employee's department (from their job role) when the alert was read. */
  departmentId: IdSchema.nullable(),
  idleReason: IdleReasonSchema.nullable(),
  score: z.number().nullable(),
  securityKind: z.string().nullable(),
  /** TAMPER: what happened on the company MacBook. */
  tamperKind: z.string().nullable(),
  /** TAMPER: the employee's computer. */
  deviceId: IdSchema.nullable(),
  /** WORKDAY (Phase 16): BREAK_REQUEST, BREAK_OVERRUN, DAY_SHORT or DAY_OVER_9H. */
  workdayKind: z.string().nullable(),
  /** WORKDAY: minutes asked for, a break's planned length, or the minutes worked. */
  workdayMinutes: z.number().int().nullable(),
  /**
   * WORKDAY (2026-12-15): the employee's own figure when it was raised: DAY_SHORT their daily
   * target, DAY_OVER_9H their time-at-work limit (a part-timer's own); null = full time (8 / 9 h).
   */
  workdayTargetMinutes: z.number().int().nullable(),
  /** BREAK_REQUEST (owner only): the request and its answer. */
  breakRequest: AlertBreakRequestSchema.nullable(),
  /** SECURITY: written by the server. TAMPER: a short detail from the agent (plain text). */
  message: z.string().nullable(),
  at: z.iso.datetime(),
  /** Server time it arrived (an idle event's `at` is the laptop's time and can be hours old). */
  receivedAt: z.iso.datetime(),
  /** False: stored without a beep, toast or push (reported late, or outside a work session). */
  notified: z.boolean(),
  /** IDLE: when the employee dismissed "Are you there?" on the laptop. */
  employeeAckAt: z.iso.datetime().nullable(),
  ownerAckAt: z.iso.datetime().nullable(),
  /** Phase 13: who acknowledged it (the owner or a sub-admin of the employee's department). */
  ackByName: z.string().nullable(),
});
export type Alert = z.infer<typeof AlertSchema>;

export const AlertPageSchema = z.object({
  items: z.array(AlertSchema),
  nextCursor: IdSchema.nullable(),
});
export type AlertPage = z.infer<typeof AlertPageSchema>;

export const IdleEventResultSchema = z.object({
  /** False when `at` was more than 12 h old or too far in the future (ignored). */
  accepted: z.boolean(),
  alertId: IdSchema.nullable(),
  /** True when the owner was alerted (beep, toast, push). */
  notified: z.boolean(),
});
export type IdleEventResult = z.infer<typeof IdleEventResultSchema>;

/** POST /agent/idle-events/:id/ack: the employee dismissed "Are you there?". */
export const EmployeeIdleAckBodySchema = z
  .object({ at: z.iso.datetime({ offset: true }) })
  .strict();
export type EmployeeIdleAckBody = z.infer<typeof EmployeeIdleAckBodySchema>;

/** Stored in `alerts.message` for an idle event raised while the screen was locked. */
export const IDLE_SCREEN_LOCKED_NOTE = 'screen locked';

export const OpenAlertCountSchema = z.object({ count: z.number().int().min(0) });
export type OpenAlertCount = z.infer<typeof OpenAlertCountSchema>;

export const AckAllResultSchema = z.object({ acknowledged: z.number().int().min(0) });
export type AckAllResult = z.infer<typeof AckAllResultSchema>;

/**
 * Whether the employee's department sub-admins get this alert too (Phase 13: idle and restricted
 * mode; Phase 16: working-day alerts except extra-break requests, which only the owner answers).
 */
export function alertGoesToTeam(alert: { kind: AlertKind; workdayKind?: string | null }): boolean {
  if (alert.kind === 'IDLE' || alert.kind === 'TAMPER') return true;
  return alert.kind === 'WORKDAY' && alert.workdayKind !== 'BREAK_REQUEST';
}

/** Why an alert was stored without a beep, in plain words (null when the owner was alerted). */
export function quietReason(alert: Pick<Alert, 'notified' | 'at' | 'receivedAt'>): string | null {
  if (alert.notified) return null;
  const lateMs = Date.parse(alert.receivedAt) - Date.parse(alert.at);
  return lateMs > IDLE_ALERT_LATE_AFTER_MS
    ? 'Reported late by the desktop agent (it was offline), so no beep was played.'
    : 'Reported outside a work session, so no beep was played.';
}

/** One line for a toast or a push notification. */
export function describeAlert(alert: {
  kind: AlertKind;
  employeeName: string | null;
  idleReason: IdleReason | null;
  message: string | null;
  tamperKind?: string | null;
  workdayKind?: string | null;
  workdayMinutes?: number | null;
  workdayTargetMinutes?: number | null;
}): string {
  if (alert.kind === 'WORKDAY') {
    const parsed = WorkdayAlertKindSchema.safeParse(alert.workdayKind);
    const what = parsed.success
      ? workdayAlertText(
          parsed.data,
          alert.workdayMinutes ?? null,
          alert.workdayTargetMinutes ?? null,
        )
      : 'working hours alert';
    return `${alert.employeeName ?? 'A team member'}: ${what}`;
  }
  if (alert.kind === 'TAMPER') {
    const parsed = TamperKindSchema.safeParse(alert.tamperKind);
    const what = parsed.success ? TAMPER_KIND_LABELS[parsed.data] : 'restricted mode problem';
    return `${alert.employeeName ?? 'A team member'}: ${what}`;
  }
  if (alert.kind === 'IDLE') {
    const reason = alert.idleReason ? IDLE_REASON_LABELS[alert.idleReason] : 'idle check failed';
    const note = alert.message ? ` (${alert.message})` : '';
    return `${alert.employeeName ?? 'A team member'}: ${reason}${note}`;
  }
  return alert.message ?? 'Security alert';
}
