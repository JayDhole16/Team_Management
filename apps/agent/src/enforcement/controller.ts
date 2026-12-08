import {
  AgentRestrictionPolicySchema,
  type AgentRestrictionPolicy,
  type RestrictionReportInput,
  type RestrictionStatus,
} from '@lk/shared';
import { z } from 'zod';
import { AppGuard, type AppJudge, type CloseReason, type GuardRules } from './app-guard';
import type { AppSource } from './app-source';
import { decideRestriction, type RestrictionDecision } from './decide';
import type { RestrictionView } from '../shared/ipc-contract';
import type { MachineSetup } from './machine';
import { parseScutilProxy, proxyPointsAt } from './mac-parse';
import type { EnforcementOs } from './os';
import type { RestrictionOutbox } from './outbox';
import type { OwnProxy } from './own-proxy';
import { ProxyRefusedError } from './system-proxy';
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
  /** Company MacBook checks (scutil, the account on screen). Null off a real Mac. */
  os: EnforcementOs | null;
  /** The running apps and how to close one. Null where apps are not checked. */
  apps: AppSource | null;
  /** Which apps are allowed: bundle ids (macOS) or program files (Windows). */
  judge: AppJudge;
  /** Own laptop: the computer's proxy settings (Phase 10b). Null where it is never changed. */
  ownProxy: OwnProxy | null;
  /** Own laptop: never change the system proxy or close apps here (dev build, rule 6). */
  ownSystemLocked: boolean;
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
/** A taken port is tried again this often. */
const PORT_RETRY_MS = 10_000;
/** Own laptop: after the proxy could not be set, it is tried again this often. */
const OWN_SET_RETRY_MS = 60_000;

/**
 * Restricted mode (PRD A-6, A-7) on a company MacBook or, from Phase 10b, an employee's own
 * Windows or Mac laptop, with its own timers so a slow camera check or an offline server never
 * delays it. It runs from the cached rules at app start, before sign-in. Nothing is restricted
 * unless decideRestriction says so (CLAUDE.md rule 5).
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
  /** Own laptop: PROXY_NOT_SET was sent this session; when to try setting the proxy again. */
  private notSetReported = false;
  private nextOwnTry = 0;
  /** Own laptop: setting the proxy again after PROXY_CHANGED failed; tried at every check. */
  private reapplyPending = false;
  /** Own laptop on a Mac: the employee's account is the one on screen. The proxy is the whole
   *  Mac's, so it is put back while someone else uses the Mac (fast user switching). */
  private ownOnScreen = true;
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
    this.guard = new AppGuard(deps.judge);
  }

  view(): RestrictionView {
    return {
      state: this.decision.state,
      filterOn: this.decision.proxy,
      scope: this.decision.scope,
    };
  }

  status(): RestrictionStatus {
    const scope = this.decision.scope;
    return {
      platform: this.deps.platform === 'macos' ? 'macos' : 'windows',
      companySetup: this.machine.companySetup,
      userListed: this.decision.userListed,
      dryRun: scope === 'OWN' ? this.deps.ownSystemLocked : this.machine.dryRun,
      state: this.decision.state,
      proxyOk: this.decision.proxy ? this.proxyOk : null,
      ...(scope ? { scope } : {}),
    };
  }

  onChange(listener: (view: RestrictionView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** At app start. On another OS there is nothing to run: the status is still reported. */
  async start(): Promise<void> {
    if (this.deps.platform === 'other') return;
    this.stopped = false;
    await this.recoverOwnProxy();
    if (this.stopped) return;
    await this.evaluate();
    if (this.stopped) return;
    this.cancel.push(this.deps.scheduler.every(EVALUATE_MS, () => void this.evaluate()));
    this.cancel.push(this.deps.scheduler.every(GUARD_MS, () => void this.guardTick()));
  }

  async stop(): Promise<void> {
    this.stopped = true;
    for (const c of this.cancel) c();
    this.cancel = [];
    // A check under way could start the filter again after this: wait for it first.
    await this.evaluating;
    // Own laptop: the previous proxy settings come back before the filter stops.
    await this.turnOffOwn();
    await this.stopProxy();
  }

  /**
   * The agent is quitting. On an own laptop during a work session the owner is told
   * (AGENT_CLOSED; returns true then); the report is sent before stop() puts the proxy
   * settings back.
   */
  quitting(): boolean {
    const d = this.decision;
    if (d.scope !== 'OWN' || !this.working || (!d.log && !d.block)) return false;
    this.deps.outbox.addTamper('AGENT_CLOSED', 'The agent was quit during a work session');
    this.deps.ownProxy?.markClosedReported();
    return true;
  }

  /** The computer's proxy settings may point at the filter (own laptop): stop() puts them back. */
  ownSettingsInUse(): boolean {
    return this.deps.ownProxy?.active ?? false;
  }

  /** A work session started (true) or ended, paused or was signed out (false). */
  setWorking(on: boolean): void {
    if (this.working === on) return;
    this.working = on;
    if (on) this.nextOwnTry = 0;
    else this.notSetReported = false;
    this.updateDecision();
    // The website filter reads the decision on every connection; apps follow at the next check.
    if (this.deps.platform !== 'other') void this.evaluate();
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
    if (this.deps.platform !== 'other') void this.evaluate();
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
      this.ownOnScreen = await this.checkOwnOnScreen();
      this.updateDecision();
      // Own laptop: the computer's proxy points at the filter only while the filter listens.
      if (!this.decision.systemProxy) await this.turnOffOwn();
      await this.runProxy();
      if (this.decision.systemProxy) await this.turnOnOwn();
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
      working: this.working && this.ownOnScreen,
      ownSystemLocked: this.deps.ownSystemLocked,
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
    if (
      before.state !== after.state ||
      before.filterOn !== after.filterOn ||
      before.scope !== after.scope
    ) {
      this.log('restricted mode', {
        state: after.state,
        filter: after.filterOn,
        scope: after.scope,
      });
      for (const l of this.listeners) l(after);
    }
  }

  /** Own laptop on a Mac: is the employee's account on screen? (Elsewhere, and on a company
   *  MacBook, where the root helper handles it: always true.) */
  private async checkOwnOnScreen(): Promise<boolean> {
    const os = this.deps.os;
    const company =
      this.machine.companySetup &&
      this.machine.user !== null &&
      this.machine.user === this.deps.agentUser;
    if (this.deps.platform !== 'macos' || !os || company) return true;
    try {
      const user = await os.consoleUser();
      return user === null || user === this.deps.agentUser;
    } catch {
      return true;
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
    const own = this.deps.ownProxy;
    // Own laptop: while the computer's proxy still points here (putting it back failed and is
    // tried again at the next check), the filter keeps running. The decision then neither logs
    // nor blocks, so it lets everything through and the laptop keeps its internet.
    if (!this.decision.proxy && !own?.active) {
      await this.stopProxy();
      return;
    }
    if (this.proxy && this.proxyPort !== this.machine.port) await this.stopProxy();
    if (!this.proxy) {
      this.proxyPort = this.machine.port;
      this.proxy = this.deps.createProxy(this.machine.port, { allow: (h) => this.judgeSite(h) });
    }
    if (!this.proxy.listening) await this.startProxy(this.proxy);
    // Not listening (port taken, error): an own laptop's proxy must not point at it.
    if (!this.proxy.listening && own?.active) await this.turnOffOwn();
  }

  private async startProxy(proxy: FilterProxy): Promise<void> {
    const now = this.deps.now().getTime();
    if (now - this.lastPortTry < PORT_RETRY_MS && this.lastPortTry !== 0) return;
    this.lastPortTry = now;
    const result: ProxyStart = await proxy.start();
    if (result === 'listening') {
      this.portTakenReported = false;
      this.lastPortTry = 0;
      return;
    }
    // Another program answers on our port: the computer's traffic goes to it instead.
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

  // --- own laptop: the computer's proxy settings (Phase 10b) ------------------------------

  /** At start: settings left by an agent that stopped during a session are put back. */
  private async recoverOwnProxy(): Promise<void> {
    const own = this.deps.ownProxy;
    if (!own) return;
    try {
      const closedAt = await own.recover();
      if (closedAt) {
        // The event time is kept within the report queue's window; the text has the real one.
        this.deps.outbox.addTamper(
          'AGENT_CLOSED',
          `The agent stopped unexpectedly during a work session (last seen ${istText(closedAt)})`,
          closedAt,
        );
      }
    } catch (err) {
      this.log('proxy recovery failed', { name: (err as Error | undefined)?.name });
    }
  }

  private async turnOnOwn(): Promise<void> {
    const own = this.deps.ownProxy;
    if (!own || own.applied || !this.proxy?.listening) return;
    const now = this.deps.now().getTime();
    if (now < this.nextOwnTry) return;
    try {
      await own.turnOn(this.machine.port);
      this.nextOwnTry = 0;
      this.reapplyPending = false;
      this.watch.reset(now);
      this.log('own laptop proxy set');
    } catch (err) {
      this.nextOwnTry = now + OWN_SET_RETRY_MS;
      this.watch.reset(now);
      this.log('own laptop proxy could not be set', {
        name: (err as Error | undefined)?.name,
        refused: err instanceof ProxyRefusedError,
      });
      if (!this.notSetReported) {
        this.notSetReported = true;
        this.deps.outbox.addTamper('PROXY_NOT_SET');
      }
    }
  }

  private async turnOffOwn(): Promise<void> {
    const own = this.deps.ownProxy;
    if (!own?.active) return;
    try {
      await own.turnOff();
      this.log('own laptop proxy put back');
    } catch (err) {
      // Tried again at the next check; a crash or quit leaves it to the helper or watchdog.
      this.log('own laptop proxy could not be put back', {
        name: (err as Error | undefined)?.name,
      });
    }
  }

  private async checkOwnProxy(now: number): Promise<void> {
    this.wasOnScreen = false;
    const own = this.deps.ownProxy;
    if (!this.decision.systemProxy || !own?.applied) {
      // Wanted but not set (refused, port taken): the filter is not used.
      this.proxyOk = this.decision.systemProxy ? false : null;
      this.reapplyPending = false;
      this.watch.reset(now);
      return;
    }
    await own.alive();
    const inUse = await own.inUse();
    if (inUse === null) {
      this.proxyOk = null;
      return;
    }
    this.proxyOk = inUse && (this.proxy?.listening ?? false);
    if (inUse) this.reapplyPending = false;
    if (!this.decision.watchTamper) {
      this.watch.reset(now);
      return;
    }
    // Reported once per change; setting it again is tried at every check until it works.
    if (this.watch.observe(inUse, now)) {
      this.deps.outbox.addTamper('PROXY_CHANGED');
      this.reapplyPending = true;
    }
    if (!this.reapplyPending) return;
    try {
      await own.reapply();
      this.reapplyPending = false;
    } catch (err) {
      this.log('own laptop proxy could not be set again', {
        name: (err as Error | undefined)?.name,
      });
    }
  }

  private async checkProxySettings(): Promise<void> {
    const os = this.deps.os;
    const now = this.deps.now().getTime();
    if (this.decision.scope === 'OWN') {
      await this.checkOwnProxy(now);
      return;
    }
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
    const source = this.deps.apps;
    if (!source || this.guarding || this.stopped) return;
    const rulesNow = (): GuardRules => {
      const d = this.decision;
      // Own laptop, development build: apps are compared and logged, never closed.
      const block = d.block && !(d.scope === 'OWN' && this.deps.ownSystemLocked);
      return {
        log: d.log,
        block,
        apps: this.appSet,
        windowsApps: this.cache.policy?.windowsApps ?? [],
      };
    };
    const now = this.deps.now().getTime();
    if (!rulesNow().log && !rulesNow().block) {
      this.guard.tick([], rulesNow(), now);
      return;
    }
    this.guarding = true;
    try {
      const apps = await source.list(now);
      // Read the rules again: the work session may have ended while the list was read.
      for (const action of this.guard.tick(apps, rulesNow(), now)) {
        switch (action.type) {
          case 'attempt':
            this.deps.outbox.countAttempt({
              kind: this.deps.platform === 'windows' ? 'WIN_APP' : 'APP',
              value: action.value,
              label: action.label,
              ...(action.publisher ? { publisher: action.publisher } : {}),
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
            // Never while nothing is blocked any more (the session ended during the check).
            if (rulesNow().block) await source.close(action.pids, action.signal);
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "9 Dec 18:05 IST", in plain ASCII (the owner reads it in the alert). */
export function istText(at: Date): string {
  const ist = new Date(at.getTime() + 330 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()] ?? ''} ${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())} IST`;
}
