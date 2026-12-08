import { appVerdict, type GuardApp } from './app-guard';
import type { EnforcementOs } from './os';

/**
 * The running apps the guard checks, and how to close one (agent rule: OS calls behind an
 * interface with a fake for tests). macOS: .app bundles from `ps`. Windows: programs with a
 * window, from the helper.
 */
export interface AppSource {
  /** Apps running now for this account. One whose details are not known yet (Info.plist or
   *  signature not read) has `infoUnknown`, so nothing is decided about it this time. */
  list(now: number): Promise<GuardApp[]>;
  /** SIGTERM: ask it to close. SIGKILL: end it. Never this agent or system processes. */
  close(pids: readonly number[], signal: 'SIGTERM' | 'SIGKILL'): Promise<void>;
}

/** Info.plist answers are read again after this long. */
const BUNDLE_INFO_TTL_MS = 10 * 60_000;

/** macOS: the Phase 10 app list (ps and plutil), unchanged. */
export class MacAppSource implements AppSource {
  private readonly bundleInfo = new Map<
    string,
    { at: number; bundleId: string | null; backgroundOnly: boolean }
  >();

  constructor(
    private readonly os: EnforcementOs,
    private readonly agentBundle: string | null,
  ) {}

  async list(now: number): Promise<GuardApp[]> {
    const byBundle = new Map<string, { pids: number[]; proxyFlags: boolean }>();
    for (const p of await this.os.appProcesses()) {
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
      if (appVerdict(bare, new Set(), this.agentBundle).kind === 'essential') {
        apps.push(bare);
        continue;
      }
      let info = this.bundleInfo.get(bundlePath);
      if (!info || now - info.at >= BUNDLE_INFO_TTL_MS) {
        try {
          info = { at: now, ...(await this.os.bundleInfo(bundlePath)) };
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

  close(pids: readonly number[], signal: 'SIGTERM' | 'SIGKILL'): Promise<void> {
    for (const pid of pids) this.os.signal(pid, signal);
    return Promise.resolve();
  }
}

/** For tests: the apps are set by the test; closing records the call and removes the app. */
export interface FakeAppSource extends AppSource {
  apps: GuardApp[];
  closed: { pids: number[]; signal: string }[];
  /** Apps (by path) that ignore being closed. */
  stubborn: Set<string>;
  fails: boolean;
}

export function createFakeAppSource(apps: GuardApp[] = []): FakeAppSource {
  const fake: FakeAppSource = {
    apps,
    closed: [],
    stubborn: new Set(),
    fails: false,
    list: async () => {
      if (fake.fails) throw new Error('no answer');
      return fake.apps.map((a) => ({ ...a }));
    },
    close: async (pids, signal) => {
      fake.closed.push({ pids: [...pids], signal });
      fake.apps = fake.apps.filter(
        (a) => fake.stubborn.has(a.bundlePath) || !a.pids.some((p) => pids.includes(p)),
      );
    },
  };
  return fake;
}
