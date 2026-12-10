import {
  IDLE_REASON_LABELS,
  TAMPER_KIND_LABELS,
  type EmployeeSocketEventMap,
  type OwnerSocketEventMap,
} from '@lk/shared';
import type { ToastSpec } from '../components/Toasts';
import { DEVICE_MODE_LABEL } from '../lib/labels';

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

type OwnerEvent = {
  [K in keyof OwnerSocketEventMap]: { event: K; payload: OwnerSocketEventMap[K] };
}[keyof OwnerSocketEventMap];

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
    case 'employee:registered':
      return {
        invalidate: ['employees', 'live'],
        toast: {
          title: 'New employee registered',
          body: `${e.payload.name} · ${e.payload.jobRole ?? 'No role'} · ${DEVICE_MODE_LABEL[e.payload.deviceMode]}`,
          tone: 'info',
          link: { to: `/owner/employees/${e.payload.userId}`, label: 'See employee' },
          sticky: false,
        },
        beep: false,
      };
    case 'update:new':
      return none('updates', 'updates-unread');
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
export function reconnectKeys(role: 'OWNER' | 'EMPLOYEE'): string[] {
  return role === 'OWNER'
    ? [
        'live',
        'alerts',
        'alerts-open',
        'updates',
        'updates-unread',
        'tasks',
        'projects',
        'project',
        'completion',
      ]
    : [
        'my-tasks',
        'my-today',
        'my-hours',
        // Phase 15: a freelancer's "Working on" and a field worker's points today.
        'working-on',
        'my-field-day',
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
    case 'session:changed':
      // Started or stopped in another tab or the desktop agent: refresh the timer at once, and
      // (Phase 15) "Working on", which a break or End day clears, and a field worker's points.
      return none('my-today', 'my-hours', 'working-on', 'my-field-day');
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
  }
}
