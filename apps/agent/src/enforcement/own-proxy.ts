import { z } from 'zod';
import type { SystemProxy } from './system-proxy';

/**
 * own-proxy.json in the agent's data folder: written before the computer's proxy is changed and
 * removed after it was put back. Found at start, it means the agent stopped during a work
 * session without cleaning up (crash, killed, power loss). scripts/win-unblock.ps1 reads it too.
 */
const StateSchema = z.object({
  version: z.literal(1),
  port: z.number().int().min(1024).max(65535),
  backup: z.unknown(),
  setAt: z.string(),
  lastAliveAt: z.string(),
  /** AGENT_CLOSED was already reported for this session (a normal quit). */
  closedReported: z.boolean().default(false),
});
type State = z.infer<typeof StateSchema>;

export interface StateStore {
  load(): unknown;
  save(state: State): void;
  remove(): void;
}

/** lastAliveAt is written this often while the proxy is set (when the agent was last alive). */
export const ALIVE_EVERY_MS = 60_000;

/**
 * The computer's proxy on an own laptop (Phase 10b): pointed at the filter only during a work
 * session and put back otherwise, so the laptop is never left without internet. The previous
 * settings are kept on disk; they are put back only where the settings are still the agent's.
 */
export class OwnProxy {
  private state: State | null = null;
  /** The settings were pointed at the filter in this run (false: a backup is kept but the
   *  change is not known to be in place, e.g. putting them back failed). */
  private appliedNow = false;

  constructor(
    private readonly deps: {
      system: SystemProxy;
      store: StateStore;
      now: () => Date;
      log?: (message: string, meta?: Record<string, unknown>) => void;
    },
  ) {}

  /** The computer's proxy may point at the filter because of this agent: the filter must keep
   *  running (passing everything) until it is put back. */
  get active(): boolean {
    return this.state !== null;
  }

  /** The computer's proxy was pointed at the filter (with its safety nets) in this run. */
  get applied(): boolean {
    return this.state !== null && this.appliedNow;
  }

  /**
   * At app start, before anything else: settings left by an agent that stopped during a session
   * are put back. Returns when it was last alive, to report AGENT_CLOSED (null: nothing found,
   * or already reported).
   */
  async recover(): Promise<Date | null> {
    const raw = this.deps.store.load();
    if (raw === null || raw === undefined || (Array.isArray(raw) && raw.length === 0)) return null;
    const parsed = StateSchema.safeParse(raw);
    // A damaged file: turn the proxy off if it still points at the filter.
    const state: State = parsed.success
      ? parsed.data
      : {
          version: 1,
          port: 28100,
          backup: null,
          setAt: this.deps.now().toISOString(),
          lastAliveAt: this.deps.now().toISOString(),
          closedReported: false,
        };
    try {
      await this.deps.system.restore(state.port, state.backup);
    } catch (err) {
      // Kept for the next try (Stop, End day, or the next start).
      this.state = state;
      this.appliedNow = false;
      this.log('could not put the proxy settings back', err);
      if (!state.closedReported) this.save({ ...state, closedReported: true });
      return state.closedReported ? null : new Date(state.lastAliveAt);
    }
    this.deps.store.remove();
    if (state.closedReported) return null;
    const at = new Date(state.lastAliveAt);
    return Number.isNaN(at.getTime()) ? this.deps.now() : at;
  }

  /** Point the computer at the filter. Rejects when that failed (see SystemProxy.set). */
  async turnOn(port: number): Promise<void> {
    if (this.applied && this.state?.port === port) return;
    // Left over (a failed put-back, another port): put back first, so the backup stays the
    // settings from before the session.
    if (this.state) await this.turnOff();
    const backup = await this.deps.system.backup(port);
    const at = this.deps.now().toISOString();
    // On disk before anything changes: a crash from here on is put right at the next start.
    const saved = this.save({
      version: 1,
      port,
      backup,
      setAt: at,
      lastAliveAt: at,
      closedReported: false,
    });
    if (!saved) {
      this.state = null;
      throw new Error('the proxy backup could not be saved');
    }
    try {
      await this.deps.system.set(port, backup);
      this.appliedNow = true;
    } catch (err) {
      // Nothing (or not everything) was changed: put back what was, then report the failure.
      const state = this.state;
      try {
        if (state) await this.deps.system.restore(port, state.backup);
        this.state = null;
        this.deps.store.remove();
      } catch (restoreErr) {
        this.log('could not put the proxy settings back', restoreErr);
      }
      throw err;
    }
  }

  /** Someone changed the settings during the session: point them at the filter again, keeping
   *  the settings from before the session for later. */
  async reapply(): Promise<void> {
    const state = this.state;
    if (!state) return;
    await this.deps.system.set(state.port, state.backup);
  }

  /** Put the previous settings back (Stop, break, End day, sign-out, quit, mode Off). */
  async turnOff(): Promise<void> {
    const state = this.state;
    if (!state) return;
    await this.deps.system.restore(state.port, state.backup);
    this.state = null;
    this.appliedNow = false;
    this.deps.store.remove();
  }

  /** Browsers use the filter now (null: cannot tell). */
  inUse(): Promise<boolean | null> {
    return this.state ? this.deps.system.inUse(this.state.port) : Promise.resolve(null);
  }

  /** Called every few seconds while applied: once a minute, lastAliveAt is written and the
   *  crash safety net is checked (restarted if it stopped). */
  async alive(): Promise<void> {
    const state = this.state;
    if (!state || !this.appliedNow) return;
    const now = this.deps.now();
    if (now.getTime() - Date.parse(state.lastAliveAt) < ALIVE_EVERY_MS) return;
    this.save({ ...state, lastAliveAt: now.toISOString() });
    try {
      await this.deps.system.keepSafe?.(state.port, state.backup);
    } catch (err) {
      this.log('could not check the safety net', err);
    }
  }

  /** The agent is quitting and already reported AGENT_CLOSED: not again at the next start. */
  markClosedReported(): void {
    if (this.state && !this.state.closedReported) {
      this.save({ ...this.state, closedReported: true });
    }
  }

  private save(state: State): boolean {
    this.state = state;
    try {
      this.deps.store.save(state);
      return true;
    } catch (err) {
      this.log('could not save the proxy backup', err);
      return false;
    }
  }

  private log(message: string, err: unknown): void {
    this.deps.log?.(message, { name: (err as Error | undefined)?.name });
  }
}
