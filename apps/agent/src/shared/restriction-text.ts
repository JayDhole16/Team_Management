import type { RestrictionState } from '@lk/shared';

/** The tray and window line about restricted mode (company MacBooks only). */
export const RESTRICTION_LINE: Record<RestrictionState, string> = {
  ENFORCING: 'Restricted mode: on',
  LEARN: 'Restricted mode: log only',
  DRY_RUN: 'Restricted mode: log only (dry run)',
  OFF: 'Restricted mode: off',
  WAITING: 'Restricted mode: waiting for the rules',
  PAUSED: 'Restricted mode: paused (no work session)',
  NOT_APPLICABLE: 'Restricted mode: not used on this computer',
};

/** The Quit question while the website filter runs (the Mac's proxy points at the agent). */
export const QUIT_WITH_FILTER =
  'Websites stop working on this Mac until the agent is opened again.';
