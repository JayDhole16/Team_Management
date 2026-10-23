import { describe, expect, it } from 'vitest';
import { win32 } from 'node:path';
import { createFakeOs, createMacOs, createWindowsOs } from './adapters';
import {
  parseMacProcessNames,
  parseMacPs,
  parseWindowsProcessNames,
  parseWindowsTasklist,
  sumCpuTimes,
} from './parse';
import type { IdleSource, RunCommand } from './types';

describe('parseMacPs', () => {
  it('keeps .app programs, skips daemons, CLI tools and helper apps inside another app', () => {
    const output = [
      '    1 /sbin/launchd',
      '  412 /System/Library/CoreServices/Finder.app/Contents/MacOS/Finder',
      ' 1033 /Applications/Visual Studio Code.app/Contents/MacOS/Electron',
      ' 1040 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper',
      ' 2001 /usr/local/bin/node',
      ' 2002 /Applications/Utilities/Terminal.app/Contents/MacOS/Terminal',
      '',
    ].join('\n');
    expect(parseMacPs(output)).toEqual([
      {
        pid: 412,
        name: 'Finder',
        path: '/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder',
        bundlePath: '/System/Library/CoreServices/Finder.app',
      },
      {
        pid: 1033,
        name: 'Visual Studio Code',
        path: '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
        bundlePath: '/Applications/Visual Studio Code.app',
      },
      {
        pid: 2002,
        name: 'Terminal',
        path: '/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal',
        bundlePath: '/Applications/Utilities/Terminal.app',
      },
    ]);
  });
});

describe('parseWindowsTasklist', () => {
  it('keeps processes that have a window, handles quotes and commas', () => {
    const output = [
      '"System Idle Process","0","Services","0","8 K","Unknown","NT AUTHORITY\\SYSTEM","10:00:00","N/A"',
      '"Code.exe","5120","Console","1","210,512 K","Running","PC\\rahul","0:01:02","main.ts - Team-Ops - Visual Studio Code"',
      '"chrome.exe","6000","Console","1","90,000 K","Running","PC\\rahul","0:00:10","Inbox, ""Work"" - Chrome"',
      '"svchost.exe","800","Services","0","12,000 K","Unknown","N/A","0:00:01","N/A"',
      '',
    ].join('\r\n');
    expect(parseWindowsTasklist(output)).toEqual([
      { pid: 5120, name: 'Code.exe', path: null, bundlePath: null },
      { pid: 6000, name: 'chrome.exe', path: null, bundlePath: null },
    ]);
  });
});

const cpus = () => [
  { times: { user: 100, nice: 0, sys: 50, idle: 800, irq: 50 } },
  { times: { user: 300, nice: 0, sys: 100, idle: 600, irq: 0 } },
];

describe('process names and CPU times (background work, PRD Q7)', () => {
  it('macOS ps -c prints one name per line', () => {
    expect(parseMacProcessNames('  ffmpeg\nkernel_task\n\n Blender \n')).toEqual([
      'ffmpeg',
      'kernel_task',
      'Blender',
    ]);
  });

  it('Windows tasklist csv: the image names only', () => {
    const out =
      '"System Idle Process","0","Services","0","8 K"\r\n"Adobe Media Encoder.exe","4120","Console","1","512,004 K"\r\n';
    expect(parseWindowsProcessNames(out)).toEqual([
      'System Idle Process',
      'Adobe Media Encoder.exe',
    ]);
  });

  it('sums busy and total time over all cores', () => {
    expect(sumCpuTimes(cpus())).toEqual({ busy: 600, total: 2000 });
  });

  it('the adapters run ps / tasklist with full paths and no window titles', async () => {
    const calls: string[] = [];
    const run: RunCommand = async (file, args) => {
      calls.push(`${file} ${args.join(' ')}`);
      return '';
    };
    const idleSource = { getSystemIdleTime: () => 0, getSystemIdleState: () => 'active' as const };
    await createMacOs({
      idle: idleSource,
      run,
      fallbackBeep: () => undefined,
      cpus,
    }).processNames();
    await createWindowsOs({
      idle: idleSource,
      run,
      fallbackBeep: () => undefined,
      cpus,
      systemRoot: win32.join('C:', 'Windows'),
    }).processNames();
    expect(calls).toEqual([
      '/bin/ps -axco comm=',
      `${win32.join('C:', 'Windows', 'System32', 'tasklist.exe')} /fo csv /nh`,
    ]);
  });
});

describe('OS adapters', () => {
  const idle = (seconds: number, state: ReturnType<IdleSource['getSystemIdleState']>) =>
    ({ getSystemIdleTime: () => seconds, getSystemIdleState: () => state }) satisfies IdleSource;

  it('read idle time and the lock state from powerMonitor', () => {
    const run: RunCommand = async () => '';
    const mac = createMacOs({ idle: idle(42, 'locked'), run, fallbackBeep: () => undefined, cpus });
    expect(mac.idleSeconds()).toBe(42);
    expect(mac.isScreenLocked()).toBe(true);
    const win = createWindowsOs({
      idle: idle(7, 'active'),
      run,
      fallbackBeep: () => undefined,
      cpus,
    });
    expect(win.isScreenLocked()).toBe(false);
  });

  it('run the OS commands without a shell and fall back to a plain beep', async () => {
    const calls: string[] = [];
    let fallbacks = 0;
    const run: RunCommand = async (file, args) => {
      calls.push(`${file} ${args.join(' ')}`);
      if (file.endsWith('powershell.exe')) throw new Error('no audio device');
      return '  9 /Applications/Slack.app/Contents/MacOS/Slack\n';
    };
    const mac = createMacOs({
      idle: idle(0, 'active'),
      run,
      fallbackBeep: () => fallbacks++,
      cpus,
    });
    expect((await mac.runningApps()).map((a) => a.name)).toEqual(['Slack']);
    await mac.beep();
    const win = createWindowsOs({
      idle: idle(0, 'active'),
      run,
      fallbackBeep: () => fallbacks++,
      cpus,
      systemRoot: win32.join('D:', 'Win'),
    });
    await win.beep();
    // Full paths, never a same-named program from the current folder or PATH.
    expect(calls[0]).toBe('/bin/ps -axo pid=,comm=');
    expect(calls[1]).toBe('/usr/bin/afplay /System/Library/Sounds/Ping.aiff');
    const powershell = win32.join('D:', 'Win', 'System32', 'WindowsPowerShell', 'v1.0');
    expect(calls[2]?.startsWith(`${win32.join(powershell, 'powershell.exe')} -NoProfile`)).toBe(
      true,
    );
    expect(fallbacks).toBe(1);
  });

  it('the fake is driven by the test', async () => {
    const fake = createFakeOs({ idleSec: 30 });
    fake.locked = true;
    await fake.beep();
    expect([fake.idleSeconds(), fake.isScreenLocked(), fake.beeps]).toEqual([30, true, 1]);
  });
});
