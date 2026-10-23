import type { HeartbeatState } from '@lk/shared';

/**
 * The state sent with each heartbeat (decided with the user 2026-10-20, extended in Phase 9):
 * - AWAY while "Are you there?" waits for an answer (a failed idle check);
 * - IDLE when the screen is locked, or there was no keyboard or mouse input for the employee's
 *   own idle interval and no background work (a render or export, PRD Q7);
 * - otherwise ACTIVE.
 * The owner sees Idle on Live status and the time counts as idle time (shown, never deducted,
 * PRD Q1).
 */
export function heartbeatState(input: {
  idleSec: number;
  locked: boolean;
  idleIntervalMin: number;
  background?: boolean;
  awaitingAnswer?: boolean;
}): HeartbeatState {
  if (input.awaitingAnswer) return 'AWAY';
  if (input.locked) return 'IDLE';
  if (input.background) return 'ACTIVE';
  return input.idleSec >= input.idleIntervalMin * 60 ? 'IDLE' : 'ACTIVE';
}
