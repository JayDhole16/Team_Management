import type { AgentRestrictionPolicy, RestrictionMode } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { decideRestriction, type RestrictionInputs } from './decide';

const policy = (
  mode: RestrictionMode,
  ownMode: RestrictionMode = 'OFF',
): AgentRestrictionPolicy => ({
  mode,
  ownMode,
  apps: ['com.microsoft.VSCode'],
  windowsApps: [{ name: 'code.exe', publisher: 'Microsoft Corporation' }],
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
  ownSystemLocked: false,
};

/** An own laptop (Windows, nothing set up), own laptops On. */
const own: RestrictionInputs = {
  ...base,
  platform: 'windows',
  policy: policy('ENFORCE', 'ENFORCE'),
  companySetup: false,
  markerUser: null,
};

const platforms = ['macos', 'windows', 'other'] as const;
const modes = ['OFF', 'LEARN', 'ENFORCE'] as const;
const policies: (AgentRestrictionPolicy | null | undefined)[] = [undefined, null];
for (const m of modes) for (const o of modes) policies.push(policy(m, o));
const markerUsers = [null, 'neha', 'admin'];

/** Every combination of the inputs. */
function* allInputs(): Generator<RestrictionInputs> {
  for (const platform of platforms)
    for (const p of policies)
      for (const companySetup of [true, false])
        for (const markerUser of markerUsers)
          for (const dryRun of [true, false])
            for (const working of [true, false])
              for (const ownSystemLocked of [true, false])
                yield {
                  platform,
                  policy: p,
                  companySetup,
                  markerUser,
                  agentUser: 'neha',
                  dryRun,
                  working,
                  ownSystemLocked,
                };
}

const listedHere = (i: RestrictionInputs) =>
  i.platform === 'macos' && i.companySetup && i.markerUser === i.agentUser;

describe('decideRestriction: company MacBook', () => {
  it('blocks on a set-up company MacBook in the listed account with mode On', () => {
    expect(decideRestriction(base)).toEqual({
      state: 'ENFORCING',
      scope: 'COMPANY',
      userListed: true,
      proxy: true,
      systemProxy: false,
      log: true,
      block: true,
      watchTamper: true,
    });
  });

  it('a marker without a user name never matches', () => {
    expect(decideRestriction({ ...base, markerUser: null }).userListed).toBe(false);
  });

  it('in the listed account the filter always runs, else the Mac has no internet', () => {
    for (const p of policies)
      for (const dryRun of [true, false])
        for (const working of [true, false]) {
          const d = decideRestriction({ ...base, policy: p, dryRun, working });
          expect(d.proxy).toBe(true);
          // The root helper owns the Mac's proxy settings, never the agent.
          expect(d.systemProxy).toBe(false);
        }
  });

  it('outside a work session nothing is restricted, counted or watched (only passed through)', () => {
    for (const mode of ['LEARN', 'ENFORCE'] as const)
      for (const dryRun of [true, false]) {
        expect(
          decideRestriction({ ...base, policy: policy(mode), dryRun, working: false }),
        ).toEqual({
          state: 'PAUSED',
          scope: 'COMPANY',
          userListed: true,
          proxy: true,
          systemProxy: false,
          log: false,
          block: false,
          watchTamper: false,
        });
      }
    expect(decideRestriction({ ...base, policy: policy('OFF'), working: false }).state).toBe('OFF');
    expect(decideRestriction({ ...base, policy: undefined, working: false }).state).toBe('WAITING');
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
  });

  it('follows the company mode, never the own-laptop switch', () => {
    expect(decideRestriction({ ...base, policy: policy('ENFORCE', 'OFF') }).block).toBe(true);
    expect(decideRestriction({ ...base, policy: policy('OFF', 'ENFORCE') }).block).toBe(false);
  });

  it('mode Off, no rules yet, or no rules from the server: pass everything, log nothing', () => {
    expect(decideRestriction({ ...base, policy: policy('OFF') })).toMatchObject({
      state: 'OFF',
      log: false,
      block: false,
    });
    expect(decideRestriction({ ...base, policy: undefined }).state).toBe('WAITING');
    expect(decideRestriction({ ...base, policy: null })).toMatchObject({
      state: 'NOT_APPLICABLE',
      proxy: true,
      log: false,
    });
  });
});

describe('decideRestriction: own laptop (Phase 10b)', () => {
  it('blocks on Windows during a session when own laptops are On', () => {
    expect(decideRestriction(own)).toEqual({
      state: 'ENFORCING',
      scope: 'OWN',
      userListed: false,
      proxy: true,
      systemProxy: true,
      log: true,
      block: true,
      watchTamper: true,
    });
  });

  it('a Mac without the setup, or another account on a set-up Mac, is an own laptop', () => {
    for (const mac of [
      { platform: 'macos', companySetup: false, markerUser: null },
      { platform: 'macos', companySetup: true, markerUser: 'admin' },
    ] as const) {
      expect(decideRestriction({ ...own, ...mac })).toMatchObject({
        scope: 'OWN',
        state: 'ENFORCING',
        systemProxy: true,
      });
    }
  });

  it('follows the own-laptop mode from the server (already capped by the main mode)', () => {
    expect(decideRestriction({ ...own, policy: policy('ENFORCE', 'OFF') })).toEqual({
      state: 'OFF',
      scope: 'OWN',
      userListed: false,
      proxy: false,
      systemProxy: false,
      log: false,
      block: false,
      watchTamper: false,
    });
    expect(decideRestriction({ ...own, policy: policy('ENFORCE', 'LEARN') })).toMatchObject({
      state: 'LEARN',
      proxy: true,
      systemProxy: true,
      log: true,
      block: false,
      watchTamper: true,
    });
  });

  it('outside a work session, or before any rules, the laptop is left alone entirely', () => {
    for (const ownMode of modes) {
      const d = decideRestriction({ ...own, policy: policy('ENFORCE', ownMode), working: false });
      expect(d.proxy || d.systemProxy || d.log || d.block || d.watchTamper).toBe(false);
    }
    expect(decideRestriction({ ...own, policy: undefined })).toMatchObject({
      state: 'WAITING',
      proxy: false,
      systemProxy: false,
    });
    expect(decideRestriction({ ...own, policy: null }).state).toBe('NOT_APPLICABLE');
  });

  it('a development build on someone’s own account only logs and never touches the system', () => {
    expect(decideRestriction({ ...own, ownSystemLocked: true })).toEqual({
      state: 'DRY_RUN',
      scope: 'OWN',
      userListed: false,
      proxy: true,
      systemProxy: false,
      log: true,
      block: false,
      watchTamper: false,
    });
  });

  it('the Mac setup marker’s dry-run flag does not apply to an own laptop', () => {
    expect(decideRestriction({ ...own, dryRun: true }).block).toBe(true);
  });
});

describe('decideRestriction: invariants over every combination', () => {
  it('rule 5: blocks ONLY when every condition holds', () => {
    let blocking = 0;
    for (const i of allInputs()) {
      const d = decideRestriction(i);
      const p = i.policy;
      const company = listedHere(i) && p != null && p.mode === 'ENFORCE' && !i.dryRun && i.working;
      const ownLaptop =
        i.platform !== 'other' &&
        !listedHere(i) &&
        p != null &&
        p.ownMode === 'ENFORCE' &&
        !i.ownSystemLocked &&
        i.working;
      expect(d.block, JSON.stringify(i)).toBe(company || ownLaptop);
      if (d.block) blocking += 1;
    }
    expect(blocking).toBeGreaterThan(0);
  });

  it('logs, blocks, watches or changes the system proxy only during a work session', () => {
    for (const i of allInputs()) {
      const d = decideRestriction(i);
      if (!i.working) {
        expect(d.log || d.block || d.watchTamper || d.systemProxy, JSON.stringify(i)).toBe(false);
      }
    }
  });

  it('the system proxy is changed only on an own laptop, never by a locked dev build', () => {
    for (const i of allInputs()) {
      const d = decideRestriction(i);
      if (d.systemProxy) {
        expect(listedHere(i) || i.platform === 'other' || i.ownSystemLocked).toBe(false);
        // Never set without the filter that has to answer on that port.
        expect(d.proxy).toBe(true);
      }
    }
  });

  it('another OS is never touched', () => {
    for (const i of allInputs()) {
      if (i.platform !== 'other') continue;
      expect(decideRestriction(i)).toEqual({
        state: 'NOT_APPLICABLE',
        scope: null,
        userListed: false,
        proxy: false,
        systemProxy: false,
        log: false,
        block: false,
        watchTamper: false,
      });
    }
  });
});
