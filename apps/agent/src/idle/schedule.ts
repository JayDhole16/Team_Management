/**
 * When the next idle check is due (PRD A-4, O-7). Checks run only while working; none while
 * "Are you there?" is open (one alert per absence, decided 2026-10-23). The clock restarts
 * (`anchor`) when work starts, after every check and when the prompt is dismissed, so the
 * next check comes one full interval later. The interval is read at every tick, so an owner
 * change applies at the agent's next sync.
 */
export interface CheckDueInput {
  working: boolean;
  promptOpen: boolean;
  /** A check is already running. */
  checking: boolean;
  /** ms since epoch of the last start/check/dismissal; null = not anchored yet. */
  anchorMs: number | null;
  intervalMin: number;
  nowMs: number;
}

export function isCheckDue(i: CheckDueInput): boolean {
  if (!i.working || i.promptOpen || i.checking || i.anchorMs === null) return false;
  return i.nowMs - i.anchorMs >= i.intervalMin * 60_000;
}

/** Ms until the next check (for the tray and logs); null when none is planned. */
export function msUntilCheck(i: CheckDueInput): number | null {
  if (!i.working || i.promptOpen || i.anchorMs === null) return null;
  return Math.max(0, i.anchorMs + i.intervalMin * 60_000 - i.nowMs);
}
