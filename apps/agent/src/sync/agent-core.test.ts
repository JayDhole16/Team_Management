import {
  CONSENT_VERSION,
  FACE_DESCRIPTOR_LENGTH,
  FACE_MODEL_VERSION,
  type AgentConfig,
  type AgentLoginBody,
  type AgentRestrictionPolicy,
  type DayInfo,
  type FaceTemplate,
  type Heartbeat,
  type IdleEventBody,
  type RestrictionReportInput,
  type StopSessionBody,
  type WorkdayState,
  type WorkingOn,
  type WorkSession,
  type WorkType,
} from '@lk/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeOs, type FakeOs } from '../os/adapters';
import type { CameraCheckResult, RestrictionView } from '../shared/ipc-contract';
import { AgentCore, type CameraCheck, type RestrictionHook, type Scheduler } from './agent-core';
import { AgentApiError, type AgentApi } from './api-client';
import { IdleEventQueue, type QueuedIdleEvent } from './event-queue';
import { HeartbeatQueue, memoryQueueStore } from './queue';
import { memoryPrefsStore, memoryTokenStore, type TokenStore } from './stores';
import type { NoticePopup } from './workday-notices';

const CONSENT = CONSENT_VERSION;
const T0 = Date.parse('2026-10-20T04:00:00.000Z');

/** A tiny stand-in for the server: one employee, one device, sessions and heartbeats. */
class FakeServer implements AgentApi {
  online = true;
  tokenValid = true;
  outdated = false;
  session: WorkSession | null = null;
  idleIntervalMin = 20;
  configRev = 'rev-1';
  received: Heartbeat[] = [];
  calls: string[] = [];
  logins: AgentLoginBody[] = [];
  /** Answers one batch with 400 (a batch the server will never accept). */
  rejectNextBatch = false;
  /** How far the server clock is ahead when it starts a session (normally like serverTime). */
  startOffsetMs = 0;
  /** Worked today / pressed End day (the server's day state, simplified). */
  worked = false;
  ended = false;
  /** Face settings and template (off by default, so the Phase 8 tests see no extra calls). */
  face = {
    enrolled: false,
    needsRescan: false,
    modelVersion: FACE_MODEL_VERSION,
    matchThreshold: 0.75,
    templateRev: null as string | null,
  };
  template: FaceTemplate | null = null;
  /** The template download answers with a server error. */
  templateBroken = false;
  idleEvents: IdleEventBody[] = [];
  acks: { alertId: string; at: string }[] = [];
  /** Restricted mode rules in the config, and the reports received. */
  restriction: AgentRestrictionPolicy | null = null;
  reports: RestrictionReportInput[] = [];
  rejectReports = false;
  /** Phase 15: the work type, and a freelancer's tasks and "Working on" pick. */
  workType: WorkType = 'OFFICE';
  tasks = [
    { id: '44444444-4444-4444-8444-444444444444', title: 'Logo', status: 'PENDING' as const },
    {
      id: '55555555-5555-4555-8555-555555555555',
      title: 'Landing page',
      status: 'IN_PROGRESS' as const,
    },
  ];
  pickedTaskId: string | null = null;
  /** Phase 16: the day's break state sent in the config and heartbeat answers. */
  workday: WorkdayState | null = null;
  stopBodies: (StopSessionBody | undefined)[] = [];
  breakRequests: number[] = [];
  cancelled: string[] = [];
  /** The next stop is refused (e.g. the choice no longer fits). */
  refuseNextStop: string | null = null;

  day(): DayInfo {
    const status = this.session
      ? 'WORKING'
      : this.ended
        ? 'ENDED'
        : this.worked
          ? 'PAUSED'
          : 'NOT_STARTED';
    return { status, endedAt: this.ended ? this.clock().toISOString() : null, todaySec: 3600 };
  }

  constructor(private readonly clock: () => Date) {}

  private gate(name: string, auth = true) {
    this.calls.push(name);
    if (!this.online) throw new AgentApiError('offline', 'offline');
    if (this.outdated) throw new AgentApiError('outdated', 'Install version 9.9.9', 426);
    if (auth && !this.tokenValid) throw new AgentApiError('unauthorized', 'Please log in.', 401);
  }

  private snapshot(): AgentConfig {
    return {
      employee: { id: '11111111-1111-4111-8111-111111111111', name: 'Rahul Sharma' },
      deviceId: '22222222-2222-4222-8222-222222222222',
      deviceMode: 'PERSONAL',
      workType: this.workType,
      restriction: this.restriction,
      idleIntervalMin: this.idleIntervalMin,
      heartbeatIntervalSec: 30,
      minAgentVersion: '0.0.0',
      face: { ...this.face },
      backgroundWork: { cpuPercent: 40, processNames: ['ffmpeg', 'aerender'] },
      configRev: this.configRev,
      session: this.session,
      day: this.day(),
      workday: this.workday,
      // The server clock is 5 s ahead of the laptop.
      serverTime: new Date(this.clock().getTime() + 5000).toISOString(),
    };
  }

  async login(body: AgentLoginBody) {
    this.gate('login', false);
    if (body.password !== 'right') {
      throw new AgentApiError('rejected', 'Email or password is incorrect.', 401);
    }
    this.logins.push(body);
    this.tokenValid = true;
    return { deviceToken: 'lkd_test', config: this.snapshot() };
  }
  async config() {
    this.gate('config');
    return this.snapshot();
  }
  async heartbeat(beats: Heartbeat[]) {
    this.gate('heartbeat');
    if (this.rejectNextBatch) {
      this.rejectNextBatch = false;
      throw new AgentApiError('rejected', 'bad batch', 400, 'VALIDATION_ERROR');
    }
    this.received.push(...beats);
    // Like the server: the agent's first heartbeat starts the counting (from the start here).
    if (this.session && beats.length > 0 && !this.session.countedFrom) {
      this.session = { ...this.session, countedFrom: this.session.startedAt };
    }
    return {
      accepted: this.session ? beats.length : 0,
      ignored: this.session ? 0 : beats.length,
      session: this.session,
      configRev: this.configRev,
      workday: this.workday,
    };
  }
  /** The next start fails as if the Wi-Fi dropped for a moment. */
  failNextStart = false;

  async startSession() {
    this.gate('start');
    if (this.failNextStart) {
      this.failNextStart = false;
      throw new AgentApiError('offline', 'offline');
    }
    this.worked = true;
    this.ended = false;
    this.session ??= {
      id: '33333333-3333-4333-8333-333333333333',
      startedAt: new Date(this.clock().getTime() + this.startOffsetMs).toISOString(),
      endedAt: null,
      endReason: null,
      lastHeartbeatAt: null,
      countedFrom: null,
    };
    return this.session;
  }
  async stopSession(body?: StopSessionBody) {
    this.gate('stop');
    if (this.refuseNextStop) {
      const message = this.refuseNextStop;
      this.refuseNextStop = null;
      throw new AgentApiError('rejected', message, 409, 'BREAK_NEEDS_APPROVAL');
    }
    this.stopBodies.push(body);
    const s = this.session;
    this.session = null;
    this.pickedTaskId = null;
    return s;
  }
  async requestExtraBreak(minutes: number) {
    this.gate('requestExtraBreak');
    this.breakRequests.push(minutes);
    const request = {
      id: '66666666-6666-4666-8666-666666666666',
      minutes,
      status: 'PENDING' as const,
      requestedAt: this.clock().toISOString(),
      decidedAt: null,
    };
    if (this.workday) this.workday = { ...this.workday, request };
    return request;
  }
  async cancelBreakRequest(id: string) {
    this.gate('cancelBreakRequest');
    this.cancelled.push(id);
    const request = this.workday?.request;
    if (!request) throw new AgentApiError('rejected', 'closed', 409);
    if (this.workday) this.workday = { ...this.workday, request: null };
    return { ...request, status: 'CANCELLED' as const };
  }
  async endDay() {
    this.gate('endDay');
    if (!this.session && !this.worked) {
      throw new AgentApiError('rejected', 'You have not started work today.', 409);
    }
    this.session = null;
    this.ended = true;
    this.pickedTaskId = null;
    return this.day();
  }
  async logout() {
    this.gate('logout');
    this.tokenValid = false;
    this.session = null;
  }
  async faceTemplate() {
    this.gate('faceTemplate');
    if (this.templateBroken) throw new AgentApiError('rejected', 'broken', 400);
    return this.template;
  }
  async idleEvent(body: IdleEventBody) {
    this.gate('idleEvent');
    this.idleEvents.push(body);
    return { accepted: true, alertId: `alert-${this.idleEvents.length}`, notified: true };
  }
  async ackIdleEvent(alertId: string, at: string) {
    this.gate('ack');
    this.acks.push({ alertId, at });
  }
  async restrictionReport(body: RestrictionReportInput) {
    this.gate('restrictionReport');
    if (this.rejectReports) throw new AgentApiError('rejected', 'bad report', 400, 'BAD');
    this.reports.push(body);
    return { accepted: true };
  }
  private workingOnNow(): WorkingOn {
    const picked = this.tasks.find((t) => t.id === this.pickedTaskId);
    return {
      current: picked
        ? {
            taskId: picked.id,
            title: picked.title,
            since: this.clock().toISOString(),
            trackedMs: 0,
          }
        : null,
      sessionOpen: this.session !== null,
      choices: this.tasks.map((t) => ({ ...t, projectTitle: null })),
    };
  }
  async getWorkingOn() {
    this.gate('getWorkingOn');
    if (this.workType !== 'FREELANCER') throw new AgentApiError('rejected', 'no', 403);
    return this.workingOnNow();
  }
  async setWorkingOn(taskId: string | null) {
    this.gate('setWorkingOn');
    if (!this.session) throw new AgentApiError('rejected', 'Start your day first.', 409);
    this.pickedTaskId = taskId;
    return this.workingOnNow();
  }
}

/** Restricted mode as the core sees it (the controller has its own tests). */
class FakeRestriction implements RestrictionHook {
  policies: (AgentRestrictionPolicy | null)[] = [];
  pending: RestrictionReportInput | null = null;
  sent: RestrictionReportInput[] = [];
  cleared = 0;
  /** Every value the core sent, in order. */
  working: boolean[] = [];
  current: RestrictionView = { state: 'NOT_APPLICABLE', filterOn: false, scope: null };
  private listeners = new Set<(v: RestrictionView) => void>();
  applyPolicy(policy: AgentRestrictionPolicy | null) {
    this.policies.push(policy);
  }
  pendingReport() {
    return this.pending;
  }
  reportSent(report: RestrictionReportInput) {
    this.sent.push(report);
    if (this.pending === report) this.pending = null;
  }
  clearLog() {
    this.cleared += 1;
    this.pending = null;
  }
  setWorking(on: boolean) {
    this.working.push(on);
  }
  view() {
    return this.current;
  }
  onChange(listener: (v: RestrictionView) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  change(view: RestrictionView) {
    this.current = view;
    for (const l of this.listeners) l(view);
  }
}

const REPORT: RestrictionReportInput = {
  status: {
    platform: 'macos',
    companySetup: true,
    userListed: true,
    dryRun: false,
    state: 'ENFORCING',
    proxyOk: true,
  },
  tamper: [],
  attempts: [],
};

/** The camera check window, scripted by the test. */
class FakeCamera implements CameraCheck {
  result: CameraCheckResult = { cameraAvailable: true, facePresent: true, score: 0.3 };
  calls: (number[][] | null)[] = [];
  mayAsk: boolean[] = [];
  async check(looks: number[][] | null, options: { mayAsk: boolean }) {
    this.calls.push(looks);
    this.mayAsk.push(options.mayAsk);
    return this.result;
  }
}

const look = Array.from({ length: FACE_DESCRIPTOR_LENGTH }, (_, i) => Math.sin(i));

/** Timers driven by the test: `fire()` runs every armed timer once. */
class FakeScheduler implements Scheduler {
  timers = new Map<number, { ms: number; fn: () => void }>();
  private next = 1;
  every(ms: number, fn: () => void) {
    const id = this.next++;
    this.timers.set(id, { ms, fn });
    return () => this.timers.delete(id);
  }
  get armed() {
    return [...this.timers.values()].map((t) => t.ms);
  }
  fire() {
    for (const t of [...this.timers.values()]) t.fn();
  }
}

describe('AgentCore', () => {
  let nowMs: number;
  let server: FakeServer;
  let scheduler: FakeScheduler;
  let os: FakeOs;
  let tokens: TokenStore;
  let queueStore: ReturnType<typeof memoryQueueStore>;
  let queue: HeartbeatQueue;
  let prefs: ReturnType<typeof memoryPrefsStore>;
  let camera: FakeCamera;
  let events: IdleEventQueue;
  let savedEvents: readonly QueuedIdleEvent[];
  let faceStore: TokenStore;

  const now = () => new Date(nowMs);
  const advance = (sec: number) => {
    nowMs += sec * 1000;
  };

  let popups: NoticePopup[];

  function makeCore(restriction?: RestrictionHook) {
    return new AgentCore({
      ...(restriction ? { restriction } : {}),
      notify: (popup) => popups.push(popup),
      api: server,
      tokens,
      prefs,
      queue,
      events,
      faceStore,
      camera,
      os,
      device: { os: 'windows', osVersion: '10.0', hostname: 'PC-1', agentVersion: '0.8.0' },
      serverUrl: 'http://localhost:4000',
      now,
      scheduler,
    });
  }

  /** Sign in, then Start day (signing in alone starts nothing). */
  async function signIn(core: AgentCore) {
    await core.login({ email: 'rahul@example.com', password: 'right' });
    await core.startSession();
  }

  /** One timer tick, then let the queued work finish. */
  async function tick(core: AgentCore, sec = 30) {
    advance(sec);
    scheduler.fire();
    await core.idle();
  }

  beforeEach(() => {
    nowMs = T0;
    server = new FakeServer(now);
    scheduler = new FakeScheduler();
    os = createFakeOs();
    tokens = memoryTokenStore();
    queueStore = memoryQueueStore();
    queue = new HeartbeatQueue(queueStore, now);
    prefs = memoryPrefsStore();
    camera = new FakeCamera();
    savedEvents = [];
    events = new IdleEventQueue({ load: () => [], save: (items) => (savedEvents = items) }, now);
    faceStore = memoryTokenStore();
    popups = [];
  });

  it('first run: consent, then sign-in (nothing starts), then Start day and a heartbeat', async () => {
    const core = makeCore();
    await core.start(CONSENT);
    expect(core.getState().screen).toBe('consent');

    await core.acceptConsent(CONSENT);
    expect(core.getState().screen).toBe('login');

    await core.login({ email: 'rahul@example.com', password: 'right' });
    expect(core.getState()).toMatchObject({
      session: null,
      day: { status: 'NOT_STARTED' },
      startPrompt: false,
    });
    expect(server.calls).not.toContain('start');
    expect(server.received).toHaveLength(0);

    await core.startSession(); // Start day
    const state = core.getState();
    expect(state).toMatchObject({
      screen: 'home',
      employeeName: 'Rahul Sharma',
      connection: 'online',
      session: { startedAt: new Date(T0).toISOString() },
      day: { status: 'WORKING' },
      startPrompt: false,
      busy: false,
      message: null,
      serverOffsetMs: 5000,
    });
    expect(tokens.get()).toBe('lkd_test');
    expect(server.logins[0]).toMatchObject({
      consentVersion: CONSENT,
      device: { installId: prefs.get().installId, os: 'windows', agentVersion: '0.8.0' },
    });
    // A first heartbeat right away, so the owner never sees "Agent not running".
    expect(server.received).toHaveLength(1);
    expect(scheduler.armed).toEqual([30_000]);
  });

  it('a wrong password shows the server message and stores nothing', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await core.login({ email: 'rahul@example.com', password: 'wrong' });
    expect(core.getState()).toMatchObject({
      screen: 'login',
      message: 'Email or password is incorrect.',
      busy: false,
    });
    expect(tokens.get()).toBeNull();
  });

  it('a new consent version asks again', async () => {
    prefs.update({ consentVersion: '2026-01-v1' });
    tokens.set('lkd_saved');
    const core = makeCore();
    await core.start(CONSENT);
    expect(core.getState().screen).toBe('consent');
  });

  it('every tick sends one heartbeat with the activity state', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await tick(core);
    os.idleSec = 20 * 60; // no input for the whole idle interval
    await tick(core);
    os.idleSec = 0;
    os.locked = true;
    await tick(core);
    expect(server.received.map((b) => b.state)).toEqual(['ACTIVE', 'ACTIVE', 'IDLE', 'IDLE']);
    expect(queue.size).toBe(0);
  });

  it('offline: heartbeats wait on disk and are sent in order, exactly once, when back', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    server.online = false;
    for (let i = 0; i < 4; i++) await tick(core); // 2 minutes without the server
    expect(core.getState()).toMatchObject({ connection: 'offline', queued: 4 });
    expect(queueStore.saved).toHaveLength(4);
    expect(core.getState().session).not.toBeNull();

    server.online = true;
    await tick(core);
    expect(core.getState()).toMatchObject({ connection: 'online', queued: 0 });
    const times = server.received.map((b) => Date.parse(b.at));
    expect(times).toHaveLength(6); // the first beat + 4 queued + this one
    expect(new Set(times).size).toBe(6);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(queueStore.saved).toEqual([]);
  });

  it('a queued batch the server refuses is dropped instead of blocking the queue', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    server.rejectNextBatch = true;
    await tick(core);
    expect(queue.size).toBe(0);
    await tick(core);
    expect(server.received).toHaveLength(2);
  });

  it('Start and Stop need the connection and say so', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    server.online = false;
    await core.stopSession();
    expect(core.getState().message).toMatch(/Can't reach the server/);
    expect(core.getState().session).not.toBeNull();
    server.online = true;
    await core.stopSession();
    expect(core.getState()).toMatchObject({ session: null, message: null });
  });

  it('on break: no heartbeats, and a Resume on the web shows up at the next tick', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await core.stopSession();
    const before = server.received.length;
    await tick(core);
    expect(server.received).toHaveLength(before);
    expect(server.calls.at(-1)).toBe('config');

    await server.startSession(); // the employee pressed Resume on the website
    await tick(core);
    expect(core.getState().session).not.toBeNull();
    await tick(core);
    expect(server.received.length).toBe(before + 1);
  });

  it('a Stop on the web ends the session here at the next heartbeat (no Start prompt)', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await server.stopSession();
    await tick(core);
    expect(core.getState()).toMatchObject({ session: null, startPrompt: false });
  });

  it('opened with a saved sign-in and no open session: asks "Start work?"', async () => {
    prefs.update({ consentVersion: CONSENT });
    tokens.set('lkd_saved');
    const core = makeCore();
    await core.start(CONSENT);
    expect(core.getState()).toMatchObject({ screen: 'home', session: null, startPrompt: true });
    expect(server.calls).not.toContain('start'); // hours start only on Start

    await core.startSession();
    expect(core.getState()).toMatchObject({ startPrompt: false, session: expect.anything() });
  });

  it('opened with a saved sign-in and an open session: continues silently', async () => {
    prefs.update({ consentVersion: CONSENT });
    tokens.set('lkd_saved');
    await server.startSession();
    const core = makeCore();
    await core.start(CONSENT);
    expect(core.getState()).toMatchObject({ screen: 'home', startPrompt: false });
    expect(core.getState().session).not.toBeNull();
  });

  it('"Not now" keeps the employee on break', async () => {
    prefs.update({ consentVersion: CONSENT });
    tokens.set('lkd_saved');
    const core = makeCore();
    await core.start(CONSENT);
    await core.dismissStartPrompt();
    await tick(core);
    expect(core.getState()).toMatchObject({ startPrompt: false, session: null });
  });

  it('sleep: no timers while asleep; on wake, a session closed meanwhile asks "Start work?"', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    core.suspend();
    expect(scheduler.armed).toEqual([]);
    advance(3600);
    server.session = null; // auto-closed by the server during sleep
    await core.resume();
    expect(core.getState()).toMatchObject({ session: null, startPrompt: true });
    expect(scheduler.armed).toEqual([30_000]);
  });

  it('a new configRev in a heartbeat reply fetches the config (owner changed a setting)', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    server.idleIntervalMin = 5;
    server.configRev = 'rev-2';
    await tick(core);
    expect(server.calls.slice(-2)).toEqual(['heartbeat', 'config']);
    os.idleSec = 5 * 60; // now enough for IDLE
    await tick(core);
    expect(server.received.at(-1)?.state).toBe('IDLE');
  });

  it('a refused token (deactivated, password reset) shows the signed-out screen and forgets it', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    server.online = false;
    await tick(core);
    server.online = true;
    server.tokenValid = false;
    await tick(core);
    expect(core.getState()).toMatchObject({ screen: 'signed-out', session: null, queued: 0 });
    expect(tokens.get()).toBeNull();
    expect(queue.size).toBe(0);
    expect(scheduler.armed).toEqual([]);
    await core.backToLogin();
    expect(core.getState().screen).toBe('login');
  });

  it('an outdated agent shows the update screen and stops syncing', async () => {
    prefs.update({ consentVersion: CONSENT });
    tokens.set('lkd_saved');
    server.outdated = true;
    const core = makeCore();
    await core.start(CONSENT);
    expect(core.getState()).toMatchObject({ screen: 'outdated', message: 'Install version 9.9.9' });
    expect(scheduler.armed).toEqual([]);
  });

  it('sign out ends the session on the server and goes back to sign-in', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await core.signOut();
    expect(server.calls).toContain('logout');
    expect(server.session).toBeNull();
    expect(core.getState()).toMatchObject({ screen: 'login', session: null });
    expect(tokens.get()).toBeNull();
  });

  it('sign out while offline still signs out on this computer', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    server.online = false;
    await core.signOut();
    expect(core.getState().screen).toBe('login');
    expect(tokens.get()).toBeNull();
  });

  it('a restart with heartbeats left in the queue still loads the config', async () => {
    prefs.update({ consentVersion: CONSENT });
    tokens.set('lkd_saved');
    await server.startSession();
    queue = new HeartbeatQueue(
      memoryQueueStore([{ at: new Date(T0 - 60_000).toISOString(), state: 'ACTIVE' }]),
      now,
    );
    const core = makeCore();
    await core.start(CONSENT);
    expect(server.calls).toContain('config');
    expect(core.getState()).toMatchObject({ employeeName: 'Rahul Sharma', serverOffsetMs: 5000 });
    expect(queue.size).toBe(0);
  });

  it('the sync timer runs even when Start day fails for a moment', async () => {
    prefs.update({ consentVersion: CONSENT });
    server.failNextStart = true;
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    expect(core.getState()).toMatchObject({ screen: 'home', session: null });
    expect(core.getState().message).toMatch(/Can't reach the server/);
    expect(scheduler.armed).toEqual([30_000]);
    await core.startSession();
    expect(scheduler.armed).toEqual([30_000]); // still one timer
    await tick(core);
    expect(server.received.length).toBeGreaterThanOrEqual(2);
  });

  it('the first heartbeat is never stamped before the session start', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await core.login({ email: 'rahul@example.com', password: 'right' });
    // The server started the session 2 s "later" than this agent's estimate of server time.
    server.startOffsetMs = 7000;
    await core.startSession();
    const started = Date.parse(core.getState().session?.startedAt ?? '');
    expect(Date.parse(server.received[0]?.at ?? '')).toBe(started);
  });

  it('heartbeats carry the server time, not this laptop clock', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await tick(core);
    // The fake server clock is 5 s ahead of the laptop.
    expect(server.received.at(-1)?.at).toBe(new Date(nowMs + 5000).toISOString());
  });

  it('End day: work stops, the day is ended, and the agent stays quiet until tomorrow', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await core.endDay();
    expect(core.getState()).toMatchObject({
      session: null,
      day: { status: 'ENDED', todaySec: 3600 },
      startPrompt: false,
      message: null,
    });
    const beats = server.received.length;
    await tick(core);
    expect(server.received).toHaveLength(beats); // no heartbeats after End day
    // Waking from sleep or a restart does not ask "Start work?" after End day.
    await core.resume();
    expect(core.getState().startPrompt).toBe(false);
    const again = makeCore();
    await again.start(CONSENT);
    expect(again.getState()).toMatchObject({ startPrompt: false, day: { status: 'ENDED' } });

    // "Start work again" (after the confirm): working again.
    await core.startSession();
    expect(core.getState()).toMatchObject({ day: { status: 'WORKING' } });
    expect(core.getState().session).not.toBeNull();
  });

  it('End day on the web while working shows Day ended here at the next sync', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await server.endDay();
    await tick(core);
    expect(core.getState()).toMatchObject({
      session: null,
      day: { status: 'ENDED' },
      startPrompt: false,
    });
  });

  it('End day before starting is refused with the server message', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await core.login({ email: 'rahul@example.com', password: 'right' });
    await core.endDay();
    expect(core.getState().message).toBe('You have not started work today.');
  });

  it('opened with a saved sign-in before Start day: asks "Start your day?"', async () => {
    prefs.update({ consentVersion: CONSENT });
    tokens.set('lkd_saved');
    const core = makeCore();
    await core.start(CONSENT);
    expect(core.getState()).toMatchObject({
      startPrompt: true,
      day: { status: 'NOT_STARTED' },
    });
  });

  it('a freelancer picks the task the time goes to; a break clears it', async () => {
    server.workType = 'FREELANCER';
    const core = makeCore();
    await core.acceptConsent(CONSENT);
    await core.login({ email: 'farah@example.com', password: 'right' });
    expect(core.getState()).toMatchObject({ workType: 'FREELANCER' });
    await core.startSession();
    // Fetched with the sync right after Start day.
    expect(core.getState().workingOn).toMatchObject({ current: null, sessionOpen: true });
    expect(core.getState().workingOn?.choices.map((c) => c.title)).toEqual([
      'Logo',
      'Landing page',
    ]);

    await core.setWorkingOn('44444444-4444-4444-8444-444444444444');
    expect(core.getState().workingOn?.current?.title).toBe('Logo');
    await tick(core);
    expect(core.getState().workingOn?.current?.title).toBe('Logo');

    await core.stopSession();
    expect(core.getState().workingOn).toMatchObject({ current: null, sessionOpen: false });
    // No polling while on a break.
    const before = server.calls.filter((c) => c === 'getWorkingOn').length;
    await tick(core);
    expect(server.calls.filter((c) => c === 'getWorkingOn').length).toBe(before);
  });

  it('an office worker never asks for "Working on"', async () => {
    const core = makeCore();
    await core.acceptConsent(CONSENT);
    await signIn(core);
    await tick(core);
    expect(core.getState()).toMatchObject({ workType: 'OFFICE', workingOn: null });
    expect(server.calls).not.toContain('getWorkingOn');
  });

  it('picking without a session shows the server message', async () => {
    server.workType = 'FREELANCER';
    const core = makeCore();
    await core.acceptConsent(CONSENT);
    await core.login({ email: 'farah@example.com', password: 'right' });
    await core.setWorkingOn('44444444-4444-4444-8444-444444444444');
    expect(core.getState().message).toBe('Start your day first.');
  });

  it('actions run one at a time', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await signIn(core);
    await Promise.all([core.stopSession(), core.startSession(), core.syncNow()]);
    expect(core.getState().session).not.toBeNull();
    expect(server.calls.slice(-6)).toEqual([
      'heartbeat',
      'stop',
      'config',
      'start',
      'heartbeat',
      'heartbeat',
    ]);
  });
  describe('idle checks (Phase 9)', () => {
    /** Signed in with an enrolled face, a 5-minute interval and work started. */
    async function working() {
      server.idleIntervalMin = 5;
      server.face = { ...server.face, enrolled: true, templateRev: 'face-1' };
      server.template = { modelVersion: FACE_MODEL_VERSION, descriptors: [look] };
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await core.start(CONSENT);
      await signIn(core);
      return core;
    }

    /** Ticks until `sec` have passed. */
    async function wait(core: AgentCore, sec: number) {
      for (let t = 0; t < sec; t += 30) await tick(core);
    }

    it('checks one interval after Start day with the downloaded face; a pass reports nothing', async () => {
      const core = await working();
      expect(core.getState().face).toBe('enrolled');
      await wait(core, 4 * 60);
      expect(camera.calls).toHaveLength(0);
      await wait(core, 60);
      expect(camera.calls).toEqual([[look]]);
      expect(server.idleEvents).toEqual([]);
      expect(os.beeps).toBe(0);
      expect(core.getState().idlePrompt).toBeNull();
      // The template is kept encrypted by the OS between runs, not fetched every time.
      expect(JSON.parse(faceStore.get() ?? 'null')).toMatchObject({ templateRev: 'face-1' });
      expect(server.calls.filter((c) => c === 'faceTemplate')).toHaveLength(1);
    });

    it('a failed check beeps, opens "Are you there?", reports once and sends AWAY until answered', async () => {
      const core = await working();
      camera.result = { cameraAvailable: true, facePresent: false, score: null };
      await wait(core, 5 * 60);
      expect(os.beeps).toBe(1);
      expect(core.getState().idlePrompt).toMatchObject({ reason: 'NO_FACE', screenLocked: false });
      expect(server.idleEvents).toEqual([
        expect.objectContaining({ reason: 'NO_FACE', at: expect.any(String) }),
      ]);

      // One alert per absence: no new check while the prompt is open.
      await wait(core, 15 * 60);
      expect(camera.calls).toHaveLength(1);
      expect(server.received.at(-1)?.state).toBe('AWAY');

      // "I'm here": the alert is acknowledged and the clock restarts.
      camera.result = { cameraAvailable: true, facePresent: true, score: 0.3 };
      await core.dismissIdlePrompt();
      expect(server.acks).toEqual([{ alertId: 'alert-1', at: expect.any(String) }]);
      expect(core.getState().idlePrompt).toBeNull();
      await tick(core);
      expect(server.received.at(-1)?.state).toBe('ACTIVE');
      await wait(core, 4 * 60);
      expect(camera.calls).toHaveLength(1);
      await wait(core, 60);
      expect(camera.calls).toHaveLength(2);
      expect(server.idleEvents).toHaveLength(1);
    });

    it('a different person: FACE_MISMATCH with the score', async () => {
      const core = await working();
      camera.result = { cameraAvailable: true, facePresent: true, score: 1.2 };
      await wait(core, 5 * 60);
      expect(server.idleEvents[0]).toMatchObject({ reason: 'FACE_MISMATCH', score: 1.2 });
    });

    it('covered lens or no permission: CAMERA_UNAVAILABLE', async () => {
      const core = await working();
      camera.result = { cameraAvailable: false, facePresent: false, score: null };
      await wait(core, 5 * 60);
      expect(server.idleEvents[0]).toMatchObject({ reason: 'CAMERA_UNAVAILABLE' });
      expect(server.idleEvents[0]).not.toHaveProperty('score');
    });

    it('screen locked: NO_ACTIVITY (screen locked) without opening the camera', async () => {
      const core = await working();
      os.locked = true;
      await wait(core, 5 * 60);
      expect(camera.calls).toHaveLength(0);
      expect(server.idleEvents[0]).toMatchObject({ reason: 'NO_ACTIVITY', screenLocked: true });
      expect(core.getState().idlePrompt).toMatchObject({ screenLocked: true });
    });

    it('no input for the interval: NO_ACTIVITY, unless a render runs or the CPU is busy', async () => {
      const core = await working();
      os.idleSec = 9999;
      await wait(core, 5 * 60);
      expect(server.idleEvents[0]).toMatchObject({ reason: 'NO_ACTIVITY' });
      await core.dismissIdlePrompt();

      // An export in Adobe's renderer counts as work (PRD Q7).
      os.processes = ['explorer.exe', 'aerender.exe'];
      await wait(core, 5 * 60);
      expect(server.idleEvents).toHaveLength(1);
      // ...and the heartbeat says ACTIVE while it runs.
      expect(server.received.at(-1)?.state).toBe('ACTIVE');

      // A busy CPU for two minutes counts too.
      os.processes = [];
      for (let t = 0; t < 5 * 60; t += 30) {
        os.cpu = { busy: os.cpu.busy + 25_000, total: os.cpu.total + 40_000 };
        await tick(core);
      }
      expect(server.idleEvents).toHaveLength(1);
    });

    it('without a face template only presence is checked (and the employee is told)', async () => {
      server.idleIntervalMin = 5;
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await core.start(CONSENT);
      await signIn(core);
      expect(core.getState().face).toBe('not_enrolled');
      camera.result = { cameraAvailable: true, facePresent: true, score: null };
      await wait(core, 5 * 60);
      expect(camera.calls).toEqual([null]);
      expect(server.idleEvents).toEqual([]);
    });

    it('a template of another face model: presence only, and the employee is told', async () => {
      const core = await working();
      server.template = null;
      server.face = { ...server.face, enrolled: false, needsRescan: true, templateRev: null };
      server.configRev = 'rev-2';
      await tick(core);
      expect(core.getState().face).toBe('needs_rescan');
      expect(faceStore.get()).toBeNull();
      await wait(core, 5 * 60);
      expect(camera.calls.at(-1)).toBeNull();
    });

    it('a template download error is retried later and never shows Offline', async () => {
      server.templateBroken = true;
      const core = await working();
      expect(core.getState()).toMatchObject({ connection: 'online', face: 'unknown' });
      server.templateBroken = false;
      await tick(core);
      expect(core.getState().face).toBe('enrolled');
    });

    it('only the camera test may show the OS camera question, never a scheduled check', async () => {
      const core = await working();
      await core.runCameraTest();
      await wait(core, 5 * 60);
      expect(camera.mayAsk).toEqual([true, false]);
    });

    it('Stop answers "Are you there?" too', async () => {
      const core = await working();
      camera.result = { cameraAvailable: true, facePresent: false, score: null };
      await wait(core, 5 * 60);
      await core.stopSession();
      expect(core.getState().idlePrompt).toBeNull();
      expect(server.acks).toHaveLength(1);
    });

    it('a restart keeps the schedule and reopens an unanswered prompt', async () => {
      let core = await working();
      await wait(core, 3 * 60);
      core.stop();
      // Restarted 3 minutes into a 5-minute interval: the check still comes 2 minutes later.
      core = makeCore();
      await core.start(CONSENT);
      await wait(core, 60);
      expect(camera.calls).toHaveLength(0);
      camera.result = { cameraAvailable: true, facePresent: false, score: null };
      await wait(core, 90);
      expect(camera.calls).toHaveLength(1);
      expect(core.getState().idlePrompt).not.toBeNull();
      core.stop();

      // Quit with the prompt open: it is back after the restart, and still AWAY until answered.
      core = makeCore();
      await core.start(CONSENT);
      expect(core.getState().idlePrompt).toMatchObject({ reason: 'NO_FACE' });
      await tick(core);
      expect(server.received.at(-1)?.state).toBe('AWAY');
      await core.dismissIdlePrompt();
      expect(server.acks).toHaveLength(1);
    });

    it('a re-scan (new templateRev) downloads the new template', async () => {
      const core = await working();
      const other = look.map((x) => -x);
      server.template = { modelVersion: FACE_MODEL_VERSION, descriptors: [other] };
      server.face = { ...server.face, templateRev: 'face-2' };
      server.configRev = 'rev-2';
      await wait(core, 5 * 60);
      expect(camera.calls.at(-1)).toEqual([other]);
    });

    it('an owner change of the interval applies at the next sync (O-7)', async () => {
      const core = await working();
      server.idleIntervalMin = 20;
      server.configRev = 'rev-2';
      await wait(core, 5 * 60);
      expect(camera.calls).toHaveLength(0);
      server.idleIntervalMin = 5;
      server.configRev = 'rev-3';
      await tick(core);
      expect(camera.calls).toHaveLength(1);
    });

    it('no checks on a break or after End day', async () => {
      const core = await working();
      await core.stopSession();
      await wait(core, 10 * 60);
      expect(camera.calls).toHaveLength(0);
      await core.startSession();
      await core.endDay();
      await wait(core, 10 * 60);
      expect(camera.calls).toHaveLength(0);
    });

    it('offline: the event and the answer wait on disk and are sent together later', async () => {
      const core = await working();
      camera.result = { cameraAvailable: true, facePresent: false, score: null };
      server.online = false;
      await wait(core, 5 * 60);
      expect(core.getState().idlePrompt).not.toBeNull();
      expect(savedEvents).toHaveLength(1);
      await core.dismissIdlePrompt();
      server.online = true;
      await tick(core);
      expect(server.idleEvents).toEqual([
        expect.objectContaining({ reason: 'NO_FACE', employeeAckAt: expect.any(String) }),
      ]);
      expect(server.acks).toEqual([]);
      expect(savedEvents).toHaveLength(0);
    });

    it('signing out forgets the face template and the event queue', async () => {
      const core = await working();
      camera.result = { cameraAvailable: false, facePresent: false, score: null };
      server.online = false;
      await wait(core, 5 * 60);
      server.online = true;
      await core.signOut();
      expect(faceStore.get()).toBeNull();
      expect(savedEvents).toHaveLength(0);
      expect(core.getState()).toMatchObject({ idlePrompt: null, face: 'unknown' });
    });

    it('first-run camera test: recognised, and remembered on this computer', async () => {
      const core = await working();
      expect(core.getState().cameraTest).toEqual({ status: 'needed' });
      await core.runCameraTest();
      expect(core.getState().cameraTest).toEqual({ status: 'ok', recognised: true });
      expect(prefs.get().cameraTestedAt).not.toBeNull();
      camera.result = { cameraAvailable: true, facePresent: true, score: 1.3 };
      await core.runCameraTest();
      expect(core.getState().cameraTest).toEqual({ status: 'ok', recognised: false });
    });

    it('camera test without a camera: not remembered, so it is offered again', async () => {
      const core = await working();
      camera.result = { cameraAvailable: false, facePresent: false, score: null };
      await core.runCameraTest();
      expect(core.getState().cameraTest).toEqual({ status: 'unavailable' });
      expect(prefs.get().cameraTestedAt).toBeNull();
    });
  });

  describe('restricted mode (Phase 10)', () => {
    const POLICY: AgentRestrictionPolicy = {
      mode: 'ENFORCE',
      ownMode: 'OFF',
      apps: ['com.microsoft.VSCode'],
      windowsApps: [],
      domains: ['github.com'],
    };

    it('hands the server rules to restricted mode on sign-in and on every new config', async () => {
      const r = new FakeRestriction();
      server.restriction = POLICY;
      const core = makeCore(r);
      await core.acceptConsent(CONSENT);
      await core.login({ email: 'rahul@example.com', password: 'right' });
      expect(r.policies).toEqual([POLICY]);
      server.restriction = null;
      server.configRev = 'rev-2';
      await core.startSession();
      expect(r.policies.at(-1)).toBeNull();
    });

    it('reports right after sign-in, so a device mismatch shows at once', async () => {
      const r = new FakeRestriction();
      r.pending = REPORT;
      const core = makeCore(r);
      await core.acceptConsent(CONSENT);
      await core.login({ email: 'rahul@example.com', password: 'right' });
      expect(server.reports).toEqual([REPORT]);
    });

    it('sends the pending report with the sync, once', async () => {
      const r = new FakeRestriction();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore(r);
      await signIn(core);
      r.pending = REPORT;
      await tick(core);
      expect(server.reports).toEqual([REPORT]);
      expect(r.sent).toEqual([REPORT]);
      await tick(core);
      expect(server.reports).toHaveLength(1);
    });

    it('offline: the report waits for the next sync; a refused one is dropped', async () => {
      const r = new FakeRestriction();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore(r);
      await signIn(core);
      r.pending = REPORT;
      server.online = false;
      await tick(core);
      expect(r.sent).toEqual([]);
      server.online = true;
      server.rejectReports = true;
      await tick(core);
      expect(server.reports).toEqual([]);
      expect(r.sent).toEqual([REPORT]);
      expect(core.getState().screen).toBe('home');
    });

    it('sign-out sends what is waiting, then clears it', async () => {
      const r = new FakeRestriction();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore(r);
      await signIn(core);
      r.pending = REPORT;
      const rulesBefore = r.policies.length;
      await core.signOut();
      expect(server.reports).toEqual([REPORT]);
      expect(r.cleared).toBe(1);
      // Signing out does not lift the rules: only a newer config replaces them.
      expect(r.policies).toHaveLength(rulesBefore);
    });

    it('restricts only during a work session: Start, break, Resume, End day, sign-out', async () => {
      const r = new FakeRestriction();
      const core = makeCore(r);
      await core.start(CONSENT); // no consent yet
      await core.acceptConsent(CONSENT);
      await core.login({ email: 'rahul@example.com', password: 'right' });
      expect(r.working).toEqual([]); // signed in, but no Start day yet
      await core.startSession();
      expect(r.working).toEqual([true]);
      await core.stopSession(); // a break
      expect(r.working).toEqual([true, false]);
      await core.startSession();
      await core.endDay();
      expect(r.working).toEqual([true, false, true, false]);
      await core.startSession();
      await core.signOut();
      expect(r.working).toEqual([true, false, true, false, true, false]);
    });

    it('follows a session started or stopped on the web, and a restart', async () => {
      const r = new FakeRestriction();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore(r);
      await core.start(CONSENT);
      await signIn(core);
      expect(r.working).toEqual([true]);
      server.session = null; // Stop pressed on the web
      await tick(core);
      expect(r.working).toEqual([true, false]);

      // Restart with a session open: restricted again after the first sync.
      await core.startSession();
      const again = new FakeRestriction();
      await makeCore(again).start(CONSENT);
      expect(again.working).toEqual([true]);
      // A newer consent: nothing until it is accepted and the employee signs in again.
      const newer = new FakeRestriction();
      await makeCore(newer).start('2099-01-v9');
      expect(newer.working).toEqual([]);
    });

    it('shows restricted mode changes in the window and tray state', () => {
      const r = new FakeRestriction();
      r.current = { state: 'LEARN', filterOn: true, scope: 'COMPANY' };
      const core = makeCore(r);
      expect(core.getState().restricted).toEqual({
        state: 'LEARN',
        filterOn: true,
        scope: 'COMPANY',
      });
      r.change({ state: 'ENFORCING', filterOn: true, scope: 'COMPANY' });
      expect(core.getState().restricted.state).toBe('ENFORCING');
    });

    it('without restricted mode the state says not used', () => {
      expect(makeCore().getState().restricted).toEqual({
        state: 'NOT_APPLICABLE',
        filterOn: false,
        scope: null,
      });
    });

    it('on quit the report goes at once, waiting at most the time given (Phase 10b)', async () => {
      const r = new FakeRestriction();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore(r);
      await signIn(core);
      r.pending = REPORT;
      await core.sendRestrictionReportNow(3_000);
      expect(server.reports).toEqual([REPORT]);
      expect(r.sent).toEqual([REPORT]);
      // Offline: it gives up without throwing; the report stays for the next start.
      r.pending = REPORT;
      server.online = false;
      await expect(core.sendRestrictionReportNow(3_000)).resolves.toBeUndefined();
      expect(r.sent).toHaveLength(1);
    });

    it('on quit nothing is sent while signed out', async () => {
      const r = new FakeRestriction();
      const core = makeCore(r);
      r.pending = REPORT;
      await core.sendRestrictionReportNow(3_000);
      expect(server.reports).toEqual([]);
    });
  });

  describe('working day (Phase 16)', () => {
    /** The server's day: Lunch and Tea fit, no request, no notices. */
    function workday(patch: Partial<WorkdayState> = {}): WorkdayState {
      return {
        date: '2026-10-20',
        rulesOn: true,
        offReason: null,
        holidayName: null,
        breakUsedSec: 0,
        breakLeftSec: 3600,
        lunchTaken: false,
        teasTaken: 0,
        choices: ['LUNCH', 'TEA'],
        breaksOver: false,
        currentBreak: null,
        request: null,
        notices: [],
        quitAnswerSec: 180,
        quitBreaksOverAnswerSec: 300,
        serverTime: now().toISOString(),
        ...patch,
      };
    }

    it('keeps the day from the config and stops with the break picked', async () => {
      server.workday = workday();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await signIn(core);
      expect(core.getState().workday?.choices).toEqual(['LUNCH', 'TEA']);

      await core.stopSession('LUNCH');
      expect(server.stopBodies).toEqual([{ breakKind: 'LUNCH' }]);
      expect(core.getState().session).toBeNull();
      // A plain stop (freelancers, days without rules) sends no body.
      await core.startSession();
      await core.stopSession();
      expect(server.stopBodies[1]).toBeUndefined();
    });

    it('quit or sign-out stops with AWAY and says which (2026-12-11)', async () => {
      server.workday = workday();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await signIn(core);
      await core.stopSession('AWAY', 'SIGN_OUT');
      await core.startSession();
      await core.stopSession('AWAY');
      expect(server.stopBodies).toEqual([
        { breakKind: 'AWAY', awayReason: 'SIGN_OUT' },
        { breakKind: 'AWAY' },
      ]);
    });

    it('a refused stop shows the server message and fetches the current choices', async () => {
      server.workday = workday();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await signIn(core);
      server.workday = workday({ choices: [], breaksOver: true, breakLeftSec: 0 });
      server.refuseNextStop = 'Your breaks for today are over.';
      await core.stopSession('TEA');
      expect(core.getState()).toMatchObject({
        message: 'Your breaks for today are over.',
        session: { startedAt: expect.any(String) },
        workday: { breaksOver: true },
      });
    });

    it('asks the owner for an extra break and can take the request back', async () => {
      server.workday = workday({ choices: [], breaksOver: true, breakLeftSec: 0 });
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await signIn(core);
      await core.requestExtraBreak(20);
      expect(server.breakRequests).toEqual([20]);
      expect(core.getState().workday?.request).toMatchObject({ minutes: 20, status: 'PENDING' });
      expect(core.getState().message).toMatch(/sent to the owner/);

      await core.cancelBreakRequest();
      expect(server.cancelled).toEqual(['66666666-6666-4666-8666-666666666666']);
      expect(core.getState().workday?.request).toBeNull();
    });

    it('pops up each new notice once (heartbeat answers too), and never old ones', async () => {
      server.workday = workday({
        // Two hours old when the agent first hears of it: listed on the website, no pop-up.
        notices: [
          {
            key: 'eight-hours:2026-10-20',
            kind: 'EIGHT_HOURS',
            at: new Date(T0 - 2 * 3600_000).toISOString(),
            minutes: null,
          },
        ],
      });
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await signIn(core);
      expect(popups).toEqual([]);

      const approved = {
        key: 'break-request:r1',
        kind: 'BREAK_APPROVED' as const,
        at: now().toISOString(),
        minutes: 20,
      };
      server.workday = workday({ notices: [...server.workday.notices, approved] });
      await tick(core);
      expect(popups).toHaveLength(1);
      expect(popups[0]).toMatchObject({ title: 'Extra break approved' });
      expect(popups[0]?.body).toContain('20 min');

      // The next answers carry the same notice: shown once, also after a restart.
      await tick(core);
      expect(popups).toHaveLength(1);
      const again = makeCore();
      await again.start(CONSENT);
      expect(popups).toHaveLength(1);
      expect(prefs.get().shownNotices?.keys).toContain('break-request:r1');
    });

    it('signing out forgets the day', async () => {
      server.workday = workday();
      prefs.update({ consentVersion: CONSENT });
      const core = makeCore();
      await signIn(core);
      await core.signOut();
      expect(core.getState().workday).toBeNull();
    });
  });
});
