import type { AgentRestrictionPolicy, RestrictionReportInput } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { RestrictionController, type ControllerDeps } from './controller';
import type { MachineSetup } from './machine';
import { createFakeEnforcementOs } from './os';
import { RestrictionOutbox } from './outbox';
import type { FilterProxy, ProxyJudge, ProxyStart } from './proxy';

const AGENT = '/Applications/Leaders Key Agent.app';
const SCUTIL_OK = `<dictionary> {
  HTTPEnable : 1
  HTTPPort : 28100
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 28100
  HTTPSProxy : 127.0.0.1
}`;
const SCUTIL_OFF = `<dictionary> {
  HTTPEnable : 0
  HTTPSEnable : 0
}`;

const policy = (mode: AgentRestrictionPolicy['mode']): AgentRestrictionPolicy => ({
  mode,
  apps: ['com.microsoft.VSCode'],
  domains: ['github.com'],
});

const SET_UP: MachineSetup = {
  companySetup: true,
  user: 'neha',
  port: 28100,
  dryRun: false,
  problem: null,
};
const NOT_SET_UP: MachineSetup = {
  companySetup: false,
  user: null,
  port: 28100,
  dryRun: true,
  problem: null,
};

class FakeProxy implements FilterProxy {
  listening = false;
  starts = 0;
  next: ProxyStart = 'listening';
  constructor(
    readonly port: number,
    readonly judge: ProxyJudge,
  ) {}
  async start() {
    this.starts += 1;
    if (this.next === 'listening') this.listening = true;
    return this.next;
  }
  async stop() {
    this.listening = false;
  }
}

function setup(
  options: {
    machine?: MachineSetup;
    cache?: unknown;
    platform?: ControllerDeps['platform'];
    /** A work session is running (the default); only then is anything restricted or counted. */
    working?: boolean;
  } = {},
) {
  let now = new Date('2026-12-08T05:00:00.000Z');
  let machine = options.machine ?? SET_UP;
  let cacheData: unknown = options.cache;
  let outboxData: unknown;
  const os = createFakeEnforcementOs({ console: 'neha', scutil: SCUTIL_OK });
  const proxies: FakeProxy[] = [];
  const notices: string[] = [];
  const logs: unknown[] = [];
  const outbox = new RestrictionOutbox(
    { load: () => outboxData, save: (d) => (outboxData = structuredClone(d)) },
    () => now,
  );
  const controller = new RestrictionController({
    platform: options.platform ?? 'macos',
    agentUser: 'neha',
    readMachine: () => machine,
    os,
    agentBundle: AGENT,
    alwaysHosts: ['work.example.com'],
    outbox,
    cache: { load: () => cacheData, save: (c) => (cacheData = structuredClone(c)) },
    notices: {
      appWillClose: (label, seconds) => notices.push(`app ${label} ${seconds}`),
      appCloseCancelled: () => notices.push('app close cancelled'),
      siteBlocked: (host) => notices.push(`site ${host}`),
    },
    createProxy: (port, judge) => {
      const p = new FakeProxy(port, judge);
      proxies.push(p);
      return p;
    },
    now: () => now,
    // Timers are driven by hand (evaluate / guardTick).
    scheduler: { every: () => () => undefined },
    log: (message, meta) => logs.push({ message, meta }),
  });
  controller.setWorking(options.working ?? true);
  return {
    controller,
    os,
    proxies,
    notices,
    logs,
    outbox,
    proxy: () => proxies[proxies.length - 1],
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    setMachine: (m: MachineSetup) => (machine = m),
    cache: () => cacheData,
    report: () => controller.pendingReport() as RestrictionReportInput,
  };
}

describe('RestrictionController', () => {
  it('blocks a website not on the list and lets listed and server sites through', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.view()).toEqual({ state: 'ENFORCING', filterOn: true });
    const judge = t.proxy()?.judge;
    expect(judge?.allow('api.github.com')).toBe(true);
    expect(judge?.allow('work.example.com')).toBe(true);
    expect(judge?.allow('youtube.com')).toBe(false);
    expect(judge?.allow('youtube.com')).toBe(false);
    expect(t.notices).toEqual(['site youtube.com']);
    // Counted once a minute per site, not per connection.
    expect(t.report().attempts).toEqual([
      expect.objectContaining({ kind: 'DOMAIN', value: 'youtube.com', blocked: true, count: 1 }),
    ]);
  });

  it('learn mode lets everything through and logs what would be blocked', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('LEARN'));
    await t.controller.evaluate();
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
    expect(t.notices).toEqual([]);
    expect(t.report().attempts).toEqual([
      expect.objectContaining({ value: 'youtube.com', blocked: false }),
    ]);
    expect(t.report().status.state).toBe('LEARN');
  });

  it('a Mac set up as dry-run never blocks, even with mode On', async () => {
    const t = setup({ machine: { ...SET_UP, dryRun: true } });
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.view().state).toBe('DRY_RUN');
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
  });

  it('rule 5: no setup marker means no filter, no app checks, nothing logged', async () => {
    const t = setup({ machine: NOT_SET_UP });
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    t.os.processes = [{ pid: 200, bundlePath: '/Applications/Spotify.app' }];
    await t.controller.guardTick();
    expect(t.proxies).toEqual([]);
    expect(t.os.signals).toEqual([]);
    expect(t.controller.status()).toEqual({
      platform: 'macos',
      companySetup: false,
      userListed: false,
      dryRun: true,
      state: 'NOT_APPLICABLE',
      proxyOk: null,
    });
  });

  it('another macOS account on the company Mac is not restricted', async () => {
    const t = setup({ machine: { ...SET_UP, user: 'someone-else' } });
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.status()).toMatchObject({ companySetup: true, userListed: false });
    expect(t.proxies).toEqual([]);
  });

  it('on Windows it only reports its status', async () => {
    const t = setup({ platform: 'windows', machine: NOT_SET_UP });
    await t.controller.start();
    expect(t.report().status).toEqual({
      platform: 'windows',
      companySetup: false,
      userListed: false,
      dryRun: true,
      state: 'NOT_APPLICABLE',
      proxyOk: null,
    });
  });

  it('warns about a disallowed app, then closes it; allowed and system apps are left alone', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    t.os.processes = [
      { pid: 200, bundlePath: '/Applications/Spotify.app' },
      { pid: 300, bundlePath: '/Applications/Visual Studio Code.app' },
      { pid: 400, bundlePath: '/System/Library/CoreServices/Finder.app' },
      { pid: 500, bundlePath: AGENT },
    ];
    t.os.info = {
      '/Applications/Spotify.app': { bundleId: 'com.spotify.client' },
      '/Applications/Visual Studio Code.app': { bundleId: 'com.microsoft.VSCode' },
    };
    await t.controller.guardTick();
    expect(t.notices).toEqual(['app Spotify 30']);
    t.advance(30_000);
    await t.controller.guardTick();
    expect(t.os.signals).toEqual([{ pid: 200, signal: 'SIGTERM' }]);
    expect(t.os.processes.map((p) => p.pid)).toEqual([300, 400, 500]);
    expect(t.report().attempts).toEqual([
      expect.objectContaining({
        kind: 'APP',
        value: 'com.spotify.client',
        label: 'Spotify',
        blocked: true,
      }),
    ]);
  });

  it('an app that cannot be closed is reported as tampering', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    t.os.processes = [{ pid: 200, bundlePath: '/Users/neha/Game.app' }];
    t.os.stubborn.add(200);
    for (let i = 0; i <= 14; i += 1) {
      await t.controller.guardTick();
      t.advance(3_000);
    }
    expect(t.os.signals.map((s) => s.signal)).toEqual(['SIGTERM', 'SIGKILL']);
    expect(t.report().tamper).toEqual([
      expect.objectContaining({ kind: 'APP_NOT_CLOSED', detail: 'Game (outside Applications)' }),
    ]);
  });

  it('reports changed proxy settings once, and only while the account is on screen', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.status().proxyOk).toBe(true);
    t.os.scutil = SCUTIL_OFF;
    await t.controller.evaluate();
    await t.controller.evaluate();
    await t.controller.evaluate();
    expect(t.report().tamper).toEqual([expect.objectContaining({ kind: 'PROXY_CHANGED' })]);
    expect(t.controller.status().proxyOk).toBe(false);

    // Another account on screen: the helper turned the proxy off on purpose.
    const t2 = setup();
    t2.controller.applyPolicy(policy('ENFORCE'));
    await t2.controller.evaluate();
    t2.os.console = 'admin';
    t2.os.scutil = SCUTIL_OFF;
    for (let i = 0; i < 20; i += 1) {
      t2.advance(5_000);
      await t2.controller.evaluate();
    }
    expect(t2.report().tamper).toEqual([]);
    expect(t2.controller.status().proxyOk).toBeNull();
  });

  it('a taken port is reported once and tried again every 10 s', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('LEARN'));
    await t.controller.evaluate();
    const p = t.proxy();
    if (!p) throw new Error('no proxy');
    // Another program grabbed the port while the filter was down.
    await p.stop();
    p.next = 'port-taken';
    const starts = p.starts;
    await t.controller.evaluate();
    expect(p.starts).toBe(starts + 1);
    t.advance(5_000);
    await t.controller.evaluate();
    expect(p.starts).toBe(starts + 1);
    t.advance(10_000);
    await t.controller.evaluate();
    expect(p.starts).toBe(starts + 2);
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['PROXY_PORT_TAKEN']);
    p.next = 'listening';
    t.advance(10_000);
    await t.controller.evaluate();
    expect(p.listening).toBe(true);
    expect(t.proxies).toHaveLength(1);
  });

  it('the rules survive a restart; before any rules the filter passes everything', async () => {
    const t = setup();
    await t.controller.evaluate();
    expect(t.controller.view()).toEqual({ state: 'WAITING', filterOn: true });
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
    t.controller.applyPolicy(policy('ENFORCE'));
    const again = setup({ cache: t.cache() });
    await again.controller.evaluate();
    expect(again.controller.view().state).toBe('ENFORCING');
    expect(again.proxy()?.judge.allow('youtube.com')).toBe(false);
  });

  it('the server withdrawing the rules (Personal laptop) stops all blocking', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    t.controller.applyPolicy(null);
    await t.controller.evaluate();
    expect(t.controller.view().state).toBe('NOT_APPLICABLE');
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
  });

  it('a removed setup marker stops blocking and is reported once', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    t.setMachine(NOT_SET_UP);
    await t.controller.evaluate();
    await t.controller.evaluate();
    expect(t.controller.view()).toEqual({ state: 'NOT_APPLICABLE', filterOn: false });
    expect(t.proxy()?.listening).toBe(false);
    expect(t.report().tamper).toEqual([expect.objectContaining({ kind: 'SETUP_REMOVED' })]);
  });

  it('mode Off: a removed marker is not tampering', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('OFF'));
    await t.controller.evaluate();
    t.setMachine(NOT_SET_UP);
    await t.controller.evaluate();
    expect(t.report().tamper).toEqual([]);
  });

  it('logs no host or app names', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    t.proxy()?.judge.allow('secret-site.example');
    t.os.processes = [{ pid: 9, bundlePath: '/Applications/SecretApp.app' }];
    await t.controller.guardTick();
    expect(JSON.stringify(t.logs)).not.toMatch(/secret/i);
  });

  it('tells listeners when the state changes', async () => {
    const t = setup();
    const seen: string[] = [];
    t.controller.onChange((v) => seen.push(v.state));
    t.controller.applyPolicy(policy('LEARN'));
    t.controller.applyPolicy(policy('ENFORCE'));
    t.controller.applyPolicy(policy('ENFORCE'));
    expect(seen).toEqual(['LEARN', 'ENFORCING']);
  });
  it('an Info.plist that cannot be read right now never closes an allowed app', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    const code = '/Applications/Visual Studio Code.app';
    t.os.processes = [{ pid: 300, bundlePath: code }];
    t.os.infoFails.add(code);
    for (let i = 0; i < 20; i += 1) {
      await t.controller.guardTick();
      t.advance(3_000);
    }
    expect(t.notices).toEqual([]);
    expect(t.os.signals).toEqual([]);
    // Readable again: listed, still nothing.
    t.os.infoFails.clear();
    t.os.info = { [code]: { bundleId: 'com.microsoft.VSCode' } };
    await t.controller.guardTick();
    expect(t.notices).toEqual([]);
  });

  it('an allowed browser opened with its own proxy settings is reported and closed', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    const code = '/Applications/Visual Studio Code.app';
    t.os.processes = [{ pid: 300, bundlePath: code, main: true, proxyFlags: true }];
    t.os.info = { [code]: { bundleId: 'com.microsoft.VSCode' } };
    await t.controller.guardTick();
    expect(t.report().tamper).toEqual([
      expect.objectContaining({
        kind: 'PROXY_CHANGED',
        detail: 'Visual Studio Code was opened with its own proxy settings',
      }),
    ]);
    // Not counted as an app that is not on the list.
    expect(t.report().attempts ?? []).toEqual([]);
    expect(t.notices).toEqual(['app Visual Studio Code 30']);
    t.advance(30_000);
    await t.controller.guardTick();
    expect(t.os.signals).toEqual([{ pid: 300, signal: 'SIGTERM' }]);
  });

  it('outside a work session nothing is blocked, closed or counted', async () => {
    const t = setup({ working: false });
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.view()).toEqual({ state: 'PAUSED', filterOn: true });
    // The filter still runs (the Mac's proxy points at it) but lets everything through.
    expect(t.proxy()?.listening).toBe(true);
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
    t.os.processes = [{ pid: 200, bundlePath: '/Applications/Spotify.app' }];
    t.os.info = { '/Applications/Spotify.app': { bundleId: 'com.spotify.client' } };
    await t.controller.guardTick();
    t.advance(60_000);
    await t.controller.guardTick();
    expect(t.notices).toEqual([]);
    expect(t.os.signals).toEqual([]);
    expect(t.report().status.state).toBe('PAUSED');
    expect(t.report().attempts ?? []).toEqual([]);
    // Start day: restricted again at once.
    t.controller.setWorking(true);
    expect(t.controller.view().state).toBe('ENFORCING');
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(false);
    expect(t.report().attempts).toEqual([expect.objectContaining({ value: 'youtube.com' })]);
  });

  it('a break cancels an app that was about to close; after it the full warning again', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    t.os.processes = [{ pid: 200, bundlePath: '/Applications/Spotify.app' }];
    t.os.info = { '/Applications/Spotify.app': { bundleId: 'com.spotify.client' } };
    await t.controller.guardTick();
    expect(t.notices).toEqual(['app Spotify 30']);
    t.advance(10_000);
    t.controller.setWorking(false);
    await t.controller.guardTick();
    t.advance(60_000);
    await t.controller.guardTick();
    expect(t.notices).toEqual(['app Spotify 30', 'app close cancelled']);
    expect(t.os.signals).toEqual([]);
    t.controller.setWorking(true);
    await t.controller.guardTick();
    expect(t.notices).toEqual(['app Spotify 30', 'app close cancelled', 'app Spotify 30']);
  });

  it('the same refused website shows a notice at most once in 10 minutes', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    const judge = t.proxy()?.judge;
    judge?.allow('youtube.com');
    t.advance(60_000);
    judge?.allow('youtube.com');
    judge?.allow('reddit.com');
    t.advance(10 * 60_000);
    judge?.allow('youtube.com');
    expect(t.notices).toEqual(['site youtube.com', 'site reddit.com', 'site youtube.com']);
  });

  it('no network (no proxy keys at all) is not tampering; waking from sleep starts over', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    t.os.scutil = `<dictionary> {
  FTPPassive : 1
}
`;
    for (let i = 0; i < 30; i += 1) {
      t.advance(5_000);
      await t.controller.evaluate();
    }
    expect(t.report().tamper ?? []).toEqual([]);
    expect(t.controller.status().proxyOk).toBeNull();
    // After waking, one wrong reading is not enough.
    t.controller.systemResumed();
    t.os.scutil = SCUTIL_OFF;
    await t.controller.evaluate();
    expect(t.report().tamper ?? []).toEqual([]);
  });

  it('stop waits for a check under way and leaves the filter off', async () => {
    const t = setup();
    t.controller.applyPolicy(policy('LEARN'));
    const running = t.controller.evaluate();
    await t.controller.stop();
    await running;
    await t.controller.evaluate();
    expect(t.proxy()?.listening ?? false).toBe(false);
  });
});
