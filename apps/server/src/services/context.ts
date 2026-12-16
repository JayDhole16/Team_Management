import type { Env } from '../config/env';
import type { BackgroundQueue } from '../lib/background';
import type { Clock } from '../lib/clock';
import type { EventBus } from '../lib/events';
import { FailureLimiter } from '../lib/rate-limiter';
import type { PushSender } from '../lib/push-sender';
import type { LlmClient } from '../llm/types';
import type { DataAccess } from '../repositories';

export const RATE_LIMIT_WINDOW_MS = 15 * 60_000;
export const LOGIN_FAILURES_PER_IP = 10;
export const LOGIN_FAILURES_PER_ACCOUNT = 10;
export const CODE_FAILURES_PER_IP = 5;
/** AI calls per user in the window. The GPU is shared, so one user cannot queue it up. */
export const AI_CALLS_PER_USER = 60;
/** Progress updates sent per employee in the window, so the owner's inbox cannot be flooded. */
export const UPDATES_PER_USER = 30;
/** Idle events per employee in the window. The shortest idle interval is 5 min, so a real
 *  agent sends at most ~3; the cap stops a loop from flooding the owner with beeps. */
export const IDLE_EVENTS_PER_USER = 20;
/** Restricted-mode reports per agent in the window. A real agent sends at most one per sync
 *  (30 s), so about 30. */
export const RESTRICTION_REPORTS_PER_DEVICE = 60;
/** "Working on" changes per freelancer in the window (Phase 15); a person picks a few a day. */
export const WORKING_ON_PER_USER = 120;
/** Route-tracking batches per field worker in the window: one every 30 s is 30, plus the sends
 *  when work stops or the page is hidden (2026-12-11). */
export const TRACK_CALLS_PER_USER = 90;
/** Phase 18: chat messages a person may send per 15 minutes. */
export const CHAT_MESSAGES_PER_USER = 150;
/** Phase 19: project requests a client may send in the window. */
export const PROJECT_REQUESTS_PER_CLIENT = 20;
/** Phase 19 review: refused client registration attempts (email taken, weak password) per claim
 *  token, so a client code cannot be used to test which emails have accounts. */
export const CLIENT_REGISTRATION_FAILURES_PER_TOKEN = 10;

export interface Limiters {
  /** Failed logins per IP. */
  login: FailureLimiter;
  /** Failed logins per email, so guessing from many IPs is still capped. */
  loginAccount: FailureLimiter;
  /** Failed invite-code claims per IP, plus the global cap. */
  claim: FailureLimiter;
  /** Failed password-reset / face-rescan codes per IP. No global cap, so floods of
   *  wrong invite codes cannot block recovery for everyone. */
  recovery: FailureLimiter;
  /** Every /ai/* call per user (counted as an attempt whether it succeeds or not). */
  ai: FailureLimiter;
  /** Every progress update sent, per employee. */
  updates: FailureLimiter;
  /** Every idle event reported, per employee. */
  idleEvents: FailureLimiter;
  /** Every restricted-mode report, per device. */
  restrictionReports: FailureLimiter;
  /** Every "Working on" change, per freelancer. */
  workingOn: FailureLimiter;
  /** Route-tracking batches, per field worker. */
  track: FailureLimiter;
  /** Phase 18: chat messages sent, per person. */
  chat: FailureLimiter;
  projectRequests: FailureLimiter;
  clientRegistration: FailureLimiter;
}

export function createLimiters(env: Pick<Env, 'CLAIM_GLOBAL_FAILURE_CAP'>, now: Clock): Limiters {
  const perKey = (perKeyLimit: number, globalCap = Infinity) =>
    new FailureLimiter({ windowMs: RATE_LIMIT_WINDOW_MS, perKeyLimit, globalCap, now });
  return {
    login: perKey(LOGIN_FAILURES_PER_IP),
    loginAccount: perKey(LOGIN_FAILURES_PER_ACCOUNT),
    claim: perKey(CODE_FAILURES_PER_IP, env.CLAIM_GLOBAL_FAILURE_CAP),
    recovery: perKey(CODE_FAILURES_PER_IP),
    ai: perKey(AI_CALLS_PER_USER),
    updates: perKey(UPDATES_PER_USER),
    idleEvents: perKey(IDLE_EVENTS_PER_USER),
    restrictionReports: perKey(RESTRICTION_REPORTS_PER_DEVICE),
    workingOn: perKey(WORKING_ON_PER_USER),
    track: perKey(TRACK_CALLS_PER_USER),
    chat: perKey(CHAT_MESSAGES_PER_USER),
    projectRequests: perKey(PROJECT_REQUESTS_PER_CLIENT),
    clientRegistration: perKey(CLIENT_REGISTRATION_FAILURES_PER_TOKEN),
  };
}

/** Everything a service needs. Built once in buildApp and passed to every service call. */
export interface ServiceContext {
  data: DataAccess;
  env: Env;
  clock: Clock;
  bus: EventBus;
  limiters: Limiters;
  llm: LlmClient;
  /** Null when VAPID keys are not configured (push off). */
  push: PushSender | null;
  background: BackgroundQueue;
}
