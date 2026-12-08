import type { AgentRestrictionPolicy, RestrictionScope, RestrictionState } from '@lk/shared';

/** What the agent knows when it decides how restricted mode runs on this computer. */
export interface RestrictionInputs {
  platform: 'macos' | 'windows' | 'other';
  /**
   * The server's rules for this computer: `undefined` before any config arrived on this install,
   * `null` when the server sent none.
   */
  policy: AgentRestrictionPolicy | null | undefined;
  /** A valid, root-owned marker from the admin setup script exists. */
  companySetup: boolean;
  /** The macOS account named in the marker (null without a marker). */
  markerUser: string | null;
  /** The macOS account this agent runs as. */
  agentUser: string;
  /** The marker says log-only (the setup script without --enforce). */
  dryRun: boolean;
  /**
   * An employee is signed in here and a work session is running. Before Start day, on a break,
   * after End day and while signed out nothing is restricted or counted (decided 2026-12-08).
   */
  working: boolean;
  /**
   * Own laptop: this agent must never change the system proxy or close apps here (a development
   * build without LK_AGENT_DEV_OWN_SYSTEM=1, CLAUDE.md rule 6). It only logs.
   */
  ownSystemLocked: boolean;
}

export interface RestrictionDecision {
  state: RestrictionState;
  /** Which rules apply here (null: none, e.g. another OS). */
  scope: RestrictionScope | null;
  /** The marker names this account: the Mac's proxy points at the agent, so it must run. */
  userListed: boolean;
  /** Run the local website filter (pass-through unless `block`). */
  proxy: boolean;
  /** Own laptop: point the computer's proxy at the filter (put back when this goes false). */
  systemProxy: boolean;
  /** Compare apps and websites with the lists and record what is not on them. */
  log: boolean;
  /** Close apps and refuse websites that are not on the lists. */
  block: boolean;
  /** Watch for changed proxy settings (only where restricted mode is in use). */
  watchTamper: boolean;
}

const NOTHING = {
  proxy: false,
  systemProxy: false,
  log: false,
  block: false,
  watchTamper: false,
} as const;

/**
 * CLAUDE.md rule 5. Nothing is restricted outside a work session. Then:
 *
 * Company MacBook (macOS, a valid admin-setup marker naming this account): blocks when the
 * owner's mode is On and the Mac is not set up as log-only. The root helper points the Mac's
 * proxy at the agent all the time, so the filter runs in every state (pass-through when not
 * blocking) or there is no internet.
 *
 * Own laptop (every other Windows or macOS computer, Phase 10b): blocks when the own-laptop
 * mode the server computed (both switches On, current consent) is On. The agent points the
 * computer's proxy at its filter only while it runs and puts it back otherwise, so the laptop is
 * never left without internet.
 *
 * Pure, so every combination has a unit test.
 */
export function decideRestriction(i: RestrictionInputs): RestrictionDecision {
  if (i.platform === 'other') {
    return { state: 'NOT_APPLICABLE', scope: null, userListed: false, ...NOTHING };
  }
  const userListed =
    i.platform === 'macos' &&
    i.companySetup &&
    i.markerUser !== null &&
    i.markerUser === i.agentUser;
  return userListed ? decideCompany(i) : decideOwn(i);
}

function decideCompany(i: RestrictionInputs): RestrictionDecision {
  const at = { scope: 'COMPANY' as const, userListed: true };
  // The root helper points this account's proxy at the agent: the filter must run in every
  // state, passing everything through unless blocking, or there is no internet.
  const pass = { ...NOTHING, proxy: true };
  if (i.policy === undefined) return { state: 'WAITING', ...at, ...pass };
  if (i.policy === null) return { state: 'NOT_APPLICABLE', ...at, ...pass };
  switch (i.policy.mode) {
    case 'OFF':
      return { state: 'OFF', ...at, ...pass };
    case 'LEARN':
      if (!i.working) return { state: 'PAUSED', ...at, ...pass };
      return { state: 'LEARN', ...at, ...pass, log: true, watchTamper: true };
    case 'ENFORCE':
      // Paused: the filter passes everything through and nothing is counted or watched.
      if (!i.working) return { state: 'PAUSED', ...at, ...pass };
      return i.dryRun
        ? { state: 'DRY_RUN', ...at, ...pass, log: true, watchTamper: true }
        : { state: 'ENFORCING', ...at, ...pass, log: true, block: true, watchTamper: true };
  }
}

function decideOwn(i: RestrictionInputs): RestrictionDecision {
  const at = { scope: 'OWN' as const, userListed: false };
  // Nothing runs and nothing is changed on the laptop unless the rules say so.
  if (i.policy === undefined) return { state: 'WAITING', ...at, ...NOTHING };
  if (i.policy === null) return { state: 'NOT_APPLICABLE', ...at, ...NOTHING };
  const mode = i.policy.ownMode;
  if (mode === 'OFF') return { state: 'OFF', ...at, ...NOTHING };
  if (!i.working) return { state: 'PAUSED', ...at, ...NOTHING };
  if (i.ownSystemLocked) {
    // Development on someone's own account: the filter runs on 127.0.0.1 (try it with
    // `curl -x`) and logs, but the laptop's settings and apps are never touched.
    return { state: 'DRY_RUN', ...at, ...NOTHING, proxy: true, log: true };
  }
  const run = { ...NOTHING, proxy: true, systemProxy: true, log: true, watchTamper: true };
  return mode === 'LEARN'
    ? { state: 'LEARN', ...at, ...run }
    : { state: 'ENFORCING', ...at, ...run, block: true };
}
