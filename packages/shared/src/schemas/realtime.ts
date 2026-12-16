import { z } from 'zod';
import { ChatDeletedEventSchema, ChatMessageEventSchema } from './chat';
import { RequestChangedEventSchema, RequestNewEventSchema } from './clients';
import { IdleReasonSchema } from './alerts';
import { DeviceModeSchema, IdSchema, WorkTypeSchema } from './common';
import { LiveStatusSchema } from './live';
import { TamperKindSchema } from './restriction';
import { SalaryChangedEventSchema, SalaryPublishedEventSchema } from './salary';
import { WorkdayAlertKindSchema, WorkdayNoticeKindSchema } from './workday';

/**
 * Socket.IO events (ARCHITECTURE section 8). Ids and names only: never task or update text,
 * emails or phone numbers. The web app checks every payload with these schemas.
 */

/** The socket's auth error, for any login problem (no detail on purpose). */
export const SOCKET_UNAUTHORIZED = 'UNAUTHORIZED';

export const StatusChangedEventSchema = z.object({
  userId: IdSchema,
  status: LiveStatusSchema,
  agentRunning: z.boolean(),
  at: z.iso.datetime(),
});

export const IdleAlertEventSchema = z.object({
  alertId: IdSchema,
  userId: IdSchema,
  name: z.string().max(200),
  reason: IdleReasonSchema,
  at: z.iso.datetime(),
});

export const SecurityAlertEventSchema = z.object({
  alertId: IdSchema,
  kind: z.string().max(60),
  message: z.string().max(500),
  at: z.iso.datetime(),
});

/** Restricted mode on a company MacBook: settings changed, setup removed, device mismatch … */
export const TamperAlertEventSchema = z.object({
  alertId: IdSchema,
  userId: IdSchema,
  name: z.string().max(200),
  tamperKind: TamperKindSchema,
  at: z.iso.datetime(),
});

/** Phase 16: a working-day alert (owner; all but BREAK_REQUEST also the department's sub-admins). */
export const WorkdayAlertEventSchema = z.object({
  alertId: IdSchema,
  userId: IdSchema,
  name: z.string().max(200),
  workdayKind: WorkdayAlertKindSchema,
  minutes: z.number().int().nullable(),
  /** DAY_SHORT: the employee's daily target; DAY_OVER_9H: their at-work limit (null = full time). */
  targetMinutes: z.number().int().nullable().optional(),
  at: z.iso.datetime(),
});

/** Phase 16, to the employee: a reminder or notice about their working day. */
export const WorkdayNoticeEventSchema = z.object({
  kind: WorkdayNoticeKindSchema,
  minutes: z.number().int().nullable(),
  at: z.iso.datetime(),
});

export const EmployeeRegisteredEventSchema = z.object({
  userId: IdSchema,
  name: z.string().max(200),
  jobRole: z.string().max(200).nullable(),
  deviceMode: DeviceModeSchema,
  workType: WorkTypeSchema,
  at: z.iso.datetime(),
});

export const UpdateNewEventSchema = z.object({
  updateId: IdSchema,
  employeeId: IdSchema,
  at: z.iso.datetime(),
});

export const TaskStatusChangedEventSchema = z.object({ taskId: IdSchema, at: z.iso.datetime() });

export const AlertAckedEventSchema = z.object({ at: z.iso.datetime() });

/** A quiet alert was stored (late or outside a session): the lists refresh, no beep. */
export const AlertStoredEventSchema = z.object({ alertId: IdSchema, at: z.iso.datetime() });

/**
 * Phase 14: a task was sent, reassigned, changed status, written, edited or deleted, or a project
 * was made or edited (`taskId` null). To the owner and to the people whose pages show it: its
 * writer, its project's sub-admin, its assignee and their department's sub-admins. Ids only;
 * each page refetches what it may see.
 */
export const TaskChangedEventSchema = z.object({
  taskId: IdSchema.nullable(),
  at: z.iso.datetime(),
});

/** To the employee only. Not the previous assignee (decided in Phase 5). */
export const TaskAssignedEventSchema = z.object({ taskId: IdSchema, at: z.iso.datetime() });

/** To the employee: their work session started or stopped somewhere (web or desktop agent). */
export const SessionChangedEventSchema = z.object({ at: z.iso.datetime() });

/** To the employee: the owner changed which departments they are a sub-admin of (Phase 13). */
export const TeamAccessChangedEventSchema = z.object({ at: z.iso.datetime() });

/** Phase 19: a client registered (the owner's toast). */
export const ClientRegisteredEventSchema = z.object({
  userId: IdSchema,
  name: z.string().max(200),
  companyName: z.string().max(200).nullable(),
  at: z.iso.datetime(),
});

export const OwnerSocketEvents = {
  // Phase 19: a client sent a project request (ids only) / registered.
  'request:new': RequestNewEventSchema,
  'client:registered': ClientRegisteredEventSchema,
  // Phase 18: a new chat message (ids only). The owner hears of every chat (they can read all).
  'chat:message': ChatMessageEventSchema,
  'chat:deleted': ChatDeletedEventSchema,
  'status:changed': StatusChangedEventSchema,
  'idle:alert': IdleAlertEventSchema,
  'security:alert': SecurityAlertEventSchema,
  'tamper:alert': TamperAlertEventSchema,
  'workday:alert': WorkdayAlertEventSchema,
  'employee:registered': EmployeeRegisteredEventSchema,
  'update:new': UpdateNewEventSchema,
  'task:status-changed': TaskStatusChangedEventSchema,
  'task:changed': TaskChangedEventSchema,
  'alert:acked': AlertAckedEventSchema,
  'alert:stored': AlertStoredEventSchema,
} as const;

export const EmployeeSocketEvents = {
  // Phase 18: a new message in one of their chats (ids only).
  'chat:message': ChatMessageEventSchema,
  'chat:deleted': ChatDeletedEventSchema,
  'task:assigned': TaskAssignedEventSchema,
  'session:changed': SessionChangedEventSchema,
  'team:access-changed': TeamAccessChangedEventSchema,
  // Phase 13, sub-admins only (sent to their departments' rooms): live status and alerts of
  // the employees in their departments.
  'status:changed': StatusChangedEventSchema,
  'idle:alert': IdleAlertEventSchema,
  'tamper:alert': TamperAlertEventSchema,
  'workday:alert': WorkdayAlertEventSchema,
  'alert:acked': AlertAckedEventSchema,
  'alert:stored': AlertStoredEventSchema,
  // Phase 16: reminders and notices about their own working day.
  'workday:notice': WorkdayNoticeEventSchema,
  // Phase 14: a task or project they can see changed (sub-admins, and the task's assignee).
  'task:changed': TaskChangedEventSchema,
  // Phase 17: one of their salary slips or statements was published (the month only).
  'salary:published': SalaryPublishedEventSchema,
  'salary:changed': SalaryChangedEventSchema,
} as const;

/** Phase 19: what a client's page hears. */
export const ClientSocketEvents = {
  'chat:message': ChatMessageEventSchema,
  'chat:deleted': ChatDeletedEventSchema,
  'request:changed': RequestChangedEventSchema,
} as const;

export type OwnerSocketEventMap = {
  [K in keyof typeof OwnerSocketEvents]: z.infer<(typeof OwnerSocketEvents)[K]>;
};
export type EmployeeSocketEventMap = {
  [K in keyof typeof EmployeeSocketEvents]: z.infer<(typeof EmployeeSocketEvents)[K]>;
};
export type ClientSocketEventMap = {
  [K in keyof typeof ClientSocketEvents]: z.infer<(typeof ClientSocketEvents)[K]>;
};
export type SocketEventMap = OwnerSocketEventMap & EmployeeSocketEventMap & ClientSocketEventMap;
