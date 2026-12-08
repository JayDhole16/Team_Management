import { describe, expect, it } from 'vitest';
import {
  AppGuard,
  appName,
  appVerdict,
  attemptExeName,
  macJudge,
  winAppVerdict,
  winJudge,
  type GuardApp,
  type GuardRules,
} from './app-guard';

const AGENT = '/Applications/Leaders Key Agent.app';
const LIST = new Set(['com.microsoft.VSCode', 'com.google.Chrome']);

const app = (
  bundlePath: string,
  bundleId: string | null,
  over: Partial<GuardApp> = {},
): GuardApp => ({
  bundlePath,
  pids: [100],
  bundleId,
  backgroundOnly: false,
  ...over,
});

const SPOTIFY = app('/Applications/Spotify.app', 'com.spotify.client', { pids: [200, 201] });
const CODE = app('/Applications/Visual Studio Code.app', 'com.microsoft.VSCode');

const block: GuardRules = { log: true, block: true, apps: LIST, windowsApps: [] };
const learn: GuardRules = { log: true, block: false, apps: LIST, windowsApps: [] };
const off: GuardRules = { log: false, block: false, apps: LIST, windowsApps: [] };

describe('appVerdict', () => {
  it('always allows macOS itself, System Settings and the agent', () => {
    for (const path of [
      '/System/Library/CoreServices/Finder.app',
      '/System/Library/CoreServices/Dock.app',
      '/usr/libexec/Some.app',
      '/Library/Apple/System/Library/X.app',
      '/System/Applications/System Settings.app',
      AGENT,
    ]) {
      expect(appVerdict(app(path, null), LIST, AGENT).kind, path).toBe('essential');
    }
  });

  it('other Apple apps are judged like any app (Messages, Safari)', () => {
    expect(
      appVerdict(app('/System/Applications/Messages.app', 'com.apple.MobileSMS'), LIST, AGENT),
    ).toEqual({ kind: 'not-listed', value: 'com.apple.MobileSMS', label: 'Messages' });
  });

  it('allows a listed app in /Applications', () => {
    expect(appVerdict(CODE, LIST, AGENT).kind).toBe('listed');
  });

  it('a listed bundle id outside /Applications is not allowed (renamed copies)', () => {
    expect(
      appVerdict(app('/Users/neha/Downloads/Game.app', 'com.microsoft.VSCode'), LIST, AGENT),
    ).toEqual({
      kind: 'not-listed',
      value: 'com.microsoft.VSCode',
      label: 'Game (outside Applications)',
    });
  });

  it('background-only apps installed by an admin are ignored; elsewhere they are not', () => {
    expect(
      appVerdict(
        app('/Applications/Updater.app', 'x.updater', { backgroundOnly: true }),
        LIST,
        AGENT,
      ).kind,
    ).toBe('ignored');
    expect(
      appVerdict(app('/Users/neha/Tool.app', 'x.tool', { backgroundOnly: true }), LIST, AGENT).kind,
    ).toBe('not-listed');
  });

  it('an app without a usable bundle id gets a safe value from its name', () => {
    expect(appVerdict(app('/Applications/My Game!.app', null), LIST, AGENT)).toEqual({
      kind: 'not-listed',
      value: 'name:My-Game-',
      label: 'My Game!',
    });
    expect(appName('/Applications/.app')).toBe('App');
  });
});

describe('AppGuard', () => {
  it('warns, waits 30 s, then SIGTERM, then SIGKILL, then reports it still running', () => {
    const g = new AppGuard(macJudge(AGENT));
    expect(g.tick([SPOTIFY, CODE], block, 0)).toEqual([
      { type: 'attempt', value: 'com.spotify.client', label: 'Spotify', blocked: true },
      { type: 'warn', label: 'Spotify', seconds: 30, reason: 'not-listed' },
    ]);
    expect(g.tick([SPOTIFY, CODE], block, 29_000)).toEqual([]);
    expect(g.tick([SPOTIFY], block, 30_000)).toEqual([
      { type: 'signal', pids: [200, 201], signal: 'SIGTERM', label: 'Spotify' },
    ]);
    expect(g.tick([SPOTIFY], block, 33_000)).toEqual([]);
    expect(g.tick([SPOTIFY], block, 35_000)).toEqual([
      { type: 'signal', pids: [200, 201], signal: 'SIGKILL', label: 'Spotify' },
    ]);
    expect(g.tick([SPOTIFY], block, 40_000)).toEqual([{ type: 'not-closed', label: 'Spotify' }]);
    // Keeps trying, without a new alert.
    expect(g.tick([SPOTIFY], block, 50_000)).toEqual([]);
    expect(g.tick([SPOTIFY], block, 100_000)).toEqual([
      { type: 'signal', pids: [200, 201], signal: 'SIGKILL', label: 'Spotify' },
    ]);
  });

  it('an app closed after SIGTERM is done; reopened within 10 minutes it gets 5 s', () => {
    const g = new AppGuard(macJudge(AGENT));
    g.tick([SPOTIFY], block, 0);
    g.tick([SPOTIFY], block, 30_000);
    expect(g.tick([], block, 33_000)).toEqual([]);
    expect(g.tick([SPOTIFY], block, 60_000)).toEqual([
      { type: 'attempt', value: 'com.spotify.client', label: 'Spotify', blocked: true },
      { type: 'warn', label: 'Spotify', seconds: 5, reason: 'not-listed' },
    ]);
    expect(g.tick([SPOTIFY], block, 65_000)[0]).toMatchObject({ signal: 'SIGTERM' });
  });

  it('closed by the employee during the warning counts as closed too; after 10 minutes 30 s again', () => {
    const g = new AppGuard(macJudge(AGENT));
    g.tick([SPOTIFY], block, 0);
    g.tick([], block, 10_000);
    expect(g.tick([SPOTIFY], block, 20_000)[1]).toEqual({
      type: 'warn',
      label: 'Spotify',
      seconds: 5,
      reason: 'not-listed',
    });
    g.tick([], block, 21_000);
    expect(g.tick([SPOTIFY], block, 21_000 + 10 * 60_000 + 1)[1]).toMatchObject({ seconds: 30 });
  });

  it('learn mode only counts each launch, never warns or closes', () => {
    const g = new AppGuard(macJudge(AGENT));
    expect(g.tick([SPOTIFY, CODE], learn, 0)).toEqual([
      { type: 'attempt', value: 'com.spotify.client', label: 'Spotify', blocked: false },
    ]);
    expect(g.tick([SPOTIFY], learn, 60_000)).toEqual([]);
    g.tick([], learn, 70_000);
    expect(g.tick([SPOTIFY], learn, 80_000)).toHaveLength(1);
    // Learn mode does not shorten a later warning.
    expect(g.tick([], learn, 81_000)).toEqual([]);
  });

  it('an app added to the list during the warning is left alone', () => {
    const g = new AppGuard(macJudge(AGENT));
    g.tick([SPOTIFY], block, 0);
    const listed = { ...block, apps: new Set([...LIST, 'com.spotify.client']) };
    expect(g.tick([SPOTIFY], listed, 30_000)).toEqual([]);
    expect(g.tick([SPOTIFY], listed, 60_000)).toEqual([]);
  });

  it('switching to log-only or Off during the warning stops the countdown', () => {
    const g = new AppGuard(macJudge(AGENT));
    g.tick([SPOTIFY], block, 0);
    expect(g.tick([SPOTIFY], learn, 30_000)).toEqual([]);
    expect(g.tick([SPOTIFY], learn, 40_000)).toEqual([]);
    const g2 = new AppGuard(macJudge(AGENT));
    g2.tick([SPOTIFY], block, 0);
    expect(g2.tick([SPOTIFY], off, 30_000)).toEqual([]);
  });

  it('log-only becoming On warns about apps already open, counting them as blocked once', () => {
    const g = new AppGuard(macJudge(AGENT));
    g.tick([SPOTIFY], learn, 0);
    expect(g.tick([SPOTIFY], block, 10_000)).toEqual([
      { type: 'attempt', value: 'com.spotify.client', label: 'Spotify', blocked: true },
      { type: 'warn', label: 'Spotify', seconds: 30, reason: 'not-listed' },
    ]);
    expect(g.tick([SPOTIFY], block, 40_000)[0]).toMatchObject({ signal: 'SIGTERM' });
  });

  it('never touches essential, listed or ignored apps', () => {
    const g = new AppGuard(macJudge(AGENT));
    const apps = [
      CODE,
      app(AGENT, 'com.leaderskey.agent'),
      app('/System/Library/CoreServices/Finder.app', 'com.apple.finder'),
      app('/Applications/Helper.app', 'x.helper', { backgroundOnly: true }),
    ];
    for (let t = 0; t <= 120_000; t += 3_000) expect(g.tick(apps, block, t)).toEqual([]);
  });
});

describe('Phase 10 review fixes', () => {
  it('only admin-owned places count: not the home folder by another path, not /usr/local', () => {
    const borrowed = app('/System/Volumes/Data/Users/neha/Chrome.app', 'com.google.Chrome');
    expect(appVerdict(borrowed, LIST, AGENT)).toEqual({
      kind: 'not-listed',
      value: 'com.google.Chrome',
      label: 'Chrome (outside Applications)',
    });
    expect(appVerdict(app('/usr/local/Cellar/x/X.app', null), LIST, AGENT).kind).toBe('not-listed');
    // Safari runs from the read-only Cryptexes volume.
    const safari = '/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app';
    expect(
      appVerdict(app(safari, 'com.apple.Safari'), new Set(['com.apple.Safari']), AGENT),
    ).toEqual({ kind: 'listed' });
  });

  it('the "outside Applications" note survives a long name', () => {
    const long = `/Users/neha/${'A'.repeat(150)}.app`;
    const v = appVerdict(app(long, 'x.long'), LIST, AGENT);
    expect(v.kind === 'not-listed' && v.label.endsWith(' (outside Applications)')).toBe(true);
    expect(v.kind === 'not-listed' && v.label.length).toBe(100);
  });

  it('an allowed app started with its own proxy settings is reported, and closed when On', () => {
    const chrome = app('/Applications/Google Chrome.app', 'com.google.Chrome', {
      proxyFlags: true,
    });
    expect(appVerdict(chrome, LIST, AGENT)).toEqual({ kind: 'own-proxy', label: 'Google Chrome' });

    const logOnly = new AppGuard(macJudge(AGENT));
    expect(logOnly.tick([chrome], learn, 0)).toEqual([
      { type: 'own-proxy', label: 'Google Chrome' },
    ]);
    expect(logOnly.tick([chrome], learn, 3_000)).toEqual([]); // once per launch

    const g = new AppGuard(macJudge(AGENT));
    expect(g.tick([chrome], block, 0)).toEqual([
      { type: 'own-proxy', label: 'Google Chrome' },
      { type: 'warn', label: 'Google Chrome', seconds: 30, reason: 'own-proxy' },
    ]);
    expect(g.tick([chrome], block, 30_000)).toEqual([
      { type: 'signal', pids: [100], signal: 'SIGTERM', label: 'Google Chrome' },
    ]);
    // Opened again the normal way: allowed, nothing more happens.
    const normal = { ...chrome, proxyFlags: false };
    expect(g.tick([normal], block, 31_000)).toEqual([]);
  });

  it('an app whose Info.plist could not be read is left as it was until it can be', () => {
    const g = new AppGuard(macJudge(AGENT));
    g.tick([SPOTIFY], block, 0); // warning started
    const unknown = { ...SPOTIFY, bundleId: null, infoUnknown: true };
    expect(g.tick([unknown], block, 31_000)).toEqual([]);
    // Readable again: the countdown carries on (not restarted, not reset to "reopened").
    expect(g.tick([SPOTIFY], block, 34_000)[0]).toMatchObject({
      type: 'signal',
      signal: 'SIGTERM',
    });
    // An allowed app with an unreadable Info.plist is never warned.
    expect(g.tick([{ ...CODE, bundleId: null, infoUnknown: true }], block, 40_000)).toEqual([]);
  });
});

describe('winAppVerdict (Phase 10b)', () => {
  const ROOT = 'C:\\Windows';
  const AGENT_EXE =
    'C:\\Users\\a\\AppData\\Local\\Programs\\Leaders Key Agent\\Leaders Key Agent.exe';
  const RULES = [
    { name: 'code.exe', publisher: 'Microsoft Corporation' },
    { name: 'canva.exe', publisher: null },
  ];
  const win = (path: string, publisher: string | null, over: Partial<GuardApp> = {}): GuardApp => ({
    bundlePath: path,
    pids: [10],
    bundleId: path.slice(path.lastIndexOf('\\') + 1).toLowerCase(),
    publisher,
    backgroundOnly: false,
    ...over,
  });
  const CODE_EXE = 'C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe';

  it('always allows Windows itself and the agent', () => {
    for (const path of [
      'C:\\Windows\\explorer.exe',
      'c:\\windows\\System32\\Taskmgr.exe',
      'C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe',
    ]) {
      expect(winAppVerdict(win(path, null), RULES, AGENT_EXE, ROOT)).toEqual({
        kind: 'essential',
      });
    }
    expect(winAppVerdict(win(AGENT_EXE.toUpperCase(), null), RULES, AGENT_EXE, ROOT)).toEqual({
      kind: 'essential',
    });
    // A folder that only starts like the Windows folder is not it.
    expect(winAppVerdict(win('C:\\WindowsApps2\\x.exe', null), RULES, AGENT_EXE, ROOT).kind).toBe(
      'not-listed',
    );
    // The trailing separator in %SystemRoot% does not matter.
    expect(
      winAppVerdict(win('C:\\Windows\\notepad.exe', null), RULES, null, 'C:\\Windows\\'),
    ).toEqual({ kind: 'essential' });
    // No known Windows folder: nothing is essential by location.
    expect(winAppVerdict(win('C:\\Windows\\notepad.exe', null), RULES, null, '').kind).toBe(
      'not-listed',
    );
  });

  it('a program copied into a Windows folder a standard user can write to is not Windows', () => {
    for (const path of [
      'C:\\Windows\\Temp\\game.exe',
      'C:\\Windows\\Tasks\\game.exe',
      'C:\\Windows\\tracing\\game.exe',
      'C:\\Windows\\System32\\spool\\drivers\\color\\game.exe',
      'C:\\Windows\\System32\\Tasks\\Microsoft\\Windows\\SyncCenter\\game.exe',
      'C:\\Windows\\SysWOW64\\com\\dmp\\game.exe',
      'C:\\Windows\\System32\\Microsoft\\Crypto\\RSA\\MachineKeys\\game.exe',
    ]) {
      expect(winAppVerdict(win(path, null), RULES, AGENT_EXE, ROOT).kind, path).toBe('not-listed');
    }
    // Real Windows programs with similar names stay allowed.
    for (const path of [
      'C:\\Windows\\System32\\taskhostw.exe',
      'C:\\Windows\\System32\\TaskMgr.exe',
      'C:\\Windows\\System32\\comp.exe',
    ]) {
      expect(winAppVerdict(win(path, null), RULES, AGENT_EXE, ROOT).kind, path).toBe('essential');
    }
  });

  it('allows a listed program only with the publisher the entry names', () => {
    expect(winAppVerdict(win(CODE_EXE, 'Microsoft Corporation'), RULES, AGENT_EXE, ROOT)).toEqual({
      kind: 'listed',
    });
    expect(
      winAppVerdict(win(CODE_EXE, ' microsoft  corporation '), RULES, AGENT_EXE, ROOT),
    ).toEqual({ kind: 'listed' });
    // A renamed copy of another program: wrong signer or none.
    expect(winAppVerdict(win(CODE_EXE, 'Spotify AB'), RULES, AGENT_EXE, ROOT)).toEqual({
      kind: 'not-listed',
      value: 'code.exe',
      label: 'Code',
      publisher: 'Spotify AB',
    });
    expect(winAppVerdict(win(CODE_EXE, null), RULES, AGENT_EXE, ROOT)).toEqual({
      kind: 'not-listed',
      value: 'code.exe',
      label: 'Code',
    });
    // An entry without a publisher allows the file name with any signer or none.
    expect(winAppVerdict(win('D:\\Apps\\Canva.exe', null), RULES, AGENT_EXE, ROOT)).toEqual({
      kind: 'listed',
    });
  });

  it('reports unlisted programs with a value the server accepts', () => {
    const v = winAppVerdict(win('C:\\Games\\Spotify.exe', 'Spotify AB'), RULES, AGENT_EXE, ROOT);
    expect(v).toEqual({
      kind: 'not-listed',
      value: 'spotify.exe',
      label: 'Spotify',
      publisher: 'Spotify AB',
    });
    expect(attemptExeName('my<app>.exe')).toBe('my-app-.exe');
    expect(attemptExeName('__.exe')).toBe('program.exe');
    expect(attemptExeName(`${'a'.repeat(300)}.exe`)).toHaveLength(104);
  });

  it('an allowed program with proxy switches is closed as own-proxy', () => {
    expect(
      winAppVerdict(
        win(CODE_EXE, 'Microsoft Corporation', { proxyFlags: true }),
        RULES,
        null,
        ROOT,
      ),
    ).toEqual({ kind: 'own-proxy', label: 'Code' });
  });

  it('the guard runs the Windows check and passes the publisher on', () => {
    const g = new AppGuard(winJudge(AGENT_EXE, ROOT));
    const rules: GuardRules = { log: true, block: false, apps: new Set(), windowsApps: RULES };
    expect(g.tick([win('C:\\Games\\Spotify.exe', 'Spotify AB')], rules, 0)).toEqual([
      {
        type: 'attempt',
        value: 'spotify.exe',
        label: 'Spotify',
        publisher: 'Spotify AB',
        blocked: false,
      },
    ]);
    expect(g.tick([win(CODE_EXE, 'Microsoft Corporation')], rules, 1)).toEqual([]);
  });
});
