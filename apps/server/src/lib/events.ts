import { EventEmitter } from 'node:events';
import type {
  Alert,
  DeviceMode,
  LiveStatus,
  SecurityAlertKind,
  TaskStatus,
  WorkdayNoticeKind,
  WorkType,
} from '@lk/shared';

/**
 * In-process events. `realtime/socket.ts` forwards the owner/employee ones over Socket.IO
 * (ids and names only), `services/push.service.ts` turns `alert:created` into phone pushes.
 */
export interface AppEvents {
  'employee:registered': {
    userId: string;
    name: string;
    email: string;
    phone: string;
    jobRoleId: string;
    deviceMode: DeviceMode;
    workType: WorkType;
    at: string;
  };
  /** Phase 19: a client registered with an owner-issued code. */
  'client:registered': {
    userId: string;
    name: string;
    companyName: string | null;
    at: string;
  };
  /** Phase 19: a client sent a project request (the owner hears of it; never the text). */
  'request:new': { requestId: string; clientName: string; at: string };
  /** Phase 19: the owner accepted or declined a request (the client hears of it). */
  'request:changed': {
    requestId: string;
    clientId: string;
    status: 'ACCEPTED' | 'DECLINED';
    at: string;
  };
  /** Raised by the code, login and registration services. Stored as an alert, then
   *  announced as `alert:created`. `message` is written by the server, never user text. */
  'security:alert': {
    kind: SecurityAlertKind;
    message: string;
    at: string;
  };
  /** A task was sent (or re-sent) to an employee. Phase 7 shows the employee a toast. */
  'task:assigned': {
    taskId: string;
    assigneeId: string;
    previousAssigneeId: string | null;
    at: string;
  };
  /** The employee changed a task's status. Phase 7 updates the owner's board live. */
  'task:status-changed': {
    taskId: string;
    assigneeId: string;
    from: TaskStatus;
    to: TaskStatus;
    at: string;
  };
  /** An employee sent a progress update. Phase 7 refreshes the owner's unread count live.
   *  Ids only: the text never goes on the bus. */
  'update:sent': {
    updateId: string;
    employeeId: string;
    at: string;
  };
  /** A new idle or security alert was stored (owner toast, beep, push). */
  'alert:created': { alert: Alert };
  /** The owner acknowledged alerts (other owner tabs and phones update). */
  'alert:acked': { at: string };
  /** Something that can change an employee's live status happened (session, heartbeat,
   *  idle alert). The live tracker recomputes and emits `status:changed` if it changed. */
  'presence:changed': { userId: string };
  /** `departmentId` (from the job role) routes it to that department's sub-admins too. */
  'status:changed': {
    userId: string;
    departmentId: string | null;
    status: LiveStatus;
    agentRunning: boolean;
    at: string;
  };
  /** The employee's open session started or ended (web, agent, auto-close, replayed heartbeats).
   *  Their own browser tabs refresh the timer at once (`session:changed` to `user:<id>`). */
  'session:changed': { userId: string; at: string };
  /**
   * Phase 18: a chat message was stored. Never the text: the sockets get ids, the push only the
   * sender's name (and the project's title for a group). `memberIds`: the chat's people besides
   * the owner of a project group (the owner hears of every chat on the socket).
   */
  'chat:message': {
    chatId: string;
    senderId: string;
    senderName: string;
    projectTitle: string | null;
    memberIds: string[];
    ownerIsMember: boolean;
    at: string;
  };
  /** 2026-12-16: the owner deleted a chat (or erased a client with their chats). Ids only. */
  'chat:deleted': { chatId: string; memberIds: string[]; at: string };
  /** Phase 17: one of the employee's slips was published (month only, never an amount). */
  'salary:published': { userId: string; month: string };
  /** Phase 17: the owner unlocked one of the employee's slips (month only). */
  'salary:changed': { userId: string; month: string };
  /** Phase 16: a reminder or notice for the employee (their tabs show a toast; the desktop
   *  agent reads it from its next config or heartbeat answer). */
  'workday:notice': {
    userId: string;
    kind: WorkdayNoticeKind;
    minutes: number | null;
    at: string;
  };
  /** Every login of this user ended (password reset, token reuse, deactivation): their open
   *  sockets are closed at once, owner sockets included. */
  'user:signed-out': { userId: string };
  /** Phase 13: which departments this employee is a sub-admin of changed (owner edit, removal,
   *  a department archived or brought back). Their sockets change rooms and the web refetches. */
  'team:access-changed': { userId: string };
  /**
   * Phase 14: the owner or a sub-admin wrote, edited or deleted a task, or made or edited a
   * project (`taskId` null). Announced as `task:changed` to whoever sees it. `userIds` adds people
   * the database no longer knows of (the writer of a deleted task). Ids only.
   */
  'work:changed': {
    taskId: string | null;
    projectId: string | null;
    userIds: string[];
    at: string;
  };
}

export interface EventBus {
  emit<K extends keyof AppEvents>(event: K, payload: AppEvents[K]): void;
  on<K extends keyof AppEvents>(event: K, listener: (payload: AppEvents[K]) => void): () => void;
}

export function createEventBus(): EventBus {
  const emitter = new EventEmitter();
  return {
    emit(event, payload) {
      emitter.emit(event, payload);
    },
    on(event, listener) {
      emitter.on(event, listener);
      return () => emitter.off(event, listener);
    },
  };
}
