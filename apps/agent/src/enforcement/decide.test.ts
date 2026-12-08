import type { AgentRestrictionPolicy, RestrictionMode } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { decideRestriction, type RestrictionInputs } from './decide';

const policy = (mode: RestrictionMode): AgentRestrictionPolicy => ({
  mode,
  apps: ['com.microsoft.VSCode'],
  domains: ['github.com'],
});

const base: RestrictionInputs = {
  platform: 'macos',
  policy: policy('ENFORCE'),
  companySetup: true,
  markerUser: 'neha',
  agentUser: 'neha',
  dryRun: false,
  working: true,
};

const platforms = ['macos', 'windows', 'other'] as const;
const policies = [undefined, null, policy('OFF'), policy('LEARN'), policy('ENFORCE')];
const markerUsers = [null, 'neha', 'admin'];

/** Every combination of the inputs. */
function* allInputs(): Generator<RestrictionInputs> {
  for (const platform of platforms)
    for (const p of policies)
      for (const companySetup of [true, false])
        for (const markerUser of markerUsers)
          for (const dryRun of [true, false])
            for (const working of [true, false])
              yield {
                platform,
                policy: p,
                companySetup,
                markerUser,
                agentUser: 'neha',
                dryRun,
                working,
              };
}

describe('decideRestriction', () => {
  it('blocks on a set-up company MacBook in the listed account with mode On', () => {
    expect(decideRestriction(base)).toEqual({
      state: 'ENFORCING',
      userListed: true,
      proxy: true,
      log: true,
      block: true,
      watchTamper: true,
    });
  });

  it('rule 5 invariant: blocks ONLY when every condition holds', () => {
    let blocking = 0;
    for (const i of allInputs()) {
      const d = decideRestriction(i);
      const all =
        i.platform === 'macos' &&
        i.companySetup &&
        i.markerUser === i.agentUser &&
        i.policy !== null &&
        i.policy !== undefined &&
        i.policy.mode === 'ENFORCE' &&
        !i.dryRun &&
        i.working;
      expect(d.block, JSON.stringify(i)).toBe(all);
      if (d.block) blocking += 1;
    }
    expect(blocking).toBe(1);
  });

  it('never touches anything off macOS, without the setup, or in another account', () => {
    for (const i of allInputs()) {
      const notThisMac = i.platform !== 'macos' || !i.companySetup || i.markerUser !== i.agentUser;
      if (!notThisMac) continue;
      expect(decideRestriction(i), JSON.stringify(i)).toEqual({
        state: 'NOT_APPLICABLE',
        userListed: false,
        proxy: false,
        log: false,
        block: false,
        watchTamper: false,
      });
    }
  });

  it('a marker without a user name never matches', () => {
    expect(decideRestriction({ ...base, markerUser: null }).userListed).toBe(false);
  });

  it('in the listed account the filter always runs, else the Mac has no internet', () => {
    for (const p of policies)
      for (const dryRun of [true, false])
        for (const working of [true, false]) {
          expect(decideRestriction({ ...base, policy: p, dryRun, working }).proxy).toBe(true);
        }
  });

  it('outside a work session nothing is restricted, counted or watched (only passed through)', () => {
    for (const mode of ['LEARN', 'ENFORCE'] as const)
      for (const dryRun of [true, false]) {
        expect(
          decideRestriction({ ...base, policy: policy(mode), dryRun, working: false }),
        ).toEqual({
          state: 'PAUSED',
          userListed: true,
          proxy: true,
          log: false,
          block: false,
          watchTamper: false,
        });
      }
    // Mode Off stays Off; no rules yet stays waiting.
    expect(decideRestriction({ ...base, policy: policy('OFF'), working: false }).state).toBe('OFF');
    expect(decideRestriction({ ...base, policy: undefined, working: false }).state).toBe('WAITING');
  });

  it('logs or blocks only during a work session', () => {
    for (const i of allInputs()) {
      const d = decideRestriction(i);
      if (!i.working) {
        expect(d.log || d.block || d.watchTamper, JSON.stringify(i)).toBe(false);
      }
    }
  });

  it('log only: learn mode, or mode On on a Mac set up as dry-run', () => {
    expect(decideRestriction({ ...base, policy: policy('LEARN') })).toMatchObject({
      state: 'LEARN',
      log: true,
      block: false,
      watchTamper: true,
    });
    expect(decideRestriction({ ...base, dryRun: true })).toMatchObject({
      state: 'DRY_RUN',
      log: true,
      block: false,
    });
    expect(decideRestriction({ ...base, policy: policy('LEARN'), dryRun: true }).state).toBe(
      'LEARN',
    );
  });

  it('mode Off, no rules yet, or rules withheld by the server: pass everything, log nothing', () => {
    expect(decideRestriction({ ...base, policy: policy('OFF') })).toMatchObject({
      state: 'OFF',
      log: false,
      block: false,
      watchTamper: false,
    });
    expect(decideRestriction({ ...base, policy: undefined })).toMatchObject({
      state: 'WAITING',
      log: false,
      block: false,
    });
    // E.g. the owner changed the employee to Personal laptop: never restricted.
    expect(decideRestriction({ ...base, policy: null })).toMatchObject({
      state: 'NOT_APPLICABLE',
      proxy: true,
      log: false,
      block: false,
    });
  });
});
