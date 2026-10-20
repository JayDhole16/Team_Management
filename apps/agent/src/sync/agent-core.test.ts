import type { AgentConfig, AgentLoginBody, Heartbeat, WorkSession } from '@lk/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeOs, type FakeOs } from '../os/adapters';
import { AgentCore, type Scheduler } from './agent-core';
import { AgentApiError, type AgentApi } from './api-client';
import { HeartbeatQueue, memoryQueueStore } from './queue';
import { memoryPrefsStore, memoryTokenStore, type TokenStore } from './stores';

const CONSENT = '2026-10-v2';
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
      idleIntervalMin: this.idleIntervalMin,
      heartbeatIntervalSec: 30,
      minAgentVersion: '0.0.0',
      configRev: this.configRev,
      session: this.session,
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
    return {
      accepted: this.session ? beats.length : 0,
      ignored: this.session ? 0 : beats.length,
      session: this.session,
      configRev: this.configRev,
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
    this.session ??= {
      id: '33333333-3333-4333-8333-333333333333',
      startedAt: this.clock().toISOString(),
      endedAt: null,
      endReason: null,
      lastHeartbeatAt: null,
    };
    return this.session;
  }
  async stopSession() {
    this.gate('stop');
    const s = this.session;
    this.session = null;
    return s;
  }
  async logout() {
    this.gate('logout');
    this.tokenValid = false;
    this.session = null;
  }
}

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

  const now = () => new Date(nowMs);
  const advance = (sec: number) => {
    nowMs += sec * 1000;
  };

  function makeCore() {
    return new AgentCore({
      api: server,
      tokens,
      prefs,
      queue,
      os,
      device: { os: 'windows', osVersion: '10.0', hostname: 'PC-1', agentVersion: '0.8.0' },
      serverUrl: 'http://localhost:4000',
      now,
      scheduler,
    });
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
  });

  it('first run: consent, then sign-in, which starts the session and sends a heartbeat', async () => {
    const core = makeCore();
    await core.start(CONSENT);
    expect(core.getState().screen).toBe('consent');

    await core.acceptConsent(CONSENT);
    expect(core.getState().screen).toBe('login');

    await core.login({ email: 'rahul@example.com', password: 'right' });
    const state = core.getState();
    expect(state).toMatchObject({
      screen: 'home',
      employeeName: 'Rahul Sharma',
      connection: 'online',
      session: { startedAt: new Date(T0).toISOString() },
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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
    await core.login({ email: 'rahul@example.com', password: 'right' });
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

  it('the sync timer runs even when the start right after sign-in fails', async () => {
    prefs.update({ consentVersion: CONSENT });
    server.failNextStart = true;
    const core = makeCore();
    await core.start(CONSENT);
    await core.login({ email: 'rahul@example.com', password: 'right' });
    expect(core.getState()).toMatchObject({ screen: 'home', session: null });
    expect(core.getState().message).toMatch(/Can't reach the server/);
    expect(scheduler.armed).toEqual([30_000]);
    await core.startSession();
    expect(scheduler.armed).toEqual([30_000]); // still one timer
    await tick(core);
    expect(server.received.length).toBeGreaterThanOrEqual(2);
  });

  it('heartbeats carry the server time, not this laptop clock', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await core.login({ email: 'rahul@example.com', password: 'right' });
    await tick(core);
    // The fake server clock is 5 s ahead of the laptop.
    expect(server.received.at(-1)?.at).toBe(new Date(nowMs + 5000).toISOString());
  });

  it('actions run one at a time', async () => {
    prefs.update({ consentVersion: CONSENT });
    const core = makeCore();
    await core.start(CONSENT);
    await core.login({ email: 'rahul@example.com', password: 'right' });
    await Promise.all([core.stopSession(), core.startSession(), core.syncNow()]);
    expect(core.getState().session).not.toBeNull();
    expect(server.calls.slice(-5)).toEqual([
      'heartbeat',
      'stop',
      'start',
      'heartbeat',
      'heartbeat',
    ]);
  });
});
