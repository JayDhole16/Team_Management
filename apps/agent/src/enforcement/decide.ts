import type { AgentRestrictionPolicy, RestrictionState } from '@lk/shared';

/** What the agent knows when it decides how restricted mode runs on this computer. */
export interface RestrictionInputs {
  platform: 'macos' | 'windows' | 'other';
  /**
   * The server's rules for this computer: `undefined` before any config arrived on this install,
   * `null` when the server sent none (not a company MacBook employee, or not macOS).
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
}

export interface RestrictionDecision {
  state: RestrictionState;
  /** The marker names this account: the Mac's proxy points at the agent, so it must run. */
  userListed: boolean;
  /** Run the local website filter (pass-through unless `block`). */
  proxy: boolean;
  /** Compare apps and websites with the lists and record what is not on them. */
  log: boolean;
  /** Close apps and refuse websites that are not on the lists. */
  block: boolean;
  /** Watch for changed proxy settings (only where restricted mode is in use). */
  watchTamper: boolean;
}

const NOTHING: Omit<RestrictionDecision, 'state' | 'userListed'> = {
  proxy: false,
  log: false,
  block: false,
  watchTamper: false,
};

/**
 * CLAUDE.md rule 5 and the decision of 2026-12-08: blocking happens ONLY when all of these hold:
 * the server sent rules (it does so only for COMPANY_MACBOOK employees on macOS), this is macOS,
 * the admin setup marker is valid, this macOS account is the one in the marker, the owner's mode
 * is On, and the Mac is not set up as log-only. Pure, so every combination has a unit test.
 */
export function decideRestriction(i: RestrictionInputs): RestrictionDecision {
  const userListed =
    i.platform === 'macos' &&
    i.companySetup &&
    i.markerUser !== null &&
    i.markerUser === i.agentUser;
  if (!userListed) return { state: 'NOT_APPLICABLE', userListed: false, ...NOTHING };

  // From here the root helper points this account's proxy at the agent: the filter must run in
  // every state, passing everything through unless blocking, or there is no internet.
  const pass = { ...NOTHING, proxy: true };
  if (i.policy === undefined) return { state: 'WAITING', userListed, ...pass };
  if (i.policy === null) return { state: 'NOT_APPLICABLE', userListed, ...pass };
  switch (i.policy.mode) {
    case 'OFF':
      return { state: 'OFF', userListed, ...pass };
    case 'LEARN':
      return { state: 'LEARN', userListed, ...pass, log: true, watchTamper: true };
    case 'ENFORCE':
      return i.dryRun
        ? { state: 'DRY_RUN', userListed, ...pass, log: true, watchTamper: true }
        : { state: 'ENFORCING', userListed, ...pass, log: true, block: true, watchTamper: true };
  }
}
