import { z } from 'zod';
import { WorkdayStateSchema } from './workday';

export const SessionEndReasonSchema = z.enum([
  'MANUAL_STOP',
  'AUTO_CLOSED',
  'LOGOUT',
  'DEACTIVATED',
  'MAX_DURATION',
  'END_OF_DAY',
]);
export type SessionEndReason = z.infer<typeof SessionEndReasonSchema>;

export const HeartbeatStateSchema = z.enum(['ACTIVE', 'IDLE', 'AWAY']);
export type HeartbeatState = z.infer<typeof HeartbeatStateSchema>;

/** A work session. The timer is derived from `startedAt` (server time), never kept on the client. */
export const WorkSessionSchema = z.object({
  id: z.uuid(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  endReason: SessionEndReasonSchema.nullable(),
  lastHeartbeatAt: z.iso.datetime().nullable(),
  /**
   * Work time counts only while the desktop agent runs (decided 2026-12-08): from the start when
   * the agent was running then, otherwise from its first heartbeat. Null: the agent has not run
   * in this session yet, so none of it counts. Defaults to null for an older server's answer.
   */
  countedFrom: z.iso.datetime().nullable().default(null),
});
export type WorkSession = z.infer<typeof WorkSessionSchema>;

/**
 * The employee's working day (Asia/Kolkata), decided with the user 2026-10-21:
 * - NOT_STARTED: no work today yet. Nothing starts by itself; the employee presses Start day.
 * - WORKING: a session is open.
 * - PAUSED: worked today, not running now (break, logout, agent went quiet).
 * - ENDED: the employee pressed End day (and has not started again since).
 */
export const DayStatusSchema = z.enum(['NOT_STARTED', 'WORKING', 'PAUSED', 'ENDED']);
export type DayStatus = z.infer<typeof DayStatusSchema>;

export const DayInfoSchema = z.object({
  status: DayStatusSchema,
  /** When End day was pressed (ENDED only). */
  endedAt: z.iso.datetime().nullable(),
  /** Worked time today so far (idle not deducted). */
  todaySec: z.number().int().min(0),
});
export type DayInfo = z.infer<typeof DayInfoSchema>;

/** `serverTime` lets the client correct for its own clock when showing the timer. */
export const SessionCurrentSchema = z.object({
  session: WorkSessionSchema.nullable(),
  serverTime: z.iso.datetime(),
});
export type SessionCurrent = z.infer<typeof SessionCurrentSchema>;

/** 12 h of heartbeats every 30 s, so a full offline queue fits in one request. */
export const HEARTBEAT_BATCH_MAX = 1500;

export const HeartbeatSchema = z
  .object({
    /** Client time. Back-dated heartbeats (offline queue) are accepted up to 12 h old. */
    at: z.iso.datetime({ offset: true }),
    state: HeartbeatStateSchema,
  })
  .strict();
export type Heartbeat = z.infer<typeof HeartbeatSchema>;

export const HeartbeatBatchBodySchema = z
  .object({ heartbeats: z.array(HeartbeatSchema).min(1).max(HEARTBEAT_BATCH_MAX) })
  .strict();
export type HeartbeatBatchBody = z.infer<typeof HeartbeatBatchBodySchema>;

export const HeartbeatResultSchema = z.object({
  /** Stored and merged into a session. */
  accepted: z.number().int(),
  /** Too old, in the future, or outside any session (e.g. during a break). */
  ignored: z.number().int(),
  session: WorkSessionSchema.nullable(),
  /** Changes when the agent's settings change; the agent then fetches GET /agent/config. */
  configRev: z.string(),
  /** Phase 16: breaks and notices of today (null from an older server). */
  workday: WorkdayStateSchema.nullable().default(null),
});
export type HeartbeatResult = z.infer<typeof HeartbeatResultSchema>;
