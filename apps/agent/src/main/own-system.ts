import { spawn } from 'node:child_process';
import { win32 } from 'node:path';
import { createInterface } from 'node:readline';
import { MAC_WATCHDOG_SCRIPT, type WatchdogChild } from '../enforcement/mac-own-proxy';
import { HELPER_ARGS, type HelperChild } from '../enforcement/win-helper';

/**
 * Starts win-helper.ps1 in Windows PowerShell (full path, never from PATH). Not detached:
 * Windows PowerShell does nothing without a console. It is ended together with the agent; the
 * guard it starts when armed is what puts the proxy settings back then (Phase 10b).
 */
export function spawnWinHelper(system32: string): HelperChild {
  const ps = win32.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(ps, HELPER_ARGS, {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  // A closed pipe must never crash the agent.
  child.stdin.on('error', () => undefined);
  child.stdout.on('error', () => undefined);
  const lines = createInterface({ input: child.stdout });
  const exitListeners: (() => void)[] = [];
  let exited = false;
  const exit = () => {
    if (exited) return;
    exited = true;
    lines.close();
    for (const l of exitListeners) l();
  };
  child.once('exit', exit);
  child.once('error', exit);
  return {
    write: (line) => {
      child.stdin.write(`${line}\n`);
    },
    end: () => {
      child.stdin.end();
    },
    kill: () => {
      child.kill();
    },
    onLine: (listener) => {
      lines.on('line', listener);
    },
    onExit: (listener) => {
      if (exited) listener();
      else exitListeners.push(listener);
    },
  };
}

/**
 * Personal Mac: a /bin/sh that waits on stdin and puts the web proxies back if the agent dies
 * (arguments from watchdogArgs). "done" on stdin: the agent did it itself.
 */
export function spawnMacWatchdog(args: string[]): WatchdogChild {
  const child = spawn('/bin/sh', ['-c', MAC_WATCHDOG_SCRIPT, 'lk-proxy-watchdog', ...args], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.stdin.on('error', () => undefined);
  child.on('error', () => undefined);
  child.unref();
  return {
    done: () => {
      try {
        child.stdin.end('done\n');
      } catch {
        // Already gone.
      }
    },
  };
}
