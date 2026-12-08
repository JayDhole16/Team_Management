import type { DayStatus } from '@lk/shared';
import type { AgentViewState } from './ipc-contract';

/** Today's state for the tray and window: an open session always means WORKING. */
export function viewDayStatus(state: Pick<AgentViewState, 'session' | 'day'>): DayStatus {
  if (state.session) return 'WORKING';
  const status = state.day?.status ?? 'NOT_STARTED';
  return status === 'WORKING' ? 'PAUSED' : status;
}

/**
 * Counted seconds of the open session, on the server's clock (same as the web timer). Zero until
 * the server has this agent's first heartbeat: time counts only while the agent runs.
 */
export function sessionSeconds(
  state: Pick<AgentViewState, 'session' | 'serverOffsetMs'>,
  nowMs: number,
): number | null {
  if (!state.session) return null;
  if (!state.session.countedFrom) return 0;
  const from = Date.parse(state.session.countedFrom);
  return Math.max(0, (nowMs + state.serverOffsetMs - from) / 1000);
}

/** "2h 05m", or "14m" under an hour (tray). */
export function formatDuration(totalSec: number): string {
  const minutes = Math.max(0, Math.floor(totalSec / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

/** "2:05:09" (window timer). */
export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
