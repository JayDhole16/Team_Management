import { describe, expect, it } from 'vitest';
import type { WinHelper } from './win-helper';
import { runOnceCommand, WinAppSource, WinSystemProxy } from './win-os';
import {
  parseHelperLine,
  WIN_BYPASS,
  WIN_PROXY_SWITCH_RE,
  winProxyInUse,
  winProxyIsOurs,
  type WinProxy,
} from './win-parse';

const proxy = (flags: number, server: string | null): WinProxy => ({
  flags,
  server,
  bypass: null,
  autoConfigUrl: null,
});

describe('Windows proxy settings', () => {
  it('ours: manual proxy on, every entry 127.0.0.1 on the port (same rule as the scripts)', () => {
    expect(winProxyIsOurs(proxy(3, '127.0.0.1:28100'), 28100)).toBe(true);
    expect(winProxyIsOurs(proxy(3, 'http=127.0.0.1:28100;https=127.0.0.1:28100'), 28100)).toBe(
      true,
    );
    expect(winProxyIsOurs(proxy(3, 'http://127.0.0.1:28100;'), 28100)).toBe(true);
    expect(winProxyIsOurs(proxy(1, '127.0.0.1:28100'), 28100)).toBe(false);
    expect(winProxyIsOurs(proxy(3, '127.0.0.1:28101'), 28100)).toBe(false);
    expect(winProxyIsOurs(proxy(3, 'http=127.0.0.1:28100;https=10.0.0.1:8080'), 28100)).toBe(false);
    expect(winProxyIsOurs(proxy(3, null), 28100)).toBe(false);
    expect(winProxyIsOurs(proxy(3, ';'), 28100)).toBe(false);
  });

  it('in use: ours, and no setup script or automatic detection in front of it', () => {
    expect(winProxyInUse(proxy(3, '127.0.0.1:28100'), 28100)).toBe(true);
    expect(winProxyInUse(proxy(3 | 8, '127.0.0.1:28100'), 28100)).toBe(false);
    expect(winProxyInUse(proxy(3 | 4, '127.0.0.1:28100'), 28100)).toBe(false);
  });

  it('local addresses bypass the filter', () => {
    expect(WIN_BYPASS.split(';')).toEqual(['<local>', 'localhost', '127.0.0.1', '[::1]']);
  });

  it('finds proxy switches in Windows command lines, in any form', () => {
    for (const line of [
      '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --proxy-server=socks5://x:1',
      'chrome.exe --no-proxy-server',
      'chrome.exe /proxy-server=x:1',
      'msedge.exe -PROXY-PAC-URL=http://x/p.pac',
      'chrome.exe "--proxy-bypass-list=*"',
      'code.exe --proxy-auto-detect',
    ]) {
      expect(WIN_PROXY_SWITCH_RE.test(line), line).toBe(true);
    }
    for (const line of [
      'chrome.exe --type=renderer',
      'C:\\proxy-server\\app.exe',
      'chrome.exe --my-proxy-server-thing',
    ]) {
      expect(WIN_PROXY_SWITCH_RE.test(line), line).toBe(false);
    }
  });

  it('reads only marked helper lines', () => {
    expect(parseHelperLine('LK1 {"id":3,"ok":true,"data":[1]}')).toEqual({
      id: 3,
      ok: true,
      data: [1],
    });
    expect(parseHelperLine('LK1 {"ready":true,"pid":9}\r')).toEqual({ ready: true, pid: 9 });
    expect(parseHelperLine('WARNING: something')).toBeNull();
    expect(parseHelperLine('LK1 not json')).toBeNull();
    expect(parseHelperLine('LK1 {"id":"x"}')).toBeNull();
  });

  it('RunOnce: full PowerShell path, quoted script path, under 260 characters', () => {
    const cmd = runOnceCommand(
      'C:\\Windows\\System32',
      'C:\\Users\\neha\\AppData\\Roaming\\Leaders Key Agent\\win-unblock.ps1',
    );
    expect(cmd).toBe(
      '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\\Users\\neha\\AppData\\Roaming\\Leaders Key Agent\\win-unblock.ps1"',
    );
    expect(runOnceCommand('C:\\Windows\\System32', `C:\\${'x'.repeat(200)}\\a.ps1`)).toBeNull();
    expect(runOnceCommand('C:\\Windows\\System32', 'C:\\a"b\\a.ps1')).toBeNull();
  });
});

/** A helper answering from a table; requests are recorded. */
function fakeHelper(
  answers: Record<string, (args: Record<string, unknown>) => unknown>,
  guardRuns = true,
) {
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  const armed: unknown[] = [];
  const helper = {
    request: async (cmd: string, args: Record<string, unknown> = {}) => {
      calls.push({ cmd, args });
      const answer = answers[cmd];
      if (!answer) throw new Error(`no answer for ${cmd}`);
      return answer(args);
    },
    arm: async (port: number, backup: unknown, guard: unknown) => {
      armed.push({ port, backup, guard });
      return guardRuns;
    },
    disarm: async () => {
      armed.push('disarm');
    },
  } as unknown as WinHelper;
  return { helper, calls, armed };
}

describe('WinAppSource', () => {
  const CODE = 'C:\\Users\\neha\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe';
  const SPOTIFY = 'C:\\Users\\neha\\AppData\\Roaming\\Spotify\\Spotify.exe';
  const essential = (p: string) => p.toLowerCase().startsWith('c:\\windows\\');

  it('groups windows by program, adds signers and proxy switches', async () => {
    const { helper, calls } = fakeHelper({
      apps: () => [
        { pid: 300, path: CODE },
        { pid: 301, path: CODE.toUpperCase() },
        { pid: 200, path: SPOTIFY },
        { pid: 10, path: 'C:\\Windows\\explorer.exe' },
        { pid: process.pid, path: 'C:\\agent.exe' },
      ],
      signers: (a) =>
        (a.paths as string[]).map((path) => ({
          path,
          publisher: path === CODE ? 'Microsoft Corporation' : null,
          failed: path === SPOTIFY,
        })),
      proxyflags: () => [301],
    });
    const runs: string[][] = [];
    const source = new WinAppSource({
      helper,
      run: async (_f, args) => {
        runs.push([...args]);
        return '';
      },
      system32: 'C:\\Windows\\System32',
      essential,
    });
    const apps = await source.list(0);
    expect(apps).toEqual([
      {
        bundlePath: CODE,
        pids: [300, 301],
        bundleId: 'code.exe',
        backgroundOnly: false,
        proxyFlags: true,
        publisher: 'Microsoft Corporation',
      },
      {
        bundlePath: SPOTIFY,
        pids: [200],
        bundleId: 'spotify.exe',
        backgroundOnly: false,
        proxyFlags: false,
        publisher: null,
      },
      {
        bundlePath: 'C:\\Windows\\explorer.exe',
        pids: [10],
        bundleId: 'explorer.exe',
        backgroundOnly: false,
        proxyFlags: false,
      },
    ]);
    // Windows' own programs need no signature check; command lines only for the others.
    expect(calls.find((c) => c.cmd === 'signers')?.args).toEqual({ paths: [CODE, SPOTIFY] });
    expect(calls.find((c) => c.cmd === 'proxyflags')?.args).toEqual({
      pids: [300, 301, 200],
      pattern: WIN_PROXY_SWITCH_RE.source,
    });

    // Cached: no new checks within 10 minutes (signers) and 15 s (switches).
    calls.length = 0;
    await source.list(5_000);
    expect(calls.map((c) => c.cmd)).toEqual(['apps']);

    await source.close([200, process.pid, 0], 'SIGTERM');
    await source.close([200], 'SIGKILL');
    // Only that program (no /T: programs it started, maybe the agent, are left alone).
    expect(runs).toEqual([
      ['/PID', '200'],
      ['/F', '/PID', '200'],
    ]);
  });

  it('a program that hides in the tray when asked to close is ended 5 s later', async () => {
    let apps = [{ pid: 200, path: SPOTIFY }];
    const { helper } = fakeHelper({
      apps: () => apps,
      signers: (a) =>
        (a.paths as string[]).map((path) => ({ path, publisher: null, failed: false })),
      proxyflags: () => [],
    });
    const runs: string[][] = [];
    const source = new WinAppSource({
      helper,
      run: async (_file, args) => {
        runs.push([...args]);
        return '';
      },
      system32: 'C:\\Windows\\System32',
      essential,
    });
    await source.list(0);
    await source.close([200], 'SIGTERM');
    apps = []; // its window is gone, the process may still run
    await source.list(3_000);
    await source.list(6_000);
    expect(runs).toEqual([['/PID', '200']]);
    await source.list(9_000);
    expect(runs).toEqual([
      ['/PID', '200'],
      ['/F', '/FI', 'PID eq 200', '/FI', 'IMAGENAME eq spotify.exe'],
    ]);
    // Once only.
    await source.list(12_000);
    expect(runs).toHaveLength(2);
  });

  it('a program still showing its window is left to the app guard', async () => {
    const { helper } = fakeHelper({
      apps: () => [{ pid: 200, path: SPOTIFY }],
      signers: (a) =>
        (a.paths as string[]).map((path) => ({ path, publisher: null, failed: false })),
      proxyflags: () => [],
    });
    const runs: string[][] = [];
    const source = new WinAppSource({
      helper,
      run: async (_file, args) => {
        runs.push([...args]);
        return '';
      },
      system32: 'C:\\Windows\\System32',
      essential,
    });
    await source.list(0);
    await source.close([200], 'SIGTERM');
    await source.list(3_000);
    await source.list(10_000);
    expect(runs).toEqual([['/PID', '200']]);
  });

  it('a program whose signature is not known yet is decided later', async () => {
    const { helper } = fakeHelper({
      apps: () => [{ pid: 200, path: SPOTIFY }],
      signers: () => {
        throw new Error('timed out');
      },
      proxyflags: () => [],
    });
    const source = new WinAppSource({
      helper,
      run: async () => '',
      system32: 'C:\\Windows\\System32',
      essential,
    });
    expect((await source.list(0))[0]).toMatchObject({ infoUnknown: true });
  });

  it('a signature check without an answer is asked again a minute later, alone; twice: not signed', async () => {
    const asked: string[][] = [];
    const { helper } = fakeHelper({
      apps: () => [
        { pid: 200, path: SPOTIFY },
        { pid: 300, path: CODE },
      ],
      signers: (a) => {
        const paths = a.paths as string[];
        asked.push(paths);
        if (paths.includes(SPOTIFY)) throw new Error('timed out');
        return paths.map((path) => ({ path, publisher: 'Microsoft Corporation', failed: false }));
      },
      proxyflags: () => [],
    });
    const source = new WinAppSource({
      helper,
      run: async () => '',
      system32: 'C:\\Windows\\System32',
      essential,
    });
    await source.list(0);
    await source.list(3_000); // not asked again so soon
    expect(asked).toEqual([[SPOTIFY, CODE]]);
    await source.list(60_000);
    expect(asked[1]).toEqual([SPOTIFY]); // second miss: counts as not signed now
    const apps = await source.list(63_000);
    expect(asked[2]).toEqual([CODE]);
    expect(asked).toHaveLength(3);
    expect(apps.find((a) => a.pids[0] === 200)).toMatchObject({ publisher: null });
    expect(apps.find((a) => a.pids[0] === 200)?.infoUnknown).toBeUndefined();
    expect(apps.find((a) => a.pids[0] === 300)).toMatchObject({
      publisher: 'Microsoft Corporation',
    });
  });
});

describe('WinSystemProxy', () => {
  const HOME: WinProxy = { flags: 9, server: null, bypass: null, autoConfigUrl: null };
  const GUARD = {
    agentPid: 1234,
    script: 'C:\\lk\\win-unblock.ps1',
    stateFile: 'C:\\lk\\own-proxy.json',
  };

  it('backs up, arms the safety net, adds RunOnce, then sets the proxy', async () => {
    const { helper, calls, armed } = fakeHelper({
      'proxy-get': () => HOME,
      'runonce-set': () => true,
      'proxy-set': () => true,
    });
    const system = new WinSystemProxy({ helper, runOnceCommand: 'cmd', guard: GUARD });
    const backup = await system.backup(28100);
    expect(backup).toEqual(HOME);
    await system.set(28100, backup);
    expect(armed).toEqual([{ port: 28100, backup: HOME, guard: GUARD }]);
    expect(calls.map((c) => c.cmd)).toEqual(['proxy-get', 'runonce-set', 'proxy-set']);
    expect(calls[2]?.args).toEqual({ port: 28100, bypass: WIN_BYPASS });
  });

  it('settings already pointing at the filter are never kept as the backup', async () => {
    const { helper } = fakeHelper({ 'proxy-get': () => proxy(3, '127.0.0.1:28100') });
    const system = new WinSystemProxy({ helper, runOnceCommand: null, guard: GUARD });
    expect(await system.backup(28100)).toBeNull();
  });

  it('never sets the proxy without the safety guard running', async () => {
    for (const [guard, runs] of [
      [GUARD, false],
      [null, false],
    ] as const) {
      const { helper, calls, armed } = fakeHelper({ 'proxy-set': () => true }, runs);
      const system = new WinSystemProxy({ helper, runOnceCommand: 'cmd', guard });
      await expect(system.set(28100, HOME)).rejects.toThrow('safety guard');
      expect(calls.map((c) => c.cmd)).toEqual([]);
      expect(armed).toEqual([{ port: 28100, backup: HOME, guard }, 'disarm']);
    }
  });

  it('never sets the proxy without the RunOnce entry (a restart during a session)', async () => {
    const none = fakeHelper({ 'proxy-set': () => true });
    const noEntry = new WinSystemProxy({ helper: none.helper, runOnceCommand: null, guard: GUARD });
    await expect(noEntry.set(28100, HOME)).rejects.toThrow('restart safety');
    expect(none.calls).toEqual([]);

    const failing = fakeHelper({
      'runonce-set': () => {
        throw new Error('access denied');
      },
      'proxy-set': () => true,
    });
    const system = new WinSystemProxy({
      helper: failing.helper,
      runOnceCommand: 'cmd',
      guard: GUARD,
    });
    await expect(system.set(28100, HOME)).rejects.toThrow('access denied');
    expect(failing.calls.map((c) => c.cmd)).toEqual(['runonce-set']);
    expect(failing.armed).toEqual([{ port: 28100, backup: HOME, guard: GUARD }, 'disarm']);
  });

  it('every minute the guard is checked (the helper starts it again if it ended)', async () => {
    const { helper, armed } = fakeHelper({});
    const logs: string[] = [];
    const system = new WinSystemProxy({
      helper,
      runOnceCommand: 'cmd',
      guard: GUARD,
      log: (m) => logs.push(m),
    });
    await system.keepSafe(28100, HOME);
    expect(armed).toEqual([{ port: 28100, backup: HOME, guard: GUARD }]);
    expect(logs).toEqual([]);
    const down = fakeHelper({}, false);
    const unsafe = new WinSystemProxy({
      helper: down.helper,
      runOnceCommand: 'cmd',
      guard: GUARD,
      log: (m) => logs.push(m),
    });
    await unsafe.keepSafe(28100, HOME);
    expect(logs).toEqual(['the safety guard is not running']);
  });

  it('restores, disarms and removes RunOnce; a damaged backup means "turn it off"', async () => {
    const { helper, calls, armed } = fakeHelper({
      'proxy-restore': () => true,
      'runonce-clear': () => true,
    });
    const system = new WinSystemProxy({ helper, runOnceCommand: 'cmd', guard: GUARD });
    await system.restore(28100, { nonsense: true });
    expect(calls[0]).toEqual({ cmd: 'proxy-restore', args: { port: 28100, backup: null } });
    expect(armed).toEqual(['disarm']);
    expect(calls.map((c) => c.cmd)).toEqual(['proxy-restore', 'runonce-clear']);
  });

  it('in use: cannot tell when the helper does not answer', async () => {
    const { helper } = fakeHelper({});
    const system = new WinSystemProxy({ helper, runOnceCommand: null, guard: null });
    expect(await system.inUse(28100)).toBeNull();
  });
});
