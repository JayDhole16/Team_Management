import type { RestrictionState } from '@lk/shared';
import type { AgentViewState, RestrictionView } from './ipc-contract';

/** The tray and window line about restricted mode (company MacBooks and own laptops). */
export const RESTRICTION_LINE: Record<RestrictionState, string> = {
  ENFORCING: 'Restricted mode: on',
  LEARN: 'Restricted mode: log only',
  DRY_RUN: 'Restricted mode: log only (dry run)',
  OFF: 'Restricted mode: off',
  WAITING: 'Restricted mode: waiting for the rules',
  PAUSED: 'Restricted mode: paused (no work session)',
  NOT_APPLICABLE: 'Restricted mode: not used on this computer',
};

/**
 * The line to show: a freelancer is never restricted (Phase 15), whatever the computer. A set-up
 * company MacBook keeps its website filter running, letting everything through.
 */
export function restrictionLine(state: Pick<AgentViewState, 'restricted' | 'workType'>): string {
  if (state.workType === 'FREELANCER') return 'Restricted mode: not used (freelancer)';
  return RESTRICTION_LINE[state.restricted.state];
}

/** The Quit question while the website filter runs on a company MacBook (the Mac's proxy
 *  points at the agent all the time). */
export const QUIT_WITH_FILTER =
  'Websites stop working on this Mac until the agent is opened again.';

/** The Quit question during a work session with restricted mode on an own laptop (Phase 10b). */
export const QUIT_OWN =
  'Your normal internet settings come back, and the owner is told the agent was closed during a work session.';

/** Quitting would leave this account without websites (company MacBook only). */
export const quitStopsWebsites = (v: RestrictionView): boolean =>
  v.scope === 'COMPANY' && v.filterOn;

/** Restricted mode is checking this own laptop now (a work session with the mode not Off). */
export const ownRestrictionActive = (v: RestrictionView): boolean =>
  v.scope === 'OWN' && (v.state === 'ENFORCING' || v.state === 'LEARN' || v.state === 'DRY_RUN');
