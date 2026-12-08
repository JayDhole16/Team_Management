import type { AgentRestrictionPolicy, RestrictionReportInput } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { macJudge, winJudge } from './app-guard';
import { createFakeAppSource, MacAppSource } from './app-source';
import { istText, RestrictionController, type ControllerDeps } from './controller';
import type { MachineSetup } from './machine';
import { createFakeEnforcementOs } from './os';
import { RestrictionOutbox } from './outbox';
import { OwnProxy } from './own-proxy';
import type { FilterProxy, ProxyJudge, ProxyStart } from './proxy';
import { createFakeSystemProxy, type FakeSystemProxy } from './system-proxy';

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

const policy = (
  mode: AgentRestrictionPolicy['mode'],
  ownMode: AgentRestrictionPolicy['ownMode'] = 'OFF',
): AgentRestrictionPolicy => ({
  mode,
  ownMode,
  apps: ['com.microsoft.VSCode'],
  windowsApps: [{ name: 'code.exe', publisher: 'Microsoft Corporation' }],
  domains: ['github.com'],
});
const AGENT_EXE =
  'C:\\Users\\neha\\AppData\\Local\\Programs\\Leaders Key Agent\\Leaders Key Agent.exe';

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
    /** Own laptop: the computer's proxy settings (none: never changed). */
    own?: FakeSystemProxy;
    ownState?: unknown;
    ownSystemLocked?: boolean;
    /** Every new website filter finds its port taken. */
    portTaken?: boolean;
    start?: string;
  } = {},
) {
  let now = new Date(options.start ?? '2026-12-08T05:00:00.000Z');
  let machine = options.machine ?? SET_UP;
  let cacheData: unknown = options.cache;
  let outboxData: unknown;
  const os = createFakeEnforcementOs({ console: 'neha', scutil: SCUTIL_OK });
  const winApps = createFakeAppSource();
  const windows = options.platform === 'windows';
  let ownState: unknown = options.ownState;
  const ownProxy = options.own
    ? new OwnProxy({
        system: options.own,
        store: {
          load: () => ownState,
          save: (v) => (ownState = structuredClone(v)),
          remove: () => (ownState = undefined),
        },
        now: () => now,
      })
    : null;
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
    os: windows ? null : os,
    apps: windows ? winApps : new MacAppSource(os, AGENT),
    judge: windows ? winJudge(AGENT_EXE, 'C:\\Windows') : macJudge(AGENT),
    ownProxy,
    ownSystemLocked: options.ownSystemLocked ?? false,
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
      if (options.portTaken) p.next = 'port-taken';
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
    winApps,
    ownState: () => ownState,
    proxies,
    notices,
    logs,
    outbox,
    proxy: () => proxies[proxies.length - 1],
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    now: () => now,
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
    expect(t.controller.view()).toEqual({ state: 'ENFORCING', filterOn: true, scope: 'COMPANY' });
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

  it('rule 5: no setup marker and own laptops Off means no filter, no app checks, nothing logged', async () => {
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
      dryRun: false,
      state: 'OFF',
      proxyOk: null,
      scope: 'OWN',
    });
  });

  it('another macOS account on the company Mac is not restricted', async () => {
    const t = setup({ machine: { ...SET_UP, user: 'someone-else' } });
    t.controller.applyPolicy(policy('ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.status()).toMatchObject({ companySetup: true, userListed: false });
    expect(t.proxies).toEqual([]);
  });

  it('on Windows before any rules it waits and changes nothing', async () => {
    const own = createFakeSystemProxy();
    const t = setup({ platform: 'windows', machine: NOT_SET_UP, own });
    await t.controller.start();
    expect(t.report().status).toEqual({
      platform: 'windows',
      companySetup: false,
      userListed: false,
      dryRun: false,
      state: 'WAITING',
      proxyOk: null,
      scope: 'OWN',
    });
    expect(t.proxies).toEqual([]);
    expect(own.calls).toEqual([]);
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
    expect(t.controller.view()).toEqual({ state: 'WAITING', filterOn: true, scope: 'COMPANY' });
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
    expect(t.controller.view()).toEqual({ state: 'OFF', filterOn: false, scope: 'OWN' });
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
    expect(t.controller.view()).toEqual({ state: 'PAUSED', filterOn: true, scope: 'COMPANY' });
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

describe('RestrictionController on an own laptop (Phase 10b)', () => {
  const SPOTIFY = {
    bundlePath: 'C:\\Users\\neha\\AppData\\Roaming\\Spotify\\Spotify.exe',
    pids: [200],
    bundleId: 'spotify.exe',
    publisher: 'Spotify AB',
    backgroundOnly: false,
  };
  const CODE = {
    bundlePath: 'C:\\Users\\neha\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
    pids: [300],
    bundleId: 'code.exe',
    publisher: 'Microsoft Corporation',
    backgroundOnly: false,
  };
  const EXPLORER = {
    bundlePath: 'C:\\Windows\\explorer.exe',
    pids: [400],
    bundleId: 'explorer.exe',
    backgroundOnly: false,
  };
  const ownSetup = (o: Parameters<typeof setup>[0] = {}) => {
    const own = createFakeSystemProxy('home-proxy');
    const t = setup({ platform: 'windows', machine: NOT_SET_UP, own, ...o });
    return { ...t, own };
  };

  it('On: points the laptop at the filter during a session and closes unlisted programs', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.view()).toEqual({ state: 'ENFORCING', filterOn: true, scope: 'OWN' });
    expect(t.own.current).toBe(28100);
    expect(t.own.armed).toEqual({ backup: { current: 'home-proxy' } });
    expect(t.ownState()).toMatchObject({ port: 28100, backup: { current: 'home-proxy' } });
    expect(t.controller.status()).toMatchObject({ scope: 'OWN', proxyOk: true, dryRun: false });
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(false);

    t.winApps.apps = [SPOTIFY, CODE, EXPLORER];
    await t.controller.guardTick();
    expect(t.notices).toContain('app Spotify 30');
    t.advance(30_000);
    await t.controller.guardTick();
    expect(t.winApps.closed).toEqual([{ pids: [200], signal: 'SIGTERM' }]);
    expect(t.winApps.apps.map((a) => a.pids[0])).toEqual([300, 400]);
    expect(t.report().attempts?.filter((a) => a.kind === 'WIN_APP')).toEqual([
      expect.objectContaining({
        kind: 'WIN_APP',
        value: 'spotify.exe',
        label: 'Spotify',
        publisher: 'Spotify AB',
        blocked: true,
      }),
    ]);
  });

  it('puts the previous settings back at a break, and sets them again on Resume', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.controller.setWorking(false);
    await t.controller.evaluate();
    expect(t.controller.view()).toEqual({ state: 'PAUSED', filterOn: false, scope: 'OWN' });
    expect(t.own.current).toBe('home-proxy');
    expect(t.own.armed).toBeNull();
    expect(t.ownState()).toBeUndefined();
    expect(t.proxy()?.listening).toBe(false);
    t.controller.setWorking(true);
    await t.controller.evaluate();
    expect(t.own.current).toBe(28100);
  });

  it('mode Off or own laptops Off: nothing on the laptop is touched', async () => {
    for (const p of [policy('OFF', 'OFF'), policy('ENFORCE', 'OFF'), null]) {
      const t = ownSetup();
      t.controller.applyPolicy(p);
      await t.controller.evaluate();
      t.winApps.apps = [SPOTIFY];
      await t.controller.guardTick();
      expect(t.own.calls).toEqual([]);
      expect(t.proxies).toEqual([]);
      expect(t.winApps.closed).toEqual([]);
      expect(t.report().attempts ?? []).toEqual([]);
    }
  });

  it('Log only: settings point at the filter and programs are counted, never closed', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('LEARN', 'LEARN'));
    await t.controller.evaluate();
    expect(t.own.current).toBe(28100);
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
    t.winApps.apps = [SPOTIFY];
    await t.controller.guardTick();
    t.advance(60_000);
    await t.controller.guardTick();
    expect(t.winApps.closed).toEqual([]);
    expect(t.report().attempts?.filter((a) => a.kind === 'WIN_APP')).toEqual([
      expect.objectContaining({ kind: 'WIN_APP', value: 'spotify.exe', blocked: false }),
    ]);
  });

  it('a development build only runs the filter and logs: no settings changed, nothing closed', async () => {
    const t = ownSetup({ ownSystemLocked: true });
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    expect(t.controller.view()).toEqual({ state: 'DRY_RUN', filterOn: true, scope: 'OWN' });
    expect(t.controller.status()).toMatchObject({ dryRun: true, proxyOk: null });
    expect(t.own.calls).toEqual([]);
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
    t.winApps.apps = [SPOTIFY];
    await t.controller.guardTick();
    t.advance(60_000);
    await t.controller.guardTick();
    expect(t.winApps.closed).toEqual([]);
    expect(t.notices).toEqual([]);
    expect(t.report().attempts).toEqual([
      expect.objectContaining({ kind: 'DOMAIN', value: 'youtube.com', blocked: false }),
      expect.objectContaining({ kind: 'WIN_APP', value: 'spotify.exe', blocked: false }),
    ]);
  });

  it('settings the OS refuses are reported once per session and tried again every minute', async () => {
    const t = ownSetup();
    t.own.refuse = true;
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    await t.controller.evaluate();
    expect(t.own.calls.filter((c) => c.startsWith('set'))).toHaveLength(1);
    expect(t.own.current).toBe('home-proxy');
    expect(t.ownState()).toBeUndefined();
    expect(t.controller.status().proxyOk).toBe(false);
    t.advance(60_000);
    await t.controller.evaluate();
    expect(t.own.calls.filter((c) => c.startsWith('set'))).toHaveLength(2);
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['PROXY_NOT_SET']);
    // App checks go on without the website filter.
    t.winApps.apps = [SPOTIFY];
    await t.controller.guardTick();
    expect(t.notices).toContain('app Spotify 30');
    // A new session may report it again.
    t.controller.setWorking(false);
    t.controller.setWorking(true);
    t.advance(60_000);
    await t.controller.evaluate();
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual([
      'PROXY_NOT_SET',
      'PROXY_NOT_SET',
    ]);
  });

  it('changed settings are reported after two readings and pointed at the filter again', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.own.current = 'someone-else';
    t.advance(5_000);
    await t.controller.evaluate();
    expect(t.report().tamper ?? []).toEqual([]);
    t.advance(5_000);
    await t.controller.evaluate();
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['PROXY_CHANGED']);
    expect(t.own.current).toBe(28100);
    // The settings from before the session are still what comes back afterwards.
    t.controller.setWorking(false);
    await t.controller.evaluate();
    expect(t.own.current).toBe('home-proxy');
  });

  it('settings changed by someone else are left alone at the end of the session', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('LEARN', 'LEARN'));
    await t.controller.evaluate();
    t.own.current = 'mine-now';
    t.controller.setWorking(false);
    await t.controller.evaluate();
    expect(t.own.current).toBe('mine-now');
    expect(t.ownState()).toBeUndefined();
  });

  it('the website filter must listen before the settings point at it', async () => {
    const t = ownSetup({ portTaken: true });
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    expect(t.own.calls).toEqual([]);
    expect(t.own.current).toBe('home-proxy');
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['PROXY_PORT_TAKEN']);
    const p = t.proxy();
    if (!p) throw new Error('no proxy');
    p.next = 'listening';
    t.advance(10_000);
    await t.controller.evaluate();
    expect(p.listening).toBe(true);
    expect(t.own.current).toBe(28100);
  });

  it('quitting during a session tells the owner, and the settings come back', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.controller.quitting();
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['AGENT_CLOSED']);
    expect(t.ownState()).toMatchObject({ closedReported: true });
    await t.controller.stop();
    expect(t.own.current).toBe('home-proxy');
    expect(t.ownState()).toBeUndefined();
    expect(t.proxy()?.listening).toBe(false);
  });

  it('quitting outside a session, or with own laptops Off, tells nobody', async () => {
    const paused = ownSetup({ working: false });
    paused.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await paused.controller.evaluate();
    paused.controller.quitting();
    const off = ownSetup();
    off.controller.applyPolicy(policy('ENFORCE', 'OFF'));
    await off.controller.evaluate();
    off.controller.quitting();
    expect(paused.report().tamper ?? []).toEqual([]);
    expect(off.report().tamper ?? []).toEqual([]);
  });

  it('a crash: the next start puts the settings back and tells the owner when it happened', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.advance(2 * 60_000);
    await t.controller.evaluate(); // lastAliveAt written
    const lastAlive = (t.ownState() as { lastAliveAt: string }).lastAliveAt;
    // The agent dies; the helper is killed too, so nothing was put back.
    const own = t.own;
    const next = setup({
      platform: 'windows',
      machine: NOT_SET_UP,
      own,
      ownState: t.ownState(),
      cache: t.cache(),
      working: false,
      start: new Date(t.now().getTime() + 3_600_000).toISOString(),
    });
    await next.controller.start();
    expect(own.current).toBe('home-proxy');
    expect(next.ownState()).toBeUndefined();
    expect(next.report().tamper).toEqual([
      expect.objectContaining({
        kind: 'AGENT_CLOSED',
        at: lastAlive,
        detail: `The agent stopped unexpectedly during a work session (last seen ${istText(new Date(lastAlive))})`,
      }),
    ]);
  });

  it('after a normal quit the next start does not report again', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.controller.quitting();
    // stop() never ran (the computer shut down): the file is still there, marked reported.
    const next = setup({
      platform: 'windows',
      machine: NOT_SET_UP,
      own: t.own,
      ownState: t.ownState(),
      working: false,
    });
    await next.controller.start();
    expect(t.own.current).toBe('home-proxy');
    expect(next.report().tamper ?? []).toEqual([]);
  });

  it('logs no program, website or proxy names', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.proxy()?.judge.allow('secret-site.example');
    t.winApps.apps = [SPOTIFY];
    await t.controller.guardTick();
    const text = JSON.stringify(t.logs);
    expect(text).not.toMatch(/secret-site|spotify|home-proxy/i);
  });

  it('settings that could not be put back keep the filter running, passing everything', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.own.fail = true;
    t.controller.setWorking(false);
    await t.controller.evaluate();
    // Still pointing at the filter: it must answer, or the laptop has no internet.
    expect(t.own.current).toBe(28100);
    expect(t.proxy()?.listening).toBe(true);
    expect(t.proxy()?.judge.allow('youtube.com')).toBe(true);
    expect(t.notices.filter((n) => n.startsWith('site'))).toEqual([]);
    expect(t.report().attempts ?? []).toEqual([]);
    // Put back at a later check; then the filter stops.
    t.own.fail = false;
    await t.controller.evaluate();
    expect(t.own.current).toBe('home-proxy');
    expect(t.proxy()?.listening).toBe(false);
  });

  it('a filter that stops listening during a session: the settings are put back', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    const p = t.proxy();
    if (!p) throw new Error('no proxy');
    p.listening = false;
    p.next = 'port-taken';
    await t.controller.evaluate();
    expect(t.own.current).toBe('home-proxy');
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['PROXY_PORT_TAKEN']);
  });

  it('setting the proxy again after a change is retried until it works, reported once', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.own.current = 'changed-by-hand';
    await t.controller.evaluate();
    t.own.refuse = true;
    await t.controller.evaluate(); // second miss: reported, setting it again fails
    await t.controller.evaluate(); // tried again
    expect(t.own.current).toBe('changed-by-hand');
    t.own.refuse = false;
    await t.controller.evaluate();
    expect(t.own.current).toBe(28100);
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['PROXY_CHANGED']);
    expect(t.own.calls.filter((c) => c.startsWith('set'))).toHaveLength(4);
  });

  it('a failed set whose put-back also failed is tried again later, not taken for tampering', async () => {
    const t = ownSetup();
    t.own.fail = true;
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    // backup failed: nothing saved, nothing changed.
    expect(t.ownState()).toBeUndefined();
    t.own.fail = false;
    t.advance(60_000);
    // This time set fails after the backup was saved, and so does the put-back.
    const realSet = t.own.set.bind(t.own);
    const realRestore = t.own.restore.bind(t.own);
    t.own.set = async () => {
      throw new Error('no answer');
    };
    t.own.restore = async () => {
      throw new Error('no answer');
    };
    await t.controller.evaluate();
    expect(t.ownState()).toBeDefined();
    t.own.set = realSet;
    t.own.restore = realRestore;
    for (let i = 0; i < 5; i += 1) {
      t.advance(5_000);
      await t.controller.evaluate();
    }
    expect((t.report().tamper ?? []).map((x) => x.kind)).toEqual(['PROXY_NOT_SET']);
    t.advance(60_000);
    await t.controller.evaluate();
    expect(t.own.current).toBe(28100);
    expect(t.own.armed).toEqual({ backup: { current: 'home-proxy' } });
    expect(t.controller.status().proxyOk).toBe(true);
  });

  it('a new session tries to set the proxy at once, even right after a failed try', async () => {
    const t = ownSetup();
    t.own.refuse = true;
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.controller.setWorking(false);
    await t.controller.evaluate();
    t.own.refuse = false;
    t.advance(5_000);
    t.controller.setWorking(true);
    await t.controller.evaluate();
    expect(t.own.current).toBe(28100);
  });

  it('the safety net is checked once a minute while the proxy is set', async () => {
    const t = ownSetup();
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    t.advance(30_000);
    await t.controller.evaluate();
    expect(t.own.calls).not.toContain('keepSafe');
    t.advance(30_000);
    await t.controller.evaluate();
    expect(t.own.calls.filter((c) => c === 'keepSafe')).toHaveLength(1);
  });

  it('a personal Mac: the proxy is put back while another account is on screen', async () => {
    const own = createFakeSystemProxy('home-proxy');
    const t = setup({ platform: 'macos', machine: NOT_SET_UP, own });
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    await t.controller.evaluate();
    expect(own.current).toBe(28100);
    t.os.console = 'guest';
    await t.controller.evaluate();
    expect(own.current).toBe('home-proxy');
    expect(t.controller.view().state).toBe('PAUSED');
    expect(t.proxy()?.listening).toBe(false);
    t.os.console = 'neha';
    await t.controller.evaluate();
    expect(own.current).toBe(28100);
    expect(t.controller.view().state).toBe('ENFORCING');
  });

  it('quit during start: nothing runs after stop', async () => {
    const t = ownSetup({ working: false });
    t.controller.applyPolicy(policy('ENFORCE', 'ENFORCE'));
    const starting = t.controller.start();
    const stopping = t.controller.stop();
    await Promise.all([starting, stopping]);
    t.winApps.apps = [SPOTIFY];
    t.controller.setWorking(true);
    await t.controller.guardTick();
    expect(t.notices).toEqual([]);
    expect(t.own.current).toBe('home-proxy');
  });
});

describe('istText', () => {
  it('shows the time in India, in plain characters', () => {
    expect(istText(new Date('2026-12-09T12:35:00.000Z'))).toBe('9 Dec 18:05 IST');
    expect(istText(new Date('2026-12-31T19:00:00.000Z'))).toBe('1 Jan 00:30 IST');
  });
});
