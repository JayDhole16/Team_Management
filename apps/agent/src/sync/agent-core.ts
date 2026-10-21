import type { AgentConfig, AgentOs, DayStatus, HeartbeatResult } from '@lk/shared';
import type { OsAdapter } from '../os/types';
import type { AgentViewState, LoginInput } from '../shared/ipc-contract';
import { AgentApiError, type AgentApi } from './api-client';
import { heartbeatState } from './heartbeat-state';
import type { HeartbeatQueue } from './queue';
import type { PrefsStore, TokenStore } from './stores';

export interface DeviceFacts {
  os: AgentOs;
  osVersion: string;
  hostname: string;
  agentVersion: string;
}

/** Repeating timer, injected so tests drive time by hand. Returns a cancel function. */
export interface Scheduler {
  every(ms: number, fn: () => void): () => void;
}

export interface CoreDeps {
  api: AgentApi;
  tokens: TokenStore;
  prefs: PrefsStore;
  queue: HeartbeatQueue;
  os: OsAdapter;
  device: DeviceFacts;
  serverUrl: string;
  now: () => Date;
  scheduler: Scheduler;
  /** Never receives passwords or tokens. */
  log?: (message: string, meta?: Record<string, unknown>) => void;
}

/** Until the first config arrives (the server's HEARTBEAT_INTERVAL_SEC replaces it). */
const DEFAULT_INTERVAL_SEC = 30;
const DEFAULT_IDLE_INTERVAL_MIN = 20;

const OFFLINE_ACTION =
  "Can't reach the server, so this did not work. Try again when you are online.";

/**
 * The agent's brain (ARCHITECTURE section 13), free of Electron so it has unit tests.
 *
 * - First run: consent, then sign-in. Nothing starts by itself: the employee presses Start day
 *   (decided with the user 2026-10-21, replacing "login starts the session").
 * - Later runs and waking from sleep: an open session simply continues; with no open session the
 *   employee is asked "Start your day?" / "Start work?" (2026-10-20), never after End day.
 * - End day stops work and marks today finished; the employee may start again later.
 * - Every `heartbeatIntervalSec` while a session is open: a heartbeat goes into the disk queue,
 *   then the queue is sent oldest first. Offline, it just grows (A-2) and is sent later.
 * - On break: the config is fetched instead, so a Resume on the web shows up here.
 * - The heartbeat reply carries `configRev`; a new value fetches the config (O-7).
 * - A refused token (signed out elsewhere, deactivated, password reset) shows the signed-out
 *   screen.
 *
 * Every action and sync runs one at a time.
 */
export class AgentCore {
  private state: AgentViewState;
  private config: AgentConfig | null = null;
  private readonly listeners = new Set<(state: AgentViewState) => void>();
  private chain: Promise<unknown> = Promise.resolve();
  private cancelTimer: (() => void) | null = null;
  private timerSec = 0;
  private promptIfNoSession = false;
  private suspended = false;

  constructor(private readonly deps: CoreDeps) {
    this.state = {
      screen: 'login',
      agentVersion: deps.device.agentVersion,
      serverUrl: deps.serverUrl,
      connection: 'unknown',
      employeeName: null,
      session: null,
      day: null,
      serverOffsetMs: 0,
      queued: deps.queue.size,
      busy: false,
      message: null,
      startPrompt: false,
    };
  }

  getState(): AgentViewState {
    return this.state;
  }

  onChange(listener: (state: AgentViewState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** At app start (also when the OS opened it at login). */
  start(consentVersion: string): Promise<void> {
    return this.serial(async () => {
      if (this.deps.prefs.get().consentVersion !== consentVersion) {
        this.set({ screen: 'consent' });
        return;
      }
      if (!this.deps.tokens.get()) {
        this.set({ screen: 'login' });
        return;
      }
      this.set({ screen: 'home' });
      this.promptIfNoSession = true;
      await this.sync();
      this.armTimer();
    });
  }

  acceptConsent(version: string): Promise<void> {
    return this.serial(async () => {
      this.deps.prefs.update({ consentVersion: version });
      this.set({ screen: 'login', message: null });
    });
  }

  login(input: LoginInput): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        const { prefs, device } = this.deps;
        const consentVersion = prefs.get().consentVersion;
        if (!consentVersion) {
          this.set({ screen: 'consent' });
          return;
        }
        const res = await this.deps.api.login({
          email: input.email,
          password: input.password,
          consentVersion,
          device: { installId: prefs.get().installId, ...device },
        });
        this.deps.tokens.set(res.deviceToken);
        this.deps.queue.clear();
        this.applyConfig(res.config);
        this.set({ screen: 'home', message: null, startPrompt: false });
        // No work session starts here: the home screen offers Start day.
        this.armTimer();
      }),
    );
  }

  startSession(): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        await this.startAndBeat();
        if (!this.cancelTimer) this.armTimer();
      }),
    );
  }

  stopSession(): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        // Heartbeats from before the break go first, so they land in the right session.
        await this.flush();
        await this.deps.api.stopSession();
        this.set({ session: null, startPrompt: false, message: null, connection: 'online' });
        this.applyConfig(await this.deps.api.config());
      }),
    );
  }

  /** "End day": stops work and marks today finished (the employee may start again later). */
  endDay(): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        await this.flush();
        const day = await this.deps.api.endDay();
        this.promptIfNoSession = false;
        this.set({ session: null, day, startPrompt: false, message: null, connection: 'online' });
      }),
    );
  }

  /** "Not now" on the Start prompt: the employee stays on break. */
  dismissStartPrompt(): Promise<void> {
    return this.serial(async () => this.set({ startPrompt: false }));
  }

  /** "Sign out" in the tray: this computer stops tracking and the work session ends. */
  signOut(): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        try {
          await this.flush();
          await this.deps.api.logout();
        } catch (err) {
          // Offline: sign out here anyway. The server closes the session after 3 minutes
          // without heartbeats; the token stays unused until it expires.
          if (!(err instanceof AgentApiError) || err.kind === 'outdated') throw err;
          this.log('sign-out could not reach the server', { kind: err.kind });
        }
        this.forgetSignIn();
        this.set({ screen: 'login', message: 'You are signed out on this computer.' });
      }),
    );
  }

  /** From the signed-out or update screen back to sign-in. */
  backToLogin(): Promise<void> {
    return this.serial(async () => this.set({ screen: 'login', message: null }));
  }

  /** The computer is going to sleep: no timers while asleep. */
  suspend(): void {
    this.suspended = true;
    this.disarmTimer();
  }

  /** Woke up: sync at once (the session has probably been auto-closed during sleep). */
  resume(): Promise<void> {
    this.suspended = false;
    return this.serial(async () => {
      if (this.state.screen !== 'home') return;
      this.promptIfNoSession = true;
      await this.sync();
      this.armTimer();
    });
  }

  /** One sync now (timer tick). */
  syncNow(): Promise<void> {
    return this.serial(() => this.sync());
  }

  stop(): void {
    this.disarmTimer();
  }

  /** Resolves when every queued action and sync has finished. */
  idle(): Promise<void> {
    return this.serial(async () => undefined);
  }

  // ---------------------------------------------------------------------------------------

  private async sync(): Promise<void> {
    if (this.state.screen !== 'home' || !this.deps.tokens.get()) return;
    try {
      let heard = false;
      if (this.state.session) {
        this.deps.queue.push({ at: this.beatTime().toISOString(), state: this.currentState() });
        this.set({ queued: this.deps.queue.size });
      }
      if (this.deps.queue.size > 0) heard = await this.flush();
      // Also when only the queue was sent (e.g. the first sync after a restart with a queue).
      if (!heard || !this.config) this.applyConfig(await this.deps.api.config());
      this.set({ connection: 'online' });
    } catch (err) {
      this.handleError(err, false);
    }
    if (this.state.screen !== 'home') return;
    if (this.state.session) {
      this.promptIfNoSession = false;
      if (this.state.startPrompt) this.set({ startPrompt: false });
    } else if (this.promptIfNoSession && this.state.connection === 'online') {
      this.promptIfNoSession = false;
      // After End day the agent stays quiet until tomorrow.
      if (this.dayStatus() !== 'ENDED') this.set({ startPrompt: true });
    }
  }

  /** Sends the queue, oldest first. True when the server answered at least once. */
  private async flush(): Promise<boolean> {
    let heard = false;
    while (this.deps.queue.size > 0) {
      const batch = this.deps.queue.peekBatch();
      if (batch.length === 0) break; // everything left was too old
      let result: HeartbeatResult;
      try {
        result = await this.deps.api.heartbeat(batch);
      } catch (err) {
        if (err instanceof AgentApiError && err.kind === 'rejected') {
          // A batch the server will never accept must not block the queue forever.
          this.log('heartbeat batch refused, dropped', { count: batch.length, code: err.code });
          this.deps.queue.removeFirst(batch.length);
          this.set({ queued: this.deps.queue.size });
          continue;
        }
        throw err;
      }
      heard = true;
      const wasWorking = this.state.session !== null;
      this.deps.queue.removeFirst(batch.length);
      this.set({
        queued: this.deps.queue.size,
        session: result.session ? { startedAt: result.session.startedAt } : null,
        connection: 'online',
      });
      // New settings, or the session ended elsewhere (Stop or End day on the web): fetch the
      // config, which also says whether the day was ended.
      const endedElsewhere = wasWorking && !result.session;
      if (!this.config || result.configRev !== this.config.configRev || endedElsewhere) {
        this.applyConfig(await this.deps.api.config());
      }
    }
    return heard;
  }

  private async startAndBeat(): Promise<void> {
    const session = await this.deps.api.startSession();
    const day = this.state.day;
    this.set({
      session: { startedAt: session.startedAt },
      day: { status: 'WORKING', endedAt: null, todaySec: day?.todaySec ?? 0 },
      startPrompt: false,
      message: null,
      connection: 'online',
    });
    this.promptIfNoSession = false;
    // A first heartbeat right away, so the owner never sees "Agent not running" after Start.
    await this.sync();
  }

  private applyConfig(config: AgentConfig): void {
    this.config = config;
    this.set({
      employeeName: config.employee.name,
      session: config.session ? { startedAt: config.session.startedAt } : null,
      day: config.day,
      serverOffsetMs: Date.parse(config.serverTime) - this.deps.now().getTime(),
      connection: 'online',
    });
    if (this.cancelTimer && config.heartbeatIntervalSec !== this.timerSec) this.armTimer();
  }

  /**
   * Heartbeats are stamped with the server's clock (measured at the last config fetch): a laptop
   * clock that is a minute or more off would otherwise make the server drop them.
   */
  private serverNow(): Date {
    return new Date(this.deps.now().getTime() + this.state.serverOffsetMs);
  }

  /**
   * The offset is measured a few ms low (the answer's travel time), so a heartbeat sent right
   * after Start could fall just before the session's start and be ignored: never earlier.
   */
  private beatTime(): Date {
    const at = this.serverNow();
    const startedAt = this.state.session ? Date.parse(this.state.session.startedAt) : NaN;
    return at.getTime() < startedAt ? new Date(startedAt) : at;
  }

  /** Today's state as this agent knows it (an open session always means WORKING). */
  private dayStatus(): DayStatus {
    if (this.state.session) return 'WORKING';
    const status = this.state.day?.status ?? 'NOT_STARTED';
    return status === 'WORKING' ? 'PAUSED' : status;
  }

  private currentState() {
    const { os } = this.deps;
    return heartbeatState({
      idleSec: os.idleSeconds(),
      locked: os.isScreenLocked(),
      idleIntervalMin: this.config?.idleIntervalMin ?? DEFAULT_IDLE_INTERVAL_MIN,
    });
  }

  /** Runs a user action: buttons disabled meanwhile, errors become a plain message. */
  private async busyWhile(action: () => Promise<void>): Promise<void> {
    this.set({ busy: true, message: null });
    try {
      await action();
    } catch (err) {
      this.handleError(err, true);
    } finally {
      this.set({ busy: false });
    }
  }

  private handleError(err: unknown, userAction: boolean): void {
    if (!(err instanceof AgentApiError)) {
      this.log('unexpected error', { name: (err as Error | undefined)?.name });
      if (userAction) this.set({ message: 'Something went wrong. Please try again.' });
      return;
    }
    switch (err.kind) {
      case 'offline':
        this.set({ connection: 'offline', ...(userAction ? { message: OFFLINE_ACTION } : {}) });
        return;
      case 'unauthorized':
        this.forgetSignIn();
        this.set({ screen: 'signed-out', message: null });
        return;
      case 'outdated':
        this.disarmTimer();
        this.set({ screen: 'outdated', message: err.message });
        return;
      case 'rejected':
        if (userAction) this.set({ message: err.message });
        else this.log('request refused', { status: err.status, code: err.code });
        return;
    }
  }

  private forgetSignIn(): void {
    this.disarmTimer();
    this.deps.tokens.clear();
    this.deps.queue.clear();
    this.config = null;
    this.promptIfNoSession = false;
    this.set({ session: null, day: null, employeeName: null, startPrompt: false, queued: 0 });
  }

  private armTimer(): void {
    this.disarmTimer();
    if (this.suspended || this.state.screen !== 'home') return;
    this.timerSec = this.config?.heartbeatIntervalSec ?? DEFAULT_INTERVAL_SEC;
    this.cancelTimer = this.deps.scheduler.every(this.timerSec * 1000, () => {
      void this.syncNow();
    });
  }

  private disarmTimer(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private set(patch: Partial<AgentViewState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }

  private log(message: string, meta?: Record<string, unknown>): void {
    this.deps.log?.(message, meta);
  }
}
