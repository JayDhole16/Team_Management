import helperScript from './win-helper.ps1?raw';
import { parseHelperLine } from './win-parse';

/** A started helper process, as the client sees it (node:child_process in main, a fake in tests). */
export interface HelperChild {
  /** One line to its stdin. */
  write(line: string): void;
  /** Close its stdin: it puts the proxy back if armed, then exits. */
  end(): void;
  /** Stop it at once (no proxy restore: used only while the agent itself still runs). */
  kill(): void;
  onLine(listener: (line: string) => void): void;
  onExit(listener: () => void): void;
}

export type SpawnHelper = () => HelperChild;

/**
 * The command line: Windows PowerShell reads the helper (base64, first stdin line) and runs it
 * with the rest of stdin. Plain text on purpose (no -EncodedCommand), so anyone looking at the
 * process can read what it does; the script is in the agent's source (win-helper.ps1).
 */
export const HELPER_BOOTSTRAP =
  "$ErrorActionPreference='Stop';" +
  '$r=New-Object IO.StreamReader([Console]::OpenStandardInput(),(New-Object Text.UTF8Encoding $false));' +
  '$s=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($r.ReadLine()));' +
  '& ([ScriptBlock]::Create($s)) $r';

export const HELPER_ARGS = ['-NoProfile', '-NonInteractive', '-Command', HELPER_BOOTSTRAP];

/** `arm` waits up to 8 s for a new guard to say it is watching (win-helper.ps1). */
const ARM_TIMEOUT_MS = 20_000;

/** What the guard needs: the agent's process, and the emergency script with its state file. */
export interface GuardSpec {
  agentPid: number;
  script: string;
  stateFile: string;
}

export class HelperError extends Error {
  override readonly name = 'HelperError';
}

export interface WinHelperOptions {
  spawn: SpawnHelper;
  /** For tests; the real helper otherwise. */
  script?: string;
  /** Compiling its C# takes a few seconds the first time. */
  startTimeoutMs?: number;
  /** Not armed and unused this long: it is stopped (started again when needed). */
  idleMs?: number;
  /** After a failed start, the next try waits this long (e.g. PowerShell is blocked here). */
  retryAfterMs?: number;
  now?: () => number;
}

interface Waiter {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * The client for win-helper.ps1. Requests go one at a time (the helper answers in order), each
 * with its own time limit; a helper that stops answering is replaced. A replacement is armed
 * again before anything else, so the safety net for the proxy settings stays in place.
 */
export class WinHelper {
  private child: HelperChild | null = null;
  private starting: Promise<HelperChild> | null = null;
  private readonly waiting = new Map<number, Waiter>();
  private nextId = 1;
  private armedWith: { port: number; backup: unknown; guard: GuardSpec | null } | null = null;
  private failedAt: number | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;
  private readonly startTimeoutMs: number;
  private readonly idleMs: number;
  private readonly retryAfterMs: number;
  private readonly now: () => number;

  constructor(private readonly opts: WinHelperOptions) {
    this.startTimeoutMs = opts.startTimeoutMs ?? 30_000;
    this.idleMs = opts.idleMs ?? 2 * 60_000;
    this.retryAfterMs = opts.retryAfterMs ?? 60_000;
    this.now = opts.now ?? Date.now;
  }

  get armed(): boolean {
    return this.armedWith !== null;
  }

  get running(): boolean {
    return this.child !== null;
  }

  /** One request, after the ones before it. Rejects with HelperError on any failure. */
  request(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 10_000): Promise<unknown> {
    const run = this.queue.then(() => this.requestNow(cmd, args, timeoutMs));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * From now on, a helper whose stdin closes puts `backup` back (if still ours) first, and the
   * guard (see win-helper.ps1) is running. Resolves with whether the guard runs.
   */
  async arm(port: number, backup: unknown, guard: GuardSpec | null = null): Promise<boolean> {
    this.armedWith = { port, backup, guard };
    const answer = await this.request('arm', { port, backup, guard }, ARM_TIMEOUT_MS);
    return (answer as { guard?: unknown } | null)?.guard === true;
  }

  async disarm(): Promise<void> {
    this.armedWith = null;
    await this.request('disarm');
  }

  /** The agent is quitting: stdin closes, so an armed helper restores the proxy and exits. */
  close(): void {
    this.closed = true;
    this.clearIdle();
    const child = this.child;
    this.child = null;
    child?.end();
  }

  private async requestNow(
    cmd: string,
    args: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<unknown> {
    this.clearIdle();
    try {
      const child = await this.start();
      return await this.send(child, cmd, args, timeoutMs);
    } finally {
      this.scheduleIdle();
    }
  }

  private start(): Promise<HelperChild> {
    if (this.closed) return Promise.reject(new HelperError('closed'));
    if (this.child) return Promise.resolve(this.child);
    if (this.starting) return this.starting;
    if (this.failedAt !== null && this.now() - this.failedAt < this.retryAfterMs) {
      return Promise.reject(new HelperError('unavailable'));
    }
    const started = new Promise<HelperChild>((resolve, reject) => {
      let child: HelperChild;
      try {
        child = this.opts.spawn();
      } catch {
        reject(new HelperError('could not start'));
        return;
      }
      let ready = false;
      const timer = setTimeout(() => {
        if (ready) return;
        reject(new HelperError('start timed out'));
        child.kill();
      }, this.startTimeoutMs);
      child.onLine((line) => {
        const msg = parseHelperLine(line);
        if (!msg) return;
        if ('ready' in msg) {
          if (ready) return;
          ready = true;
          clearTimeout(timer);
          this.child = child;
          resolve(child);
          return;
        }
        const w = this.waiting.get(msg.id);
        if (!w) return;
        this.waiting.delete(msg.id);
        clearTimeout(w.timer);
        if (msg.ok) w.resolve(msg.data);
        else w.reject(new HelperError('request failed'));
      });
      child.onExit(() => {
        clearTimeout(timer);
        if (!ready) reject(new HelperError('exited'));
        if (this.child === child) this.child = null;
        for (const [id, w] of this.waiting) {
          this.waiting.delete(id);
          clearTimeout(w.timer);
          w.reject(new HelperError('exited'));
        }
      });
      try {
        child.write(Buffer.from(this.opts.script ?? helperScript, 'utf8').toString('base64'));
      } catch {
        child.kill();
        reject(new HelperError('could not start'));
      }
    });
    this.starting = started.then(
      async (child) => {
        this.starting = null;
        this.failedAt = null;
        if (this.armedWith) {
          // A replacement: the safety net comes back before anything else is asked.
          await this.send(child, 'arm', { ...this.armedWith }, ARM_TIMEOUT_MS);
        }
        return child;
      },
      (err: unknown) => {
        this.starting = null;
        this.failedAt = this.now();
        throw err;
      },
    );
    return this.starting;
  }

  private send(
    child: HelperChild,
    cmd: string,
    args: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        // Stuck: a fresh helper next time. The proxy settings stay as they are meanwhile.
        if (this.child === child) this.child = null;
        child.kill();
        reject(new HelperError('timed out'));
      }, timeoutMs);
      this.waiting.set(id, { resolve, reject, timer });
      try {
        child.write(JSON.stringify({ ...args, id, cmd }));
      } catch {
        this.waiting.delete(id);
        clearTimeout(timer);
        reject(new HelperError('could not send'));
      }
    });
  }

  private scheduleIdle(): void {
    this.clearIdle();
    if (this.closed || this.armedWith) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.armedWith || this.waiting.size > 0) return;
      const child = this.child;
      this.child = null;
      child?.end();
    }, this.idleMs);
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
