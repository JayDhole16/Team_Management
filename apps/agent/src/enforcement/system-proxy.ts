/**
 * The computer's own proxy settings on an employee's own laptop (Phase 10b), changed by the
 * agent as the signed-in employee (no admin setup). Windows: the per-user WinINET settings
 * through the helper. macOS: networksetup. Tests use the fake.
 */
export interface SystemProxy {
  /**
   * The settings now, to put back later (JSON, kept in own-proxy.json). Null when they already
   * point at the filter (left over from a crash): then "put back" means "turn the proxy off".
   */
  backup(port: number): Promise<unknown>;
  /**
   * Point the computer at 127.0.0.1:port. The crash safety net is set up first with `backup`.
   * Rejects when it cannot be done; `refused` errors mean the OS said no (not an admin, asked
   * for a password) and trying again soon will not help.
   */
  set(port: number, backup: unknown): Promise<void>;
  /** Put `backup` back, only where the settings still point at the filter, and remove the
   *  crash safety net. */
  restore(port: number, backup: unknown): Promise<void>;
  /** Called about once a minute while set: restarts a crash safety net that stopped. */
  keepSafe?(port: number, backup: unknown): Promise<void>;
  /** Browsers use the filter now (null: cannot tell right now). */
  inUse(port: number): Promise<boolean | null>;
}

export class ProxyRefusedError extends Error {
  override readonly name = 'ProxyRefusedError';
}

/** For tests: settings as a plain value; "ours" means pointing at 127.0.0.1:port. */
export interface FakeSystemProxy extends SystemProxy {
  /** What the computer uses now: null = no proxy, a number = 127.0.0.1:that port, or text. */
  current: number | string | null;
  /** The safety net is set up (what it would put back). */
  armed: { backup: unknown } | null;
  calls: string[];
  refuse: boolean;
  fail: boolean;
  /** inUse() cannot tell right now. */
  unknown: boolean;
  /** What a crash of the agent would do now (the helper or watchdog puts the backup back). */
  crash(): void;
}

export function createFakeSystemProxy(current: number | string | null = null): FakeSystemProxy {
  const ours = (port: number) => fake.current === port;
  const put = (backup: unknown) => {
    fake.current = (backup as { current?: number | string | null } | null)?.current ?? null;
  };
  const fake: FakeSystemProxy = {
    current,
    armed: null,
    calls: [],
    refuse: false,
    fail: false,
    unknown: false,
    async backup(port) {
      fake.calls.push('backup');
      if (fake.fail) throw new Error('no answer');
      return ours(port) ? null : { current: fake.current };
    },
    async set(port, backup) {
      fake.calls.push(`set ${port}`);
      if (fake.refuse) throw new ProxyRefusedError('refused');
      if (fake.fail) throw new Error('no answer');
      fake.armed = { backup };
      fake.current = port;
    },
    async restore(port, backup) {
      fake.calls.push('restore');
      if (fake.fail) throw new Error('no answer');
      if (ours(port)) put(backup);
      fake.armed = null;
    },
    async keepSafe() {
      fake.calls.push('keepSafe');
      if (fake.fail) throw new Error('no answer');
    },
    async inUse(port) {
      if (fake.unknown || fake.fail) return null;
      return ours(port);
    },
    crash() {
      if (fake.armed && typeof fake.current === 'number') put(fake.armed.backup);
      fake.armed = null;
    },
  };
  return fake;
}
