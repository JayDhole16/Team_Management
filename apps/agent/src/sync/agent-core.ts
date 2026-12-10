import {
  AgentFaceTemplateSchema,
  BACKGROUND_CPU_WINDOW_SEC,
  FACE_MODEL_VERSION,
  type AgentConfig,
  type AgentOs,
  type AgentRestrictionPolicy,
  type DayStatus,
  type FaceTemplate,
  type HeartbeatResult,
  type RestrictionReportInput,
  type StopSessionBody,
  type WorkdayState,
  type WorkingOn,
  type WorkSession,
} from '@lk/shared';
import { CpuWindow, hasBackgroundProcess } from '../idle/background';
import { decideIdleCheck } from '../idle/decide';
import { isCheckDue } from '../idle/schedule';
import type { OsAdapter } from '../os/types';
import {
  NOT_RESTRICTED,
  type AgentViewState,
  type CameraCheckResult,
  type LoginInput,
  type RestrictionView,
} from '../shared/ipc-contract';
import { AgentApiError, type AgentApi } from './api-client';
import type { IdleEventQueue } from './event-queue';
import { heartbeatState } from './heartbeat-state';
import type { HeartbeatQueue } from './queue';
import type { PrefsStore, TokenStore } from './stores';
import { pickNewNotices, sameShown, type NoticePopup } from './workday-notices';

export interface DeviceFacts {
  os: AgentOs;
  osVersion: string;
  hostname: string;
  agentVersion: string;
}

/**
 * Opens the camera for a few seconds, looks for the employee and closes it again (the check
 * window in main/camera-check.ts). Frames never leave that window: only the result does.
 */
export interface CameraCheck {
  /**
   * `mayAsk`: the OS may show its camera permission prompt (the first-run camera test only; a
   * scheduled check never waits for a prompt nobody may be there to answer).
   */
  check(looks: number[][] | null, options: { mayAsk: boolean }): Promise<CameraCheckResult>;
}

/** The program list is read at most this often (it runs ps / tasklist). */
const PROCESS_CACHE_MS = 60_000;

/**
 * Restricted mode (enforcement/controller.ts). It runs on its own timers; the core only hands it
 * the server's rules and sends its reports with the other syncs.
 */
export interface RestrictionHook {
  /** A config arrived: the rules for this computer (null: none). */
  applyPolicy(policy: AgentRestrictionPolicy | null): void;
  /** What to report now, or null when nothing changed. */
  pendingReport(): RestrictionReportInput | null;
  /** The server stored it (or refused it for good). */
  reportSent(report: RestrictionReportInput): void;
  /** Sign-out: drops the counts that were not sent (tamper events stay). */
  clearLog(): void;
  /**
   * Signed in with the current consent and a work session is running. Only then is anything
   * restricted or counted: not before Start day, on a break or after End day (2026-12-08).
   */
  setWorking(on: boolean): void;
  view(): RestrictionView;
  onChange(listener: (view: RestrictionView) => void): () => void;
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
  /** Failed idle checks and the employee's answers, kept on disk until sent. */
  events: IdleEventQueue;
  /** The employee's face template (from the server), encrypted by the OS like the token. */
  faceStore: TokenStore;
  camera: CameraCheck;
  os: OsAdapter;
  device: DeviceFacts;
  serverUrl: string;
  now: () => Date;
  scheduler: Scheduler;
  /** Never receives passwords or tokens. */
  log?: (message: string, meta?: Record<string, unknown>) => void;
  /** Restricted mode; left out in tests that are not about it. */
  restriction?: RestrictionHook;
  /**
   * Phase 16: show a working-day notice (break time up, 8 hours done, the owner's answer) in the
   * notice window, with a beep. Plain text. Left out in tests that are not about it.
   */
  notify?: (popup: NoticePopup) => void;
}

/** The face template as kept on this computer, with the server's revision of it. */
type StoredTemplate = FaceTemplate & { templateRev: string | null };

/** The session as the window and tray show it. */
function toViewSession(s: WorkSession): NonNullable<AgentViewState['session']> {
  return { startedAt: s.startedAt, countedFrom: s.countedFrom };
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
  /** Idle checks (PRD A-4): the next one is due one interval after this (ms). */
  private checkAnchor: number | null = null;
  private promptLocalId: string | null = null;
  /** What restricted mode was last told (it starts paused). */
  private restrictionWorking = false;
  private template: StoredTemplate | null = null;
  private readonly cpu = new CpuWindow(BACKGROUND_CPU_WINDOW_SEC);
  private processCache: { at: number; names: string[] } | null = null;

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
      idlePrompt: null,
      checking: false,
      face: 'unknown',
      cameraTest: { status: deps.prefs.get().cameraTestedAt ? 'done' : 'needed' },
      restricted: deps.restriction?.view() ?? NOT_RESTRICTED,
      workType: null,
      workingOn: null,
      workday: null,
    };
    this.template = this.loadTemplate();
    deps.restriction?.onChange((restricted) => this.set({ restricted }));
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
      this.restoreIdlePrompt();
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
        // Restricted mode's status at once (the owner sees a device mismatch right away).
        try {
          await this.flushRestriction();
        } catch (err) {
          this.handleError(err, false);
        }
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

  /**
   * Phase 16: `breakKind` is the break picked (Lunch, Tea, or the extra break the owner
   * approved); none is a plain stop (freelancers, days without break rules). The server refuses a
   * choice that no longer fits; the message says what to do. AWAY (the quit or sign-out
   * question, 2026-12-11): the server picks the break and never refuses it.
   */
  stopSession(
    breakKind?: NonNullable<StopSessionBody['breakKind']>,
    awayReason?: NonNullable<StopSessionBody['awayReason']>,
  ): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        // Pressing Stop answers "Are you there?" too.
        this.answerIdlePrompt();
        // Heartbeats from before the break go first, so they land in the right session.
        await this.flush();
        try {
          await this.deps.api.stopSession(
            breakKind ? { breakKind, ...(awayReason ? { awayReason } : {}) } : undefined,
          );
        } catch (err) {
          // The choices may have changed meanwhile: show the server's current ones.
          if (err instanceof AgentApiError && err.kind === 'rejected') {
            await this.refreshConfigQuietly();
          }
          throw err;
        }
        this.set({
          session: null,
          startPrompt: false,
          message: null,
          connection: 'online',
          workingOn: this.withoutSession(),
        });
        this.applyConfig(await this.deps.api.config());
        await this.flushEventsQuietly();
      }),
    );
  }

  /** Phase 16: breaks are over; ask the owner for an extra break of `minutes`. */
  requestExtraBreak(minutes: number): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        try {
          await this.deps.api.requestExtraBreak(minutes);
        } finally {
          await this.refreshConfigQuietly();
        }
        this.set({
          message: 'Your request was sent to the owner. Keep working until they answer.',
        });
      }),
    );
  }

  /** Phase 16: takes back the open extra-break request (waiting or approved). */
  cancelBreakRequest(): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        const request = this.state.workday?.request;
        if (!request) return;
        try {
          await this.deps.api.cancelBreakRequest(request.id);
        } finally {
          await this.refreshConfigQuietly();
        }
      }),
    );
  }

  /** "End day": stops work and marks today finished (the employee may start again later). */
  endDay(): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        this.answerIdlePrompt();
        await this.flush();
        const day = await this.deps.api.endDay();
        this.promptIfNoSession = false;
        this.set({
          session: null,
          day,
          startPrompt: false,
          message: null,
          connection: 'online',
          workingOn: this.withoutSession(),
        });
        await this.flushEventsQuietly();
      }),
    );
  }

  /**
   * Freelancers (Phase 15): the task their time goes to ("Working on"), or null for none. The
   * server needs an open session; picking a Pending task starts it there.
   */
  setWorkingOn(taskId: string | null): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        this.set({ workingOn: await this.deps.api.setWorkingOn(taskId), connection: 'online' });
      }),
    );
  }

  /** "Not now" on the Start prompt: the employee stays on break. */
  dismissStartPrompt(): Promise<void> {
    return this.serial(async () => this.set({ startPrompt: false }));
  }

  /**
   * "I'm here" on "Are you there?" (PRD A-5): acknowledges the alert and restarts the check
   * clock, so the next check is one full interval later.
   */
  dismissIdlePrompt(): Promise<void> {
    return this.serial(async () => {
      if (!this.state.idlePrompt) return;
      this.answerIdlePrompt();
      try {
        await this.flushEvents();
      } catch (err) {
        this.handleError(err, false);
      }
    });
  }

  /** Development and the e2e test: run a presence check now instead of waiting. */
  runIdleCheckNow(): Promise<void> {
    return this.serial(async () => {
      if (this.state.screen !== 'home' || !this.state.session || this.state.idlePrompt) return;
      await this.runIdleCheck();
    });
  }

  /** First-run camera test: the OS asks for camera permission while the employee is here. */
  runCameraTest(): Promise<void> {
    return this.serial(async () => {
      if (this.state.screen !== 'home' || this.state.checking) return;
      this.set({ cameraTest: { status: 'running' }, checking: true });
      let result: CameraCheckResult;
      try {
        result = await this.deps.camera.check(this.looks(), { mayAsk: true });
      } catch {
        result = { cameraAvailable: false, facePresent: false, score: null };
      }
      this.set({ checking: false });
      if (!result.cameraAvailable) {
        this.set({ cameraTest: { status: 'unavailable' } });
        return;
      }
      this.deps.prefs.update({ cameraTestedAt: this.deps.now().toISOString() });
      if (!result.facePresent) {
        this.set({ cameraTest: { status: 'no_face' } });
        return;
      }
      const threshold = this.config?.face.matchThreshold;
      const looks = this.looks();
      const recognised =
        result.score === null || threshold === undefined || !looks
          ? null
          : result.score <= threshold;
      this.set({ cameraTest: { status: 'ok', recognised } });
    });
  }

  /** "Sign out" in the tray: this computer stops tracking and the work session ends. */
  signOut(): Promise<void> {
    return this.serial(() =>
      this.busyWhile(async () => {
        try {
          await this.flush();
          await this.flushRestriction();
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
    // CPU time across a sleep says nothing about background work.
    this.cpu.clear();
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

  /**
   * The agent is quitting: restricted mode's report (e.g. AGENT_CLOSED on an own laptop) goes
   * now, waiting at most `timeoutMs`. Not queued behind other work; never throws. What does
   * not get through stays in the outbox for the next start.
   */
  async sendRestrictionReportNow(timeoutMs: number): Promise<void> {
    if (!this.deps.restriction || !this.deps.tokens.get()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = this.flushRestriction().catch((err: unknown) => {
      this.log('restriction report on quit failed', { name: (err as Error | undefined)?.name });
    });
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    await Promise.race([send, limit]);
    clearTimeout(timer);
  }

  /** Resolves when every queued action and sync has finished. */
  idle(): Promise<void> {
    return this.serial(async () => undefined);
  }

  // ---------------------------------------------------------------------------------------

  private async sync(): Promise<void> {
    if (this.state.screen !== 'home' || !this.deps.tokens.get()) return;
    this.sampleCpu();
    try {
      let heard = false;
      if (this.state.session) {
        const state = await this.currentState();
        this.deps.queue.push({ at: this.beatTime().toISOString(), state });
        this.set({ queued: this.deps.queue.size });
      }
      if (this.deps.queue.size > 0) heard = await this.flush();
      // Also when only the queue was sent (e.g. the first sync after a restart with a queue).
      if (!heard || !this.config) this.applyConfig(await this.deps.api.config());
      await this.flushEvents();
      await this.flushRestriction();
      await this.refreshTemplate();
      await this.refreshWorkingOn();
      this.set({ connection: 'online' });
    } catch (err) {
      this.handleError(err, false);
    }
    if (this.state.screen !== 'home') return;
    this.trackCheckClock();
    if (this.checkDue()) await this.runIdleCheck();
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
        session: result.session ? toViewSession(result.session) : null,
        connection: 'online',
      });
      // Phase 16: the break picker and notices ride on every heartbeat answer.
      this.takeWorkday(result.workday);
      // New settings, or the session ended elsewhere (Stop or End day on the web): fetch the
      // config, which also says whether the day was ended.
      const endedElsewhere = wasWorking && !result.session;
      if (!this.config || result.configRev !== this.config.configRev || endedElsewhere) {
        this.applyConfig(await this.deps.api.config());
      }
    }
    return heard;
  }

  /** After a user action: a failure only means the events go with the next sync. */
  private async flushEventsQuietly(): Promise<void> {
    try {
      await this.flushEvents();
    } catch (err) {
      this.handleError(err, false);
    }
  }

  /** Idle events and answers, oldest first. Stops (throws) when offline; kept for later. */
  private async flushEvents(): Promise<void> {
    for (let work = this.deps.events.next(); work; work = this.deps.events.next()) {
      try {
        if (work.kind === 'send') {
          const res = await this.deps.api.idleEvent(work.body);
          const withAck = work.body.employeeAckAt !== undefined;
          this.deps.events.sent(work.item.localId, res.alertId, withAck);
        } else {
          await this.deps.api.ackIdleEvent(work.alertId, work.at);
          this.deps.events.acked(work.item.localId);
        }
      } catch (err) {
        if (err instanceof AgentApiError && err.kind === 'rejected') {
          this.log('idle event refused, dropped', { code: err.code });
          this.deps.events.drop(work.item.localId);
          continue;
        }
        throw err;
      }
    }
  }

  /**
   * Restricted mode's status, tamper events and blocked attempts. Offline: kept on disk for the
   * next sync. A report the server refuses for good is dropped rather than retried forever.
   */
  private async flushRestriction(): Promise<void> {
    const hook = this.deps.restriction;
    const report = hook?.pendingReport();
    if (!hook || !report) return;
    try {
      await this.deps.api.restrictionReport(report);
      hook.reportSent(report);
    } catch (err) {
      if (!(err instanceof AgentApiError)) throw err;
      if (err.kind === 'rejected') {
        this.log('restriction report refused, dropped', { code: err.code });
        hook.reportSent(report);
        return;
      }
      if (err.kind === 'offline') return;
      throw err;
    }
  }

  // --- Idle checks (PRD A-4, A-5; ARCHITECTURE section 5) ---------------------------------

  /**
   * The check clock starts when work starts and stops on a break or End day. The last check time
   * is kept on disk, so restarting the agent does not push the next check further away.
   */
  private trackCheckClock(): void {
    const session = this.state.session;
    if (!session) {
      this.checkAnchor = null;
      return;
    }
    if (this.checkAnchor !== null) return;
    const sessionStart = Date.parse(session.startedAt) - this.state.serverOffsetMs;
    const lastCheck = Date.parse(this.deps.prefs.get().lastIdleCheckAt ?? '');
    const now = this.deps.now().getTime();
    const anchor = Number.isNaN(lastCheck) ? sessionStart : Math.max(lastCheck, sessionStart);
    this.checkAnchor = Number.isNaN(anchor) ? now : Math.min(anchor, now);
  }

  /** A check ran (or "Are you there?" was answered): the next one is one interval later. */
  private restartCheckClock(): void {
    const now = this.deps.now();
    this.checkAnchor = now.getTime();
    this.deps.prefs.update({ lastIdleCheckAt: now.toISOString() });
  }

  /** Closes "Are you there?" and queues the answer (sent at the next flush). */
  private answerIdlePrompt(): void {
    if (!this.state.idlePrompt) return;
    if (this.promptLocalId) {
      this.deps.events.ack(this.promptLocalId, this.serverNow().toISOString());
    }
    this.promptLocalId = null;
    this.restartCheckClock();
    this.set({ idlePrompt: null });
  }

  /** After a restart: a failed check that was never answered opens "Are you there?" again. */
  private restoreIdlePrompt(): void {
    const open = this.deps.events.unanswered();
    if (!open) return;
    this.promptLocalId = open.localId;
    this.set({
      idlePrompt: { reason: open.reason, screenLocked: open.screenLocked === true, at: open.at },
    });
  }

  private checkDue(): boolean {
    return isCheckDue({
      working: this.state.session !== null && this.state.screen === 'home',
      promptOpen: this.state.idlePrompt !== null,
      checking: this.state.checking,
      anchorMs: this.checkAnchor,
      intervalMin: this.idleIntervalMin(),
      nowMs: this.deps.now().getTime(),
    });
  }

  /** One check: activity, then (unless the screen is locked) the camera. */
  private async runIdleCheck(): Promise<void> {
    const { os } = this.deps;
    const config = this.config;
    if (!config) return;
    this.restartCheckClock();
    const inputIdleSeconds = os.idleSeconds();
    const screenLocked = os.isScreenLocked();
    const windowSeconds = config.idleIntervalMin * 60;
    const backgroundWorkDetected =
      inputIdleSeconds < windowSeconds ? false : await this.backgroundWork();
    const looks = this.looks();

    let camera: CameraCheckResult = { cameraAvailable: true, facePresent: true, score: null };
    if (!screenLocked) {
      this.set({ checking: true });
      try {
        camera = await this.deps.camera.check(looks, { mayAsk: false });
      } catch {
        camera = { cameraAvailable: false, facePresent: false, score: null };
      } finally {
        this.set({ checking: false });
      }
    }
    // Work stopped while the camera was on: nothing to report.
    if (!this.state.session || this.state.screen !== 'home') return;

    const decision = decideIdleCheck({
      inputIdleSeconds,
      windowSeconds,
      backgroundWorkDetected,
      screenLocked,
      cameraAvailable: camera.cameraAvailable,
      facePresent: camera.facePresent,
      faceMatchScore: looks ? camera.score : null,
      threshold: config.face.matchThreshold,
    });
    this.log('idle check', {
      ok: decision.ok,
      reason: decision.ok ? null : decision.reason,
      score: camera.score === null ? null : Math.round(camera.score * 1000) / 1000,
    });
    if (decision.ok) return;

    const at = this.serverNow().toISOString();
    this.promptLocalId = this.deps.events.add({
      at,
      reason: decision.reason,
      ...(camera.score !== null && camera.facePresent ? { score: camera.score } : {}),
      ...(decision.screenLocked ? { screenLocked: true as const } : {}),
    });
    this.set({
      idlePrompt: { reason: decision.reason, screenLocked: decision.screenLocked === true, at },
    });
    void os.beep();
    // The heartbeats from now on say AWAY until the employee answers.
    try {
      await this.flushEvents();
    } catch (err) {
      this.handleError(err, false);
    }
  }

  /** Renders or exports (PRD Q7): a busy CPU for 2 minutes, or a render program running. */
  private async backgroundWork(): Promise<boolean> {
    const settings = this.config?.backgroundWork;
    if (!settings) return false;
    const cpu = this.cpu.averageBusyPercent();
    if (cpu !== null && cpu >= settings.cpuPercent) return true;
    try {
      const now = this.deps.now().getTime();
      if (!this.processCache || now - this.processCache.at >= PROCESS_CACHE_MS) {
        this.processCache = { at: now, names: await this.deps.os.processNames() };
      }
      return hasBackgroundProcess(this.processCache.names, settings.processNames);
    } catch {
      return false;
    }
  }

  private sampleCpu(): void {
    try {
      this.cpu.add(this.deps.now(), this.deps.os.cpuTimes());
    } catch {
      // Not available: background work then depends on the program list only.
    }
  }

  private idleIntervalMin(): number {
    return this.config?.idleIntervalMin ?? DEFAULT_IDLE_INTERVAL_MIN;
  }

  /** The enrolled looks, when they come from the face model THIS agent uses. */
  private looks(): number[][] | null {
    const t = this.template;
    if (!t || !this.config?.face.enrolled || t.modelVersion !== FACE_MODEL_VERSION) return null;
    return t.descriptors;
  }

  /**
   * Downloads the template when the server has a new one (registration or re-scan). A failure
   * here is logged and retried at the next sync; it never marks the agent offline.
   */
  private async refreshTemplate(): Promise<void> {
    const face = this.config?.face;
    if (!face) return;
    try {
      if (!face.enrolled) {
        if (this.template) this.saveTemplate(null);
      } else if (this.template?.templateRev !== face.templateRev) {
        const fetched = await this.deps.api.faceTemplate();
        this.saveTemplate(fetched ? { ...fetched, templateRev: face.templateRev } : null);
      }
    } catch (err) {
      this.log('face template not downloaded', {
        kind: err instanceof AgentApiError ? err.kind : 'error',
      });
    }
    const status = this.looks()
      ? 'enrolled'
      : face.needsRescan || (face.enrolled && face.modelVersion !== FACE_MODEL_VERSION)
        ? 'needs_rescan'
        : face.enrolled
          ? 'unknown'
          : 'not_enrolled';
    this.set({ face: status });
  }

  private loadTemplate(): StoredTemplate | null {
    const raw = this.deps.faceStore.get();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { templateRev?: unknown; template?: unknown };
      const template = AgentFaceTemplateSchema.parse(parsed.template);
      if (!template) return null;
      return {
        ...template,
        templateRev: typeof parsed.templateRev === 'string' ? parsed.templateRev : null,
      };
    } catch {
      this.deps.faceStore.clear();
      return null;
    }
  }

  private saveTemplate(next: StoredTemplate | null): void {
    this.template = next;
    if (!next) {
      this.deps.faceStore.clear();
      return;
    }
    const { templateRev, ...template } = next;
    this.deps.faceStore.set(JSON.stringify({ templateRev, template }));
  }

  /**
   * Freelancers: fetched with each sync while a session is open (the server ends the pick at a
   * break, End day, Complete or Blocked). Nothing for anyone else.
   */
  private async refreshWorkingOn(): Promise<void> {
    if (this.config?.workType !== 'FREELANCER') {
      if (this.state.workingOn) this.set({ workingOn: null });
      return;
    }
    if (!this.state.session) {
      this.set({ workingOn: this.withoutSession() });
      return;
    }
    this.set({ workingOn: await this.deps.api.getWorkingOn() });
  }

  /** A break or End day ends the pick (the server does the same); null for non-freelancers. */
  private withoutSession(): WorkingOn | null {
    if (this.config?.workType !== 'FREELANCER') return null;
    return { current: null, sessionOpen: false, choices: this.state.workingOn?.choices ?? [] };
  }

  private async startAndBeat(): Promise<void> {
    const session = await this.deps.api.startSession();
    // A new session: the check clock starts again from it.
    this.checkAnchor = null;
    const day = this.state.day;
    this.set({
      session: toViewSession(session),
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
    // Kept by the controller across restarts and sign-outs: only a newer config replaces it.
    this.deps.restriction?.applyPolicy(config.restriction);
    this.set({
      employeeName: config.employee.name,
      workType: config.workType,
      session: config.session ? toViewSession(config.session) : null,
      day: config.day,
      serverOffsetMs: Date.parse(config.serverTime) - this.deps.now().getTime(),
      connection: 'online',
    });
    this.takeWorkday(config.workday);
    if (this.cancelTimer && config.heartbeatIntervalSec !== this.timerSec) this.armTimer();
  }

  /** Phase 16: the day from the server; pops up each notice not shown yet (once). */
  private takeWorkday(workday: WorkdayState | null): void {
    this.set({ workday });
    if (!workday) return;
    const before = this.deps.prefs.get().shownNotices;
    const { popups, shown } = pickNewNotices(workday, before);
    if (!sameShown(before, shown)) this.deps.prefs.update({ shownNotices: shown });
    for (const popup of popups) this.deps.notify?.(popup);
  }

  /** After an action the server refused or changed: fetch the day again; offline is fine. */
  private async refreshConfigQuietly(): Promise<void> {
    try {
      this.applyConfig(await this.deps.api.config());
    } catch (err) {
      this.handleError(err, false);
    }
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

  private async currentState() {
    const { os } = this.deps;
    const idleSec = os.idleSeconds();
    const idleIntervalMin = this.idleIntervalMin();
    // The program list is only needed when there was no input for the whole interval.
    const background = idleSec >= idleIntervalMin * 60 ? await this.backgroundWork() : false;
    return heartbeatState({
      idleSec,
      locked: os.isScreenLocked(),
      idleIntervalMin,
      background,
      awaitingAnswer: this.state.idlePrompt !== null,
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
    this.deps.events.clear();
    this.deps.restriction?.clearLog();
    this.saveTemplate(null);
    this.config = null;
    this.promptIfNoSession = false;
    this.checkAnchor = null;
    this.promptLocalId = null;
    this.set({
      session: null,
      day: null,
      employeeName: null,
      startPrompt: false,
      queued: 0,
      idlePrompt: null,
      face: 'unknown',
      workType: null,
      workingOn: null,
      workday: null,
    });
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
    this.tellRestrictionWorking();
    for (const listener of this.listeners) listener(this.state);
  }

  /** Every change of screen or session passes through set(): restricted mode follows it. */
  private tellRestrictionWorking(): void {
    const working = this.state.screen === 'home' && this.state.session !== null;
    if (working === this.restrictionWorking) return;
    this.restrictionWorking = working;
    this.deps.restriction?.setWorking(working);
  }

  private log(message: string, meta?: Record<string, unknown>): void {
    this.deps.log?.(message, meta);
  }
}
