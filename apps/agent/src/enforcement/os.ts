import type { RunCommand } from '../os/types';
import { isTrueish, parseGuardPs, parseProxyFlagPids, type GuardProcess } from './mac-parse';

export type SignalResult = 'sent' | 'gone' | 'denied';

/**
 * What restricted mode needs from macOS (agent rule: OS calls behind an interface with a fake
 * for tests). Runs as the employee: nothing here needs admin rights. The proxy settings
 * themselves are set by the root helper, never by the agent.
 */
export interface EnforcementOs {
  /** This account's processes that run from inside an .app bundle. */
  appProcesses(): Promise<GuardProcess[]>;
  /** From the bundle's Info.plist. Rejects when plutil gave no answer (timeout, could not
   *  start): the caller must not take that as "no bundle id". */
  bundleInfo(bundlePath: string): Promise<{ bundleId: string | null; backgroundOnly: boolean }>;
  signal(pid: number, signal: 'SIGTERM' | 'SIGKILL'): SignalResult;
  /** `scutil --proxy` output. */
  proxySettings(): Promise<string>;
  /** The account shown on screen now (fast user switching), or null. */
  consoleUser(): Promise<string | null>;
}

/** Never signals itself, its parent or system processes. */
function safePid(pid: number): boolean {
  return Number.isInteger(pid) && pid > 1 && pid !== process.pid && pid !== process.ppid;
}

export function signalProcess(
  pid: number,
  signal: 'SIGTERM' | 'SIGKILL',
  kill: (pid: number, signal: string) => void = (p, s) => process.kill(p, s),
): SignalResult {
  if (!safePid(pid)) return 'denied';
  try {
    kill(pid, signal);
    return 'sent';
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === 'ESRCH' ? 'gone' : 'denied';
  }
}

/** macOS: full program paths only, never a shell. */
export function createMacEnforcementOs(run: RunCommand): EnforcementOs {
  const plistKey = async (bundlePath: string, key: string): Promise<string | null> => {
    try {
      const out = await run('/usr/bin/plutil', [
        '-extract',
        key,
        'raw',
        '-o',
        '-',
        `${bundlePath}/Contents/Info.plist`,
      ]);
      return out.trim() || null;
    } catch (err) {
      // plutil exits with 1 for a missing key or Info.plist: that is an answer (none). A timeout
      // or a failure to start is not, and must never make an allowed app look unlisted.
      const e = err as { code?: unknown; killed?: boolean } | undefined;
      if (typeof e?.code === 'number' && !e.killed) return null;
      throw err;
    }
  };
  return {
    // -x without -a: this account's processes only.
    async appProcesses() {
      const processes = parseGuardPs(await run('/bin/ps', ['-xo', 'pid=,comm=']));
      // Arguments are only tested for the proxy switches below, never kept or logged.
      let flagged = new Set<number>();
      try {
        flagged = parseProxyFlagPids(await run('/bin/ps', ['-xww', '-o', 'pid=,args=']));
      } catch {
        // No answer this time: checked again in 3 s.
      }
      return processes.map((p) => ({ ...p, proxyFlags: p.main && flagged.has(p.pid) }));
    },
    async bundleInfo(bundlePath) {
      const [bundleId, background] = await Promise.all([
        plistKey(bundlePath, 'CFBundleIdentifier'),
        plistKey(bundlePath, 'LSBackgroundOnly'),
      ]);
      return { bundleId, backgroundOnly: background !== null && isTrueish(background) };
    },
    signal: (pid, sig) => signalProcess(pid, sig),
    proxySettings: () => run('/usr/sbin/scutil', ['--proxy']),
    async consoleUser() {
      try {
        const name = (await run('/usr/bin/stat', ['-f', '%Su', '/dev/console'])).trim();
        return name || null;
      } catch {
        return null;
      }
    },
  };
}

/** For tests: values set by the test; signals are recorded and remove the process. */
export interface FakeEnforcementOs extends EnforcementOs {
  processes: GuardProcess[];
  info: Record<string, { bundleId: string | null; backgroundOnly?: boolean }>;
  scutil: string;
  console: string | null;
  signals: { pid: number; signal: string }[];
  /** Processes that ignore every signal. */
  stubborn: Set<number>;
  /** Bundles whose Info.plist cannot be read right now (plutil timed out). */
  infoFails: Set<string>;
}

export function createFakeEnforcementOs(
  initial: Partial<Pick<FakeEnforcementOs, 'processes' | 'info' | 'scutil' | 'console'>> = {},
): FakeEnforcementOs {
  const fake: FakeEnforcementOs = {
    processes: initial.processes ?? [],
    info: initial.info ?? {},
    scutil: initial.scutil ?? '',
    console: initial.console ?? null,
    signals: [],
    stubborn: new Set(),
    infoFails: new Set(),
    appProcesses: async () => [...fake.processes],
    bundleInfo: async (path) => {
      if (fake.infoFails.has(path)) throw new Error('plutil timed out');
      const i = fake.info[path];
      return { bundleId: i?.bundleId ?? null, backgroundOnly: i?.backgroundOnly ?? false };
    },
    signal(pid, signal) {
      fake.signals.push({ pid, signal });
      if (!fake.processes.some((p) => p.pid === pid)) return 'gone';
      if (!fake.stubborn.has(pid)) fake.processes = fake.processes.filter((p) => p.pid !== pid);
      return 'sent';
    },
    proxySettings: async () => fake.scutil,
    consoleUser: async () => fake.console,
  };
  return fake;
}
