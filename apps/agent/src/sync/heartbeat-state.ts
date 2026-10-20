import type { HeartbeatState } from '@lk/shared';

/**
 * The state sent with each heartbeat until the Phase 9 idle check exists (decided with the
 * user, 2026-10-20): IDLE when the screen is locked or there was no keyboard or mouse input for
 * the employee's own idle interval; otherwise ACTIVE. The owner sees Idle on Live status and the
 * time counts as idle time (shown, never deducted, PRD Q1). No beep: that is Phase 9.
 */
export function heartbeatState(input: {
  idleSec: number;
  locked: boolean;
  idleIntervalMin: number;
}): HeartbeatState {
  if (input.locked) return 'IDLE';
  return input.idleSec >= input.idleIntervalMin * 60 ? 'IDLE' : 'ACTIVE';
}
