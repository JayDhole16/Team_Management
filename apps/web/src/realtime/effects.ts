import {
  IDLE_REASON_LABELS,
  TAMPER_KIND_LABELS,
  workdayAlertText,
  workdayAlertTitle,
  workdayNoticeText,
  type WorkdayNoticeKind,
  type ClientSocketEventMap,
  type EmployeeSocketEventMap,
  type OwnerSocketEventMap,
} from '@lk/shared';
import type { ToastSpec } from '../components/Toasts';
import { DEVICE_MODE_LABEL } from '../lib/labels';
import { formatMonth } from '../lib/time';

/** Query keys refreshed by live events (first key element; TanStack matches by prefix). */
export const LIVE_KEY = ['live'] as const;
export const ALERTS_KEY = ['alerts'] as const;
export const OPEN_ALERTS_KEY = ['alerts-open'] as const;

/** What the page does for one socket event. Pure, so the mapping has unit tests. */
export interface RealtimeEffects {
  invalidate: string[];
  toast: ToastSpec | null;
  beep: boolean;
}

const none = (...invalidate: string[]): RealtimeEffects => ({
  invalidate,
  toast: null,
  beep: false,
});

/** Phase 16: "Rahul: break ran over: …", the same words as the alert card. */
function workdayToast(
  p: OwnerSocketEventMap['workday:alert'],
  link: { to: string; label: string },
): ToastSpec {
  return {
    title: workdayAlertTitle(p.workdayKind, p.targetMinutes ?? null),
    body: `${p.name}: ${workdayAlertText(p.workdayKind, p.minutes, p.targetMinutes ?? null)}`,
    tone: 'alert',
    link,
    sticky: true,
  };
}

/** Notices the employee must act on stay until closed; "8 hours done" goes by itself. */
const NOTICE_STICKY: Record<WorkdayNoticeKind, boolean> = {
  BREAK_TIME_UP: true,
  EIGHT_HOURS: false,
  DAY_OVER_9H: true,
  BREAK_APPROVED: true,
  BREAK_REJECTED: true,
};

type OwnerEvent = {
  [K in keyof OwnerSocketEventMap]: { event: K; payload: OwnerSocketEventMap[K] };
}[keyof OwnerSocketEventMap];

type ClientEvent = {
  [K in keyof ClientSocketEventMap]: { event: K; payload: ClientSocketEventMap[K] };
}[keyof ClientSocketEventMap];

type EmployeeEvent = {
  [K in keyof EmployeeSocketEventMap]: { event: K; payload: EmployeeSocketEventMap[K] };
}[keyof EmployeeSocketEventMap];

export function ownerEffects(e: OwnerEvent): RealtimeEffects {
  switch (e.event) {
    case 'status:changed':
      return none('live');
    case 'idle:alert':
      return {
        invalidate: ['live', 'alerts', 'alerts-open'],
        toast: {
          title: 'Idle alert',
          body: `${e.payload.name}: ${IDLE_REASON_LABELS[e.payload.reason]}`,
          tone: 'alert',
          link: { to: '/owner/alerts', label: 'Open alerts' },
          sticky: true,
        },
        beep: true,
      };
    case 'security:alert':
      return {
        invalidate: ['alerts', 'alerts-open'],
        toast: {
          title: 'Security alert',
          body: e.payload.message,
          tone: 'alert',
          link: { to: '/owner/alerts', label: 'Open alerts' },
          sticky: true,
        },
        beep: true,
      };
    case 'tamper:alert':
      return {
        invalidate: ['alerts', 'alerts-open', 'restriction', 'employee-devices'],
        toast: {
          title: 'Restricted mode alert',
          body: `${e.payload.name}: ${TAMPER_KIND_LABELS[e.payload.tamperKind]}`,
          tone: 'alert',
          link: { to: '/owner/access-rules', label: 'Open Access rules' },
          sticky: true,
        },
        beep: true,
      };
    case 'workday:alert':
      return {
        invalidate: ['alerts', 'alerts-open'],
        toast: workdayToast(e.payload, { to: '/owner/alerts', label: 'Open alerts' }),
        beep: true,
      };
    case 'employee:registered':
      return {
        invalidate: ['employees', 'live'],
        toast: {
          title: 'New team member registered',
          body: `${e.payload.name} · ${e.payload.jobRole ?? 'No role'} · ${DEVICE_MODE_LABEL[e.payload.deviceMode]}`,
          tone: 'info',
          link: { to: `/owner/employees/${e.payload.userId}`, label: 'See team member' },
          sticky: false,
        },
        beep: false,
      };
    case 'update:new':
      // Green: something new to read (ids only on the socket, so no name or text here).
      return {
        invalidate: ['updates', 'updates-unread'],
        toast: {
          title: 'New update',
          body: 'A team member sent an update.',
          tone: 'message',
          link: { to: '/owner/updates', label: 'Open updates' },
          sticky: false,
        },
        beep: false,
      };
    // Phase 19: a client's project request (ids only) and a new client account.
    case 'request:new':
      return {
        invalidate: ['project-requests', 'clients'],
        toast: {
          title: 'New project request',
          body: 'A client sent a project request.',
          tone: 'info',
          link: { to: '/owner/clients', label: 'See requests' },
          sticky: false,
        },
        beep: false,
      };
    case 'client:registered':
      return {
        invalidate: ['clients'],
        toast: {
          title: 'New client registered',
          body: e.payload.companyName
            ? `${e.payload.name} · ${e.payload.companyName}`
            : e.payload.name,
          tone: 'info',
          link: { to: '/owner/clients?tab=clients', label: 'See clients' },
          sticky: false,
        },
        beep: false,
      };
    // Phase 18: ids only; the chat pages and the unread badge refetch (no toast: the badge says it).
    // 2026-12-16: or the owner deleted a chat (the list drops it; an open one says it is gone).
    case 'chat:message':
    case 'chat:deleted':
      return none('chats');
    // Phase 14: `task:changed` follows every status change and refreshes the same pages.
    case 'task:status-changed':
      return none();
    // Phase 14: a task was sent, changed status or was written (possibly by a sub-admin).
    case 'task:changed':
      return none('tasks', 'projects', 'project', 'completion');
    case 'alert:acked':
      return none('alerts', 'alerts-open');
    case 'alert:stored':
      return none('alerts', 'alerts-open', 'live');
  }
}

/** Phase 13: a sub-admin's team pages (the server sends team events only to sub-admins). */
export const TEAM_ACCESS_KEY = ['team-access'] as const;
export const TEAM_LIVE_KEY = ['team-live'] as const;
export const TEAM_ALERTS_KEY = ['team-alerts'] as const;
export const TEAM_OPEN_ALERTS_KEY = ['team-alerts-open'] as const;
export const TEAM_MEMBERS_KEY = ['team-members'] as const;
export const TEAM_ALERTS_PATH = '/me/team/alerts';

/** After a reconnect: events may have been missed while the socket was down. */
/** Phase 19: a client hears of chat messages and of the owner's answer to a request. */
export function clientEffects(e: ClientEvent): RealtimeEffects {
  switch (e.event) {
    case 'chat:message':
    case 'chat:deleted':
      return none('chats');
    case 'request:changed':
      return {
        invalidate: ['client-requests'],
        toast: {
          title: e.payload.status === 'ACCEPTED' ? 'Request accepted' : 'Request declined',
          // Green for good news; a declined request is plain information.
          body:
            e.payload.status === 'ACCEPTED'
              ? 'Leaders Key accepted your project request.'
              : 'Leaders Key answered your project request.',
          tone: e.payload.status === 'ACCEPTED' ? 'message' : 'info',
          link: { to: '/client', label: 'See requests' },
          sticky: false,
        },
        beep: false,
      };
  }
}

export function reconnectKeys(role: 'OWNER' | 'EMPLOYEE' | 'CLIENT'): string[] {
  if (role === 'CLIENT') return ['chats', 'client-requests'];
  return role === 'OWNER'
    ? [
        'clients',
        'project-requests',
        'live',
        'alerts',
        'alerts-open',
        'updates',
        'updates-unread',
        'tasks',
        'projects',
        'project',
        'completion',
        'chats',
      ]
    : [
        'chats',
        'my-tasks',
        'my-today',
        'my-hours',
        // Phase 16: break time, the extra-break request and today's notices.
        'my-workday',
        // Phase 15: a freelancer's "Working on" and a field worker's points today.
        'working-on',
        'my-field-day',
        // Phase 17: a slip may have been published meanwhile.
        'my-salary',
        'completion',
        'team-access',
        'team-live',
        'team-alerts',
        'team-alerts-open',
        'team-members',
        // Phase 14: a sub-admin's project and task pages.
        'projects',
        'project',
        'tasks',
      ];
}

export function employeeEffects(e: EmployeeEvent): RealtimeEffects {
  switch (e.event) {
    case 'task:assigned':
      return {
        // Phase 15: a freelancer's "Working on" choices change too.
        invalidate: ['my-tasks', 'working-on', 'completion'],
        toast: {
          title: 'New task assigned',
          // The owner or (Phase 14) a sub-admin may have sent it.
          body: 'You have a new task.',
          tone: 'info',
          link: { to: '/me/tasks', label: 'Open My tasks' },
          sticky: false,
        },
        beep: false,
      };
    // Phase 18: a new message in one of their chats (the badge and the open chat refetch).
    case 'chat:message':
    case 'chat:deleted':
      return none('chats');
    case 'session:changed':
      // Started or stopped in another tab or the desktop agent: refresh the timer at once, and
      // (Phase 15) "Working on", which a break or End day clears, and a field worker's points.
      // Phase 16: and the break picker (a break started or ended, a request was sent).
      return none('my-today', 'my-hours', 'working-on', 'my-field-day', 'my-workday');
    case 'workday:notice': {
      const text = workdayNoticeText(e.payload);
      const urgent = e.payload.kind === 'BREAK_TIME_UP';
      return {
        invalidate: ['my-workday'],
        toast: {
          title: text.title,
          body: text.body,
          tone: urgent ? 'alert' : 'info',
          link: { to: '/me', label: 'Open My Day' },
          sticky: NOTICE_STICKY[e.payload.kind],
        },
        beep: urgent,
      };
    }
    // A sub-admin's team (all but extra-break requests, which only the owner answers).
    case 'workday:alert':
      return {
        invalidate: ['team-alerts', 'team-alerts-open'],
        toast: workdayToast(e.payload, { to: TEAM_ALERTS_PATH, label: 'Open team alerts' }),
        beep: true,
      };
    // Phase 13: sub-admins only.
    case 'team:access-changed':
      // The owner granted or removed departments (or, Phase 14, gave or took back a project):
      // the menu and every team page change.
      return none(
        'team-access',
        'team-live',
        'team-alerts',
        'team-alerts-open',
        'team-members',
        'projects',
        'project',
        'tasks',
        'completion',
      );
    case 'status:changed':
      return none('team-live');
    case 'idle:alert':
      return {
        invalidate: ['team-live', 'team-alerts', 'team-alerts-open'],
        toast: {
          title: 'Idle alert',
          body: `${e.payload.name}: ${IDLE_REASON_LABELS[e.payload.reason]}`,
          tone: 'alert',
          link: { to: TEAM_ALERTS_PATH, label: 'Open team alerts' },
          sticky: true,
        },
        beep: true,
      };
    case 'tamper:alert':
      return {
        invalidate: ['team-alerts', 'team-alerts-open'],
        toast: {
          title: 'Restricted mode alert',
          body: `${e.payload.name}: ${TAMPER_KIND_LABELS[e.payload.tamperKind]}`,
          tone: 'alert',
          link: { to: TEAM_ALERTS_PATH, label: 'Open team alerts' },
          sticky: true,
        },
        beep: true,
      };
    case 'alert:acked':
      return none('team-alerts', 'team-alerts-open');
    case 'alert:stored':
      return none('team-alerts', 'team-alerts-open', 'team-live');
    // Phase 14, sub-admins only: tasks were sent or changed status somewhere.
    // Phase 14: a task they do, send or run changed (an edit by the owner reaches My tasks).
    case 'task:changed':
      return none('my-tasks', 'working-on', 'tasks', 'projects', 'project', 'completion');
    // Phase 17: the owner unlocked one of their slips to correct it.
    case 'salary:changed':
      return none('my-salary');
    // Phase 17: one of their slips was published (no amount in the event).
    case 'salary:published':
      return {
        invalidate: ['my-salary'],
        toast: {
          title: 'Salary slip ready',
          body: `Your slip for ${formatMonth(e.payload.month)} is ready.`,
          tone: 'info',
          link: { to: '/me/salary', label: 'Open My salary' },
          sticky: false,
        },
        beep: false,
      };
  }
}
