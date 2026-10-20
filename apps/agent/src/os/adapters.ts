import { win32 } from 'node:path';
import { parseMacPs, parseWindowsTasklist } from './parse';
import type { IdleSource, OsAdapter, RunCommand, RunningApp } from './types';

interface Deps {
  idle: IdleSource;
  run: RunCommand;
  /** Windows folder (%SystemRoot%), for full program paths. */
  systemRoot?: string;
  /** Electron's `shell.beep()`: the fallback when the OS sound command fails. */
  fallbackBeep: () => void;
}

function lockedOf(idle: IdleSource): boolean {
  // The threshold does not matter for 'locked'; 1 s keeps it cheap.
  return idle.getSystemIdleState(1) === 'locked';
}

async function beepWith(run: () => Promise<unknown>, fallback: () => void): Promise<void> {
  try {
    await run();
  } catch {
    fallback();
  }
}

/** macOS: Electron's powerMonitor, `ps` for apps, `afplay` for a system sound. */
export function createMacOs({ idle, run, fallbackBeep }: Deps): OsAdapter {
  return {
    platform: 'macos',
    idleSeconds: () => idle.getSystemIdleTime(),
    isScreenLocked: () => lockedOf(idle),
    // Needs no extra macOS permission (unlike asking System Events).
    // Full paths: never a program of the same name from the current folder or PATH.
    runningApps: async (): Promise<RunningApp[]> =>
      parseMacPs(await run('/bin/ps', ['-axo', 'pid=,comm='])),
    beep: () =>
      beepWith(() => run('/usr/bin/afplay', ['/System/Library/Sounds/Ping.aiff']), fallbackBeep),
  };
}

/** Windows: Electron's powerMonitor, `tasklist` for apps, a system sound via PowerShell. */
export function createWindowsOs({
  idle,
  run,
  fallbackBeep,
  systemRoot = win32.join('C:', 'Windows'),
}: Deps): OsAdapter {
  // Full paths: Windows looks in the current folder before PATH.
  const system32 = win32.join(systemRoot, 'System32');
  return {
    platform: 'windows',
    idleSeconds: () => idle.getSystemIdleTime(),
    isScreenLocked: () => lockedOf(idle),
    runningApps: async (): Promise<RunningApp[]> =>
      // `/v` is the only way tasklist tells which programs have a window. The window titles it
      // also prints are dropped by the parser and never stored or sent.
      parseWindowsTasklist(
        await run(win32.join(system32, 'tasklist.exe'), ['/v', '/fo', 'csv', '/nh']),
      ),
    beep: () =>
      beepWith(
        () =>
          run(win32.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            '[System.Media.SystemSounds]::Exclamation.Play(); Start-Sleep -Milliseconds 400',
          ]),
        fallbackBeep,
      ),
  };
}

/** For tests and for running on an unsupported OS. Values are set by the test. */
export interface FakeOs extends OsAdapter {
  idleSec: number;
  locked: boolean;
  apps: RunningApp[];
  beeps: number;
}

export function createFakeOs(
  initial: Partial<Pick<FakeOs, 'idleSec' | 'locked' | 'apps'>> = {},
): FakeOs {
  const fake: FakeOs = {
    platform: 'fake',
    idleSec: initial.idleSec ?? 0,
    locked: initial.locked ?? false,
    apps: initial.apps ?? [],
    beeps: 0,
    idleSeconds: () => fake.idleSec,
    isScreenLocked: () => fake.locked,
    runningApps: async () => fake.apps,
    beep: async () => {
      fake.beeps += 1;
    },
  };
  return fake;
}
