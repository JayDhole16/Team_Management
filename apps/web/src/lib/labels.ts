import type {
  CodePurpose,
  CodeStatus,
  DayFlag,
  DeviceMode,
  JobRole,
  SessionEndReason,
  TaskPriority,
  TaskStatus,
  WorkType,
} from '@lk/shared';
import type { IconName } from '../components/icons';
import type { Tone } from '../components/ui';

export const DEVICE_MODE_LABEL: Record<DeviceMode, string> = {
  COMPANY_MACBOOK: 'Company MacBook',
  PERSONAL: 'Personal laptop',
};

export const WORK_TYPE_LABEL: Record<WorkType, string> = {
  OFFICE: 'Office worker',
  FIELD: 'Field worker',
  FREELANCER: 'Freelancer',
};

/** Short badge text on cards; office workers (the usual case) get no badge. */
export const WORK_TYPE_BADGE: Record<WorkType, string | null> = {
  OFFICE: null,
  FIELD: 'Field',
  FREELANCER: 'Freelancer',
};

/** One help line per work type (Add employee, employee settings). */
export const WORK_TYPE_HELP: Record<WorkType, string> = {
  OFFICE:
    'Works on a computer with the desktop agent. Hours, idle checks and Access rules as usual.',
  FIELD:
    'Works outside on their phone, with no desktop agent. Hours count from Start day; the location is saved at Start day, check-ins and End day.',
  FREELANCER:
    'Uses the desktop agent, but nothing is ever blocked. Picks the task they work on, so you see hours and a price per task.',
};

export const CODE_PURPOSE_LABEL: Record<CodePurpose, string> = {
  INVITE: 'New team member',
  PASSWORD_RESET: 'Password reset',
  FACE_RESCAN: 'Face re-scan',
  CLIENT_INVITE: 'New client',
};

export const CODE_STATUS: Record<CodeStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Waiting', tone: 'blue' },
  CLAIMED: { label: 'Registering', tone: 'amber' },
  USED: { label: 'Used', tone: 'green' },
  EXPIRED: { label: 'Expired', tone: 'grey' },
  REVOKED: { label: 'Revoked', tone: 'grey' },
};

export const DAY_FLAG_TEXT: Record<DayFlag, string> = {
  OFFLINE_GAP: 'Part of this day was sent late by the desktop agent (it was offline).',
  // Office and freelancers: no agent heartbeat; field workers (Phase 15): never ended.
  MAX_DURATION_CLOSE:
    'A session was not ended and was closed automatically after 12 hours. Check this day.',
  AGENT_NOT_RUNNING:
    'Work was started without the desktop agent running. That time is not counted.',
};

export const END_REASON_LABEL: Record<SessionEndReason, string> = {
  MANUAL_STOP: 'Stopped (break)',
  AUTO_CLOSED: 'Agent went quiet',
  LOGOUT: 'Logged out',
  DEACTIVATED: 'Account deactivated',
  MAX_DURATION: 'Closed automatically after 12 h',
  END_OF_DAY: 'Ended the day',
};

export function roleLabel(roles: JobRole[] | undefined, id: string | null): string {
  if (!id) return 'No role';
  return roles?.find((r) => r.id === id)?.label ?? '…';
}

/** Pending yellow (waiting), In progress blue, Blocked red, Completed green (2026-12-23). */
export const TASK_STATUS: Record<TaskStatus, { label: string; tone: Tone; icon: IconName }> = {
  PENDING: { label: 'Pending', tone: 'amber', icon: 'pending' },
  IN_PROGRESS: { label: 'In progress', tone: 'blue', icon: 'inProgress' },
  BLOCKED: { label: 'Blocked', tone: 'red', icon: 'blocked' },
  COMPLETED: { label: 'Completed', tone: 'green', icon: 'completion' },
};

export const PRIORITY: Record<TaskPriority, { label: string; tone: Tone }> = {
  HIGH: { label: 'High priority', tone: 'red' },
  MEDIUM: { label: 'Medium priority', tone: 'amber' },
  LOW: { label: 'Low priority', tone: 'grey' },
};

export const PRIORITY_OPTIONS: { value: TaskPriority; label: string }[] = [
  { value: 'HIGH', label: 'High' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'LOW', label: 'Low' },
];
