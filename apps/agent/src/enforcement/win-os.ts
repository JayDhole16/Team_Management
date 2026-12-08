import { win32 } from 'node:path';
import type { RunCommand } from '../os/types';
import type { GuardApp } from './app-guard';
import type { AppSource } from './app-source';
import type { SystemProxy } from './system-proxy';
import type { GuardSpec, WinHelper } from './win-helper';
import {
  exeOf,
  WIN_BYPASS,
  WIN_PROXY_SWITCH_RE,
  WinAppsSchema,
  winPathKey,
  WinPidsSchema,
  winProxyInUse,
  winProxyIsOurs,
  WinProxySchema,
  WinSignersSchema,
  type WinProxy,
} from './win-parse';

/** Signature answers are asked for again after this long (the helper keeps them per file). */
const SIGNER_TTL_MS = 10 * 60_000;
/** At most this many signature checks per app check (each reads the whole program file). */
const SIGNERS_PER_CHECK = 4;
/** A signature check that got no answer is asked again after this long, alone; after two
 *  misses the program counts as not signed (until SIGNER_TTL_MS). */
const SIGNER_RETRY_MS = 60_000;
/** A program asked to close that hides its window (to the tray) is ended this long after. */
const HIDDEN_KILL_MS = 5_000;
/** Command lines are checked for proxy switches this often. */
const FLAGS_MS = 15_000;
const MAX_FLAG_PIDS = 64;

/** Never this agent, its parent or system processes. */
function safePid(pid: number): boolean {
  return Number.isInteger(pid) && pid > 4 && pid !== process.pid && pid !== process.ppid;
}

/**
 * Windows: programs with a window (like Alt+Tab), grouped by program file, with who signed
 * them. Closing uses taskkill: first a normal close request, then /F. A program that answers the
 * close request by hiding in the tray (it leaves the window list but keeps running) is ended
 * with /F too.
 */
export class WinAppSource implements AppSource {
  private readonly signers = new Map<string, { at: number; publisher: string | null }>();
  private readonly signerMisses = new Map<string, { at: number; count: number }>();
  /** Asked to close: pid → its program file name, and when it is ended if it only hid. */
  private readonly closing = new Map<number, { exe: string; due: number | null }>();
  private lastExe = new Map<number, string>();
  private flagged = new Set<number>();
  private flagsAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly deps: {
      helper: WinHelper;
      run: RunCommand;
      /** %SystemRoot%\System32, for taskkill's full path. */
      system32: string;
      /** Always allowed (no signature needed): the Windows folder, the agent. */
      essential: (path: string) => boolean;
    },
  ) {}

  async list(now: number): Promise<GuardApp[]> {
    const raw = WinAppsSchema.parse(await this.deps.helper.request('apps', {}, 10_000));
    const byPath = new Map<string, { path: string; pids: number[] }>();
    for (const r of raw) {
      if (!safePid(r.pid)) continue;
      const key = winPathKey(r.path);
      const entry = byPath.get(key) ?? { path: r.path, pids: [] };
      entry.pids.push(r.pid);
      byPath.set(key, entry);
    }
    await this.endHidden(raw, now);
    const checked = [...byPath.values()].filter((a) => !this.deps.essential(a.path));
    await this.askSigners(checked, now);

    if (now - this.flagsAt >= FLAGS_MS) {
      try {
        const pids = checked.flatMap((a) => a.pids).slice(0, MAX_FLAG_PIDS);
        const found = WinPidsSchema.parse(
          await this.deps.helper.request(
            'proxyflags',
            { pids, pattern: WIN_PROXY_SWITCH_RE.source },
            15_000,
          ),
        );
        this.flagged = new Set(found);
        this.flagsAt = now;
      } catch {
        // Checked again at the next app check.
      }
    }
    if (this.signers.size > 1000) this.signers.clear();

    return [...byPath.values()].map((a): GuardApp => {
      const base: GuardApp = {
        bundlePath: a.path,
        pids: a.pids,
        bundleId: exeOf(a.path),
        backgroundOnly: false,
        proxyFlags: a.pids.some((p) => this.flagged.has(p)),
      };
      if (this.deps.essential(a.path)) return base;
      const s = this.signers.get(winPathKey(a.path));
      return s ? { ...base, publisher: s.publisher } : { ...base, infoUnknown: true };
    });
  }

  async close(pids: readonly number[], signal: 'SIGTERM' | 'SIGKILL'): Promise<void> {
    for (const pid of pids) {
      if (!safePid(pid)) continue;
      // Only that program: not /T, which would also end programs it started (the agent too, if
      // it was started from there).
      const args = signal === 'SIGKILL' ? ['/F', '/PID', String(pid)] : ['/PID', String(pid)];
      const exe = this.lastExe.get(pid);
      if (signal === 'SIGTERM' && exe) this.closing.set(pid, { exe, due: null });
      if (signal === 'SIGKILL') this.closing.delete(pid);
      await this.taskkill(args);
    }
  }

  /** Programs asked to close that left the window list but may still run (tray): ended. */
  private async endHidden(raw: readonly { pid: number; path: string }[], now: number) {
    this.lastExe = new Map(raw.map((r) => [r.pid, exeOf(r.path)]));
    for (const [pid, c] of [...this.closing]) {
      if (this.lastExe.has(pid)) {
        // Still has a window: the app guard ends it itself after its own wait.
        this.closing.delete(pid);
      } else if (c.due === null) {
        c.due = now + HIDDEN_KILL_MS;
      } else if (now >= c.due) {
        this.closing.delete(pid);
        // The name filter keeps a new process that got the same id safe.
        await this.taskkill(['/F', '/FI', `PID eq ${pid}`, '/FI', `IMAGENAME eq ${c.exe}`]);
      }
    }
  }

  private async askSigners(checked: readonly { path: string }[], now: number): Promise<void> {
    const due = checked.filter((a) => {
      const key = winPathKey(a.path);
      const s = this.signers.get(key);
      const miss = this.signerMisses.get(key);
      return (!s || now - s.at >= SIGNER_TTL_MS) && (!miss || now - miss.at >= SIGNER_RETRY_MS);
    });
    // A program that got no answer before is asked alone, so it cannot hold up the others.
    const retry = due.find((a) => this.signerMisses.has(winPathKey(a.path)));
    const ask = retry ? [retry] : due.slice(0, SIGNERS_PER_CHECK);
    if (ask.length === 0) return;
    try {
      const answers = WinSignersSchema.parse(
        await this.deps.helper.request('signers', { paths: ask.map((a) => a.path) }, 30_000),
      );
      for (const a of answers) {
        const key = winPathKey(a.path);
        this.signerMisses.delete(key);
        // Unreadable signature: counts as not signed (an entry naming a publisher fails).
        this.signers.set(key, { at: now, publisher: a.failed ? null : a.publisher });
      }
    } catch {
      // No answer: asked again in a minute, alone. Twice: counts as not signed for now.
      for (const a of ask) {
        const key = winPathKey(a.path);
        const count = (this.signerMisses.get(key)?.count ?? 0) + 1;
        if (count >= 2) {
          this.signerMisses.delete(key);
          this.signers.set(key, { at: now, publisher: null });
        } else {
          this.signerMisses.set(key, { at: now, count });
        }
      }
    }
    if (this.signerMisses.size > 1000) this.signerMisses.clear();
  }

  private async taskkill(args: string[]): Promise<void> {
    try {
      await this.deps.run(win32.join(this.deps.system32, 'taskkill.exe'), args);
    } catch {
      // Already gone, or not ours to close: the guard reports an app that keeps running.
    }
  }
}

/**
 * Windows: the current user's WinINET proxy (what Settings > Network > Proxy shows), which
 * Chrome, Edge and Firefox (by default) follow. No admin rights. Never set without the safety
 * net: the helper is armed and its guard runs (puts the settings back if the agent ends), and a
 * RunOnce entry runs the emergency script at the next sign-in, for a restart during a session.
 */
export class WinSystemProxy implements SystemProxy {
  constructor(
    private readonly deps: {
      helper: WinHelper;
      /** The RunOnce command line; null when it would be too long (then the proxy is never
       *  set: a restart during a session must not leave the laptop without internet). */
      runOnceCommand: string | null;
      /** The guard's details; null when the emergency script could not be saved (then the
       *  proxy is never set). */
      guard: GuardSpec | null;
      log?: (message: string, meta?: Record<string, unknown>) => void;
    },
  ) {}

  private async read(): Promise<WinProxy> {
    return WinProxySchema.parse(await this.deps.helper.request('proxy-get'));
  }

  async backup(port: number): Promise<WinProxy | null> {
    const now = await this.read();
    return winProxyIsOurs(now, port) ? null : now;
  }

  async set(port: number, backup: unknown): Promise<void> {
    const saved = WinProxySchema.nullable().catch(null).parse(backup);
    const command = this.deps.runOnceCommand;
    if (command === null) throw new Error('no restart safety entry');
    // Both safety nets first: the guard (agent crash) and RunOnce (restart, sign-out).
    const guarded = await this.deps.helper.arm(port, saved, this.deps.guard);
    if (!guarded) {
      await this.deps.helper.disarm();
      throw new Error('the safety guard could not be started');
    }
    try {
      await this.deps.helper.request('runonce-set', { command });
    } catch (err) {
      await this.deps.helper.disarm();
      throw err;
    }
    await this.deps.helper.request('proxy-set', { port, bypass: WIN_BYPASS });
  }

  /** Every minute while set: a guard that ended (killed, crashed) is started again. */
  async keepSafe(port: number, backup: unknown): Promise<void> {
    const saved = WinProxySchema.nullable().catch(null).parse(backup);
    if (!(await this.deps.helper.arm(port, saved, this.deps.guard))) {
      this.deps.log?.('the safety guard is not running');
    }
  }

  async restore(port: number, backup: unknown): Promise<void> {
    const saved = WinProxySchema.nullable().catch(null).parse(backup);
    await this.deps.helper.request('proxy-restore', { port, backup: saved });
    await this.deps.helper.disarm();
    try {
      await this.deps.helper.request('runonce-clear');
    } catch {
      // Harmless: the entry only puts settings back that still point at the filter.
    }
  }

  async inUse(port: number): Promise<boolean | null> {
    try {
      return winProxyInUse(await this.read(), port);
    } catch {
      return null;
    }
  }
}

/** RunOnce values longer than this are not run by Windows. */
const RUN_ONCE_MAX = 259;

/** The RunOnce command: Windows PowerShell runs the emergency script saved in the data folder. */
export function runOnceCommand(system32: string, scriptPath: string): string | null {
  const ps = win32.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const cmd = `"${ps}" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${scriptPath}"`;
  if (cmd.length > RUN_ONCE_MAX || scriptPath.includes('"')) return null;
  return cmd;
}
