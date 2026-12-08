import {
  AgentRestrictionPolicySchema,
  type AgentRestrictionPolicy,
  type RestrictionReportInput,
  type RestrictionStatus,
} from '@lk/shared';
import { z } from 'zod';
import { AppGuard, appVerdict, type CloseReason, type GuardApp } from './app-guard';
import { decideRestriction, type RestrictionDecision } from './decide';
import type { RestrictionView } from '../shared/ipc-contract';
import type { MachineSetup } from './machine';
import { parseScutilProxy, proxyPointsAt } from './mac-parse';
import type { EnforcementOs } from './os';
import type { RestrictionOutbox } from './outbox';
import type { FilterProxy, ProxyJudge, ProxyStart } from './proxy';
import { SiteRules } from './site-rules';
import { ProxyWatch } from './tamper';

/** Kept on disk (restriction.json): the last rules from the server, so blocking continues
 *  after a restart or a sign-out, and whether this install has seen the admin setup. */
const CacheSchema = z.object({
  received: z.boolean(),
  policy: AgentRestrictionPolicySchema.nullable(),
  setupSeen: z.boolean(),
});
type Cache = z.infer<typeof CacheSchema>;

export interface CacheStore {
  load(): unknown;
  save(cache: Cache): void;
}

/** Shown to the employee; the controller limits how often. */
export interface BlockNotices {
  appWillClose(label: string, seconds: number, reason: CloseReason): void;
  /** Blocking stopped (work session ended, a break, mode changed): no app will be closed. */
  appCloseCancelled(): void;
  siteBlocked(host: string): void;
}

export interface Scheduler {
  every(ms: number, fn: () => void): () => void;
}

export interface ControllerDeps {
  platform: 'macos' | 'windows' | 'other';
  /** The macOS account the agent runs as. */
  agentUser: string;
  readMachine: () => MachineSetup;
  /** Null off macOS. */
  os: EnforcementOs | null;
  /** The agent's own .app (always allowed). */
  agentBundle: string | null;
  /** The Leaders Key server and dashboard hosts (always allowed). */
  alwaysHosts: string[];
  outbox: RestrictionOutbox;
  cache: CacheStore;
  notices: BlockNotices;
  createProxy: (port: number, judge: ProxyJudge) => FilterProxy;
  now: () => Date;
  scheduler: Scheduler;
  /** Never receives host names or app names. */
  log?: (message: string, meta?: Record<string, unknown>) => void;
}

/** How often things are checked (ms). */
export const EVALUATE_MS = 5_000;
export const GUARD_MS = 3_000;
/** The same website is counted at most once a minute (a page opens many connections). */
const SITE_COUNT_GAP_MS = 60_000;
/** At most one "website not allowed" notice this often, and the same website at most once in
 *  SITE_NOTICE_HOST_GAP_MS (a refused page keeps retrying in the background). */
const SITE_NOTICE_GAP_MS = 30_000;
const SITE_NOTICE_HOST_GAP_MS = 10 * 60_000;
/** Info.plist answers are re-read after this long. */
const BUNDLE_INFO_TTL_MS = 10 * 60_000;
/** A taken port is tried again this often. */
const PORT_RETRY_MS = 10_000;

/**
 * Restricted mode on a company MacBook (PRD A-6, A-7), with its own timers so a slow camera
 * check or an offline server never delays it. It runs from the cached rules at app start,
 * before sign-in. Nothing is restricted unless decideRestriction says so (CLAUDE.md rule 5).
 */
export class RestrictionController {
  private cache: Cache;
  private machine: MachineSetup;
  private decision: RestrictionDecision;
  private rules: SiteRules;
  private appSet: Set<string>;
  private proxy: FilterProxy | null = null;
  private proxyPort = 0;
  private portTakenReported = false;
  private lastPortTry = 0;
  private proxyOk: boolean | null = null;
  private readonly watch: ProxyWatch;
  private readonly guard: AppGuard;
  private readonly bundleInfo = new Map<
    string,
    { at: number; bundleId: string | null; backgroundOnly: boolean }
  >();
  private readonly siteCountedAt = new Map<string, number>();
  private readonly siteNoticeAt = new Map<string, number>();
  private lastSiteNotice = 0;
  /** An employee is signed in (with the current consent) and a work session is running. Only
   *  then is anything restricted or counted (decided 2026-12-08). */
  private working = false;
  private stopped = false;
  private wasOnScreen = false;
  private evaluating: Promise<void> | null = null;
  private evaluateAgain = false;
  private guarding = false;
  private cancel: (() => void)[] = [];
  private readonly listeners = new Set<(view: RestrictionView) => void>();

  constructor(private readonly deps: ControllerDeps) {
    const parsed = CacheSchema.safeParse(deps.cache.load());
    this.cache = parsed.success ? parsed.data : { received: false, policy: null, setupSeen: false };
    this.machine = deps.readMachine();
    this.decision = this.decide();
    this.rules = this.buildRules();
    this.appSet = new Set(this.cache.policy?.apps ?? []);
    this.watch = new ProxyWatch(deps.now().getTime());
    this.guard = new AppGuard(deps.agentBundle);
  }

  view(): RestrictionView {
    return { state: this.decision.state, filterOn: this.decision.proxy };
  }

  status(): RestrictionStatus {
    return {
      platform: this.deps.platform === 'macos' ? 'macos' : 'windows',
      companySetup: this.machine.companySetup,
      userListed: this.decision.userListed,
      dryRun: this.machine.dryRun,
      state: this.decision.state,
      proxyOk: this.decision.proxy ? this.proxyOk : null,
    };
  }

  onChange(listener: (view: RestrictionView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** At app start. Off macOS there is nothing to run: the status is still reported. */
  async start(): Promise<void> {
    if (this.deps.platform !== 'macos') return;
    this.stopped = false;
    await this.evaluate();
    this.cancel.push(this.deps.scheduler.every(EVALUATE_MS, () => void this.evaluate()));
    this.cancel.push(this.deps.scheduler.every(GUARD_MS, () => void this.guardTick()));
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const c of this.cancel) c();
    this.cancel = [];
    // A check under way could start the filter again after this: wait for it first.
    await this.evaluating;
    await this.stopProxy();
  }

  /** A work session started (true) or ended, paused or was signed out (false). */
  setWorking(on: boolean): void {
    if (this.working === on) return;
    this.working = on;
    this.updateDecision();
    // The website filter reads the decision on every connection; apps follow at the next check.
    if (this.deps.platform === 'macos') void this.evaluate();
  }

  /** The Mac woke from sleep: the network (and its proxy settings) come back in a moment. */
  systemResumed(): void {
    this.watch.reset(this.deps.now().getTime());
  }

  /** A config arrived: the server's rules for this computer (null: none). */
  applyPolicy(policy: AgentRestrictionPolicy | null): void {
    const same =
      this.cache.received && JSON.stringify(this.cache.policy) === JSON.stringify(policy);
    if (same) return;
    this.saveCache({ ...this.cache, received: true, policy });
    this.rules = this.buildRules();
    this.appSet = new Set(policy?.apps ?? []);
    this.updateDecision();
    if (this.deps.platform === 'macos') void this.evaluate();
  }

  /** For AgentCore's sync: what to send now, or null. */
  pendingReport(): RestrictionReportInput | null {
    return this.deps.outbox.pending(this.status());
  }

  reportSent(report: RestrictionReportInput): void {
    this.deps.outbox.sent(report);
  }

  /** Sign-out: unsent counts belong to the employee who signed out. Unsent tamper events stay
   *  (they are about this computer) and go with the next sign-in here. */
  clearLog(): void {
    this.deps.outbox.clearAttempts();
  }

  // --- every 5 s: setup marker, decision, website filter, tamper -------------------------

  /** One check at a time; a call during a check waits for one more full check after it. */
  evaluate(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.evaluating) {
      this.evaluateAgain = true;
      return this.evaluating;
    }
    this.evaluating = (async () => {
      do {
        this.evaluateAgain = false;
        await this.evaluateOnce();
      } while (this.evaluateAgain && !this.stopped);
    })().finally(() => {
      this.evaluating = null;
    });
    return this.evaluating;
  }

  private async evaluateOnce(): Promise<void> {
    try {
      if (this.stopped) return;
      this.machine = this.deps.readMachine();
      this.checkSetupRemoved();
      this.updateDecision();
      await this.runProxy();
      await this.checkProxySettings();
    } catch (err) {
      this.log('restricted mode check failed', { name: (err as Error | undefined)?.name });
    }
  }

  private decide(): RestrictionDecision {
    return decideRestriction({
      platform: this.deps.platform,
      policy: this.cache.received ? this.cache.policy : undefined,
      companySetup: this.machine.companySetup,
      markerUser: this.machine.user,
      agentUser: this.deps.agentUser,
      dryRun: this.machine.dryRun,
      working: this.working,
    });
  }

  private updateDecision(): void {
    const before = this.view();
    const wasBlocking = this.decision.block;
    this.decision = this.decide();
    if (wasBlocking && !this.decision.block) this.deps.notices.appCloseCancelled();
    if (this.decision.userListed && !this.cache.setupSeen) {
      this.saveCache({ ...this.cache, setupSeen: true });
    }
    const after = this.view();
    if (before.state !== after.state || before.filterOn !== after.filterOn) {
      this.log('restricted mode', { state: after.state, filter: after.filterOn });
      for (const l of this.listeners) l(after);
    }
  }

  /** The marker was here on this install and is gone now, while restricted mode is in use. */
  private checkSetupRemoved(): void {
    if (this.machine.companySetup || !this.cache.setupSeen) return;
    const policy = this.cache.policy;
    if (policy && policy.mode !== 'OFF') this.deps.outbox.addTamper('SETUP_REMOVED');
    this.saveCache({ ...this.cache, setupSeen: false });
  }

  private async runProxy(): Promise<void> {
    if (!this.decision.proxy) {
      await this.stopProxy();
      return;
    }
    if (this.proxy && this.proxyPort !== this.machine.port) await this.stopProxy();
    if (!this.proxy) {
      this.proxyPort = this.machine.port;
      this.proxy = this.deps.createProxy(this.machine.port, { allow: (h) => this.judgeSite(h) });
    }
    if (this.proxy.listening) return;
    const now = this.deps.now().getTime();
    if (now - this.lastPortTry < PORT_RETRY_MS && this.lastPortTry !== 0) return;
    this.lastPortTry = now;
    const result: ProxyStart = await this.proxy.start();
    if (result === 'listening') {
      this.portTakenReported = false;
      this.lastPortTry = 0;
      return;
    }
    // Another program answers on our port: the Mac's traffic goes to it instead.
    if (result === 'port-taken' && this.decision.watchTamper && !this.portTakenReported) {
      this.portTakenReported = true;
      this.deps.outbox.addTamper('PROXY_PORT_TAKEN');
    }
  }

  private async stopProxy(): Promise<void> {
    const proxy = this.proxy;
    this.proxy = null;
    this.lastPortTry = 0;
    if (proxy) await proxy.stop();
  }

  private async checkProxySettings(): Promise<void> {
    const os = this.deps.os;
    const now = this.deps.now().getTime();
    if (!this.decision.proxy || !os) {
      this.proxyOk = null;
      this.wasOnScreen = false;
      return;
    }
    // The root helper sets the proxy only while this account is on screen (fast user switching).
    const onScreen = (await os.consoleUser()) === this.deps.agentUser;
    if (!onScreen) {
      this.wasOnScreen = false;
      this.proxyOk = null;
      return;
    }
    if (!this.wasOnScreen) this.watch.reset(now);
    this.wasOnScreen = true;
    const settings = parseScutilProxy(await os.proxySettings());
    // No network right now (asleep, Wi-Fi reconnecting): no web proxy keys at all. Not a miss.
    if (!settings.known) {
      this.proxyOk = null;
      return;
    }
    const settingsOk = proxyPointsAt(settings, this.machine.port);
    this.proxyOk = settingsOk && (this.proxy?.listening ?? false);
    if (!this.decision.watchTamper) {
      this.watch.reset(now);
      return;
    }
    if (this.watch.observe(settingsOk, now)) this.deps.outbox.addTamper('PROXY_CHANGED');
  }

  // --- websites ---------------------------------------------------------------------------

  /** Called by the filter for every new connection. */
  private judgeSite(rawHost: string): boolean {
    const d = this.decision;
    if (!d.log && !d.block) return true;
    const check = this.rules.check(rawHost);
    if (check.listed) return true;
    const host = check.host ?? 'invalid-host';
    const now = this.deps.now().getTime();
    const key = `${host}|${String(d.block)}`;
    const last = this.siteCountedAt.get(key);
    if (last === undefined || now - last >= SITE_COUNT_GAP_MS) {
      this.siteCountedAt.set(key, now);
      if (this.siteCountedAt.size > 2000) this.siteCountedAt.clear();
      this.deps.outbox.countAttempt({ kind: 'DOMAIN', value: host, blocked: d.block });
    }
    if (!d.block) return true;
    const lastForHost = this.siteNoticeAt.get(host);
    if (
      now - this.lastSiteNotice >= SITE_NOTICE_GAP_MS &&
      (lastForHost === undefined || now - lastForHost >= SITE_NOTICE_HOST_GAP_MS)
    ) {
      this.lastSiteNotice = now;
      this.siteNoticeAt.set(host, now);
      if (this.siteNoticeAt.size > 2000) this.siteNoticeAt.clear();
      this.deps.notices.siteBlocked(host);
    }
    return false;
  }

  private buildRules(): SiteRules {
    return new SiteRules(this.cache.policy?.domains ?? [], this.deps.alwaysHosts);
  }

  // --- every 3 s: apps --------------------------------------------------------------------

  async guardTick(): Promise<void> {
    const os = this.deps.os;
    if (!os || this.guarding) return;
    const rulesNow = () => {
      const d = this.decision;
      return { log: d.log, block: d.block, apps: this.appSet };
    };
    const now = this.deps.now().getTime();
    if (!rulesNow().log && !rulesNow().block) {
      this.guard.tick([], rulesNow(), now);
      return;
    }
    this.guarding = true;
    try {
      const apps = await this.runningApps(os, now);
      // Read the rules again: the work session may have ended while ps was running.
      for (const action of this.guard.tick(apps, rulesNow(), now)) {
        switch (action.type) {
          case 'attempt':
            this.deps.outbox.countAttempt({
              kind: 'APP',
              value: action.value,
              label: action.label,
              blocked: action.blocked,
            });
            break;
          case 'own-proxy':
            this.deps.outbox.addTamper(
              'PROXY_CHANGED',
              `${action.label} was opened with its own proxy settings`,
            );
            break;
          case 'warn':
            this.deps.notices.appWillClose(action.label, action.seconds, action.reason);
            break;
          case 'signal':
            for (const pid of action.pids) os.signal(pid, action.signal);
            break;
          case 'not-closed':
            this.deps.outbox.addTamper('APP_NOT_CLOSED', action.label);
            break;
        }
      }
    } catch (err) {
      this.log('app check failed', { name: (err as Error | undefined)?.name });
    } finally {
      this.guarding = false;
    }
  }

  private async runningApps(os: EnforcementOs, now: number): Promise<GuardApp[]> {
    const byBundle = new Map<string, { pids: number[]; proxyFlags: boolean }>();
    for (const p of await os.appProcesses()) {
      const entry = byBundle.get(p.bundlePath) ?? { pids: [], proxyFlags: false };
      entry.pids.push(p.pid);
      if (p.proxyFlags) entry.proxyFlags = true;
      byBundle.set(p.bundlePath, entry);
    }
    const apps: GuardApp[] = [];
    for (const [bundlePath, { pids, proxyFlags }] of byBundle) {
      const bare: GuardApp = {
        bundlePath,
        pids,
        bundleId: null,
        backgroundOnly: false,
        proxyFlags,
      };
      // macOS itself and the agent need no Info.plist read.
      if (appVerdict(bare, this.appSet, this.deps.agentBundle).kind === 'essential') {
        apps.push(bare);
        continue;
      }
      let info = this.bundleInfo.get(bundlePath);
      if (!info || now - info.at >= BUNDLE_INFO_TTL_MS) {
        try {
          info = { at: now, ...(await os.bundleInfo(bundlePath)) };
          this.bundleInfo.set(bundlePath, info);
        } catch {
          // plutil gave no answer (timeout): keep an older answer, or decide nothing this time.
          // Never treat it as "no bundle id", which would close an allowed app.
          if (!info) {
            apps.push({ ...bare, infoUnknown: true });
            continue;
          }
        }
      }
      apps.push({ ...bare, bundleId: info.bundleId, backgroundOnly: info.backgroundOnly });
    }
    if (this.bundleInfo.size > 1000) this.bundleInfo.clear();
    return apps;
  }

  private saveCache(next: Cache): void {
    this.cache = next;
    try {
      this.deps.cache.save(next);
    } catch (err) {
      this.log('could not save the restricted mode rules', {
        code: (err as NodeJS.ErrnoException | undefined)?.code,
      });
    }
  }

  private log(message: string, meta?: Record<string, unknown>): void {
    this.deps.log?.(message, meta);
  }
}
