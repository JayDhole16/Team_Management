import {
  isExeName,
  OUTSIDE_APPLICATIONS_SUFFIX,
  samePublisher,
  type WindowsAppRule,
} from '@lk/shared';

/**
 * One running app (all its processes). macOS: an .app bundle with what its Info.plist says.
 * Windows: one program file (every process started from it), with its signer.
 */
export interface GuardApp {
  /** macOS: the outermost .app folder. Windows: the program's full path. */
  bundlePath: string;
  pids: number[];
  /** macOS: CFBundleIdentifier, or null when it has none. Windows: the lowercase file name. */
  bundleId: string | null;
  /** Windows: who signed the program (null: not signed, or the signature is not valid). */
  publisher?: string | null;
  /** LSBackgroundOnly: never shows a window or a Dock icon. */
  backgroundOnly: boolean;
  /** Its main program was started with its own proxy switches (Chrome --no-proxy-server …). */
  proxyFlags?: boolean;
  /** Its Info.plist (macOS) or signature (Windows) could not be read this time: nothing is
   *  decided about it until it can. */
  infoUnknown?: boolean;
}

export type AppVerdict =
  | { kind: 'essential' }
  | { kind: 'listed' }
  | { kind: 'ignored' }
  | { kind: 'not-listed'; value: string; label: string; publisher?: string }
  /** An allowed app that was told to skip the Mac's proxy settings: closed like an unlisted one,
   *  reported as tampering instead of counted. */
  | { kind: 'own-proxy'; label: string };

/** macOS itself: Finder, Dock, the login window, menu bar, Control Center … (not /usr/local). */
const SYSTEM_PREFIXES = [
  '/System/Library/',
  '/usr/bin/',
  '/usr/sbin/',
  '/usr/libexec/',
  '/usr/lib/',
  '/Library/Apple/',
];
const SYSTEM_SETTINGS = [
  '/System/Applications/System Settings.app',
  '/System/Applications/System Preferences.app',
];
/**
 * Folders a standard user cannot write to. Allowed apps must run from one of these, so a copy
 * with a borrowed bundle id in the home folder never counts as allowed. Not "/System/" as a
 * whole: /System/Volumes/Data/Users/… is the home folder by another path. Safari runs from the
 * read-only Cryptexes volume.
 */
const ADMIN_LOCATIONS = [
  '/Applications/',
  '/System/Applications/',
  '/System/Library/',
  '/System/Cryptexes/',
  '/System/Volumes/Preboot/Cryptexes/',
];

const VALUE_RE = /^[A-Za-z0-9_.:[\]-]{1,255}$/;
const LABEL_MAX = 100;

/** "Spotify" from "/Applications/Spotify.app". */
export function appName(bundlePath: string): string {
  const name = bundlePath.slice(bundlePath.lastIndexOf('/') + 1).replace(/\.app$/i, '');
  return name || 'App';
}

/** A value the server accepts: the bundle id, or "name:…" for an app without one (never a
 *  valid bundle id, so the owner's page does not offer to allow it). */
function attemptValue(app: GuardApp): string {
  if (app.bundleId && VALUE_RE.test(app.bundleId)) return app.bundleId;
  const cleaned = appName(app.bundlePath)
    .replace(/[^A-Za-z0-9_.-]+/g, '-')
    .slice(0, 200);
  return `name:${cleaned || 'unknown'}`;
}

/**
 * Whether one app may run (PRD A-6). Always allowed: macOS itself, System Settings and the
 * agent. Apps inside an allowed app's bundle run as that app (its outermost bundle). Otherwise
 * the bundle id must be on the list AND the app must be in /Applications or a system folder.
 */
export function appVerdict(
  app: GuardApp,
  listed: ReadonlySet<string>,
  agentBundle: string | null,
): AppVerdict {
  const path = app.bundlePath;
  if (SYSTEM_PREFIXES.some((p) => path.startsWith(p))) return { kind: 'essential' };
  if (SYSTEM_SETTINGS.includes(path)) return { kind: 'essential' };
  if (agentBundle !== null && path === agentBundle) return { kind: 'essential' };
  const adminLocation = ADMIN_LOCATIONS.some((p) => path.startsWith(p));
  const name = appName(path);
  if (adminLocation && app.backgroundOnly) return { kind: 'ignored' };
  if (adminLocation && app.bundleId !== null && listed.has(app.bundleId)) {
    return app.proxyFlags
      ? { kind: 'own-proxy', label: name.slice(0, LABEL_MAX) }
      : { kind: 'listed' };
  }
  return {
    kind: 'not-listed',
    value: attemptValue(app),
    label: adminLocation
      ? name.slice(0, LABEL_MAX)
      : `${name.slice(0, LABEL_MAX - OUTSIDE_APPLICATIONS_SUFFIX.length)}${OUTSIDE_APPLICATIONS_SUFFIX}`,
  };
}

/**
 * Folders inside the Windows folder that a standard user can write to: a program copied there
 * is not part of Windows (it is checked like any other).
 */
const WIN_USER_WRITABLE = [
  ['temp'],
  ['tasks'],
  ['tracing'],
  ['debug'],
  ['registration'],
  ['pla'],
  ['system32', 'tasks'],
  ['system32', 'tasks_migrated'],
  ['system32', 'spool'],
  ['system32', 'fxstmp'],
  ['system32', 'com'],
  ['system32', 'microsoft', 'crypto'],
  ['syswow64', 'tasks'],
  ['syswow64', 'fxstmp'],
  ['syswow64', 'com'],
].map((parts) => `${parts.join('\\')}\\`);

/**
 * Windows (Phase 10b): always allowed are programs in the Windows folder (Explorer, Settings,
 * Task Manager, system dialogs; not its folders a standard user can write to) and the agent.
 * Otherwise the file name must be on the list and, when the entry names a publisher, the
 * program must carry a valid signature by it (a renamed copy of another program fails that
 * check).
 */
export function winAppVerdict(
  app: GuardApp,
  rules: readonly WindowsAppRule[],
  agentExe: string | null,
  systemRoot: string,
): AppVerdict {
  const lower = app.bundlePath.toLowerCase();
  const root = `${systemRoot.toLowerCase().replace(/[\\/]+$/, '')}\\`;
  if (
    systemRoot !== '' &&
    lower.startsWith(root) &&
    !WIN_USER_WRITABLE.some((dir) => lower.startsWith(root + dir))
  ) {
    return { kind: 'essential' };
  }
  if (agentExe !== null && lower === agentExe.toLowerCase()) return { kind: 'essential' };
  const file = app.bundlePath.slice(app.bundlePath.search(/[^\\/]*$/));
  const name = file.toLowerCase();
  const listed = rules.some(
    (r) =>
      r.name === name &&
      (r.publisher === null ||
        (app.publisher !== null &&
          app.publisher !== undefined &&
          samePublisher(r.publisher, app.publisher))),
  );
  const label = (file.replace(/\.exe$/i, '') || 'Program').slice(0, LABEL_MAX);
  if (listed) return app.proxyFlags ? { kind: 'own-proxy', label } : { kind: 'listed' };
  return {
    kind: 'not-listed',
    value: attemptExeName(name),
    label,
    ...(app.publisher ? { publisher: app.publisher.slice(0, 200) } : {}),
  };
}

/** A program name the server accepts (lowercase letters, digits, a few marks, ".exe"). */
export function attemptExeName(name: string): string {
  if (isExeName(name)) return name;
  const stem = name
    .toLowerCase()
    .replace(/\.exe$/, '')
    .replace(/[^a-z0-9 _.()+-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 100);
  return `${stem || 'program'}.exe`;
}

export interface GuardRules {
  log: boolean;
  block: boolean;
  /** Enabled bundle ids (macOS). */
  apps: ReadonlySet<string>;
  /** Enabled Windows programs. */
  windowsApps: readonly WindowsAppRule[];
}

/** Which verdict function runs on this computer. */
export type AppJudge = (app: GuardApp, rules: GuardRules) => AppVerdict;

export const macJudge =
  (agentBundle: string | null): AppJudge =>
  (app, rules) =>
    appVerdict(app, rules.apps, agentBundle);

export const winJudge =
  (agentExe: string | null, systemRoot: string): AppJudge =>
  (app, rules) =>
    winAppVerdict(app, rules.windowsApps, agentExe, systemRoot);

export type CloseReason = 'not-listed' | 'own-proxy';

export type GuardAction =
  /** Count one launch of an app that is not on the list. */
  | { type: 'attempt'; value: string; label: string; publisher?: string; blocked: boolean }
  /** An allowed app started with its own proxy settings: report it (once per launch). */
  | { type: 'own-proxy'; label: string }
  /** Tell the employee it will close (seconds). */
  | { type: 'warn'; label: string; seconds: number; reason: CloseReason }
  | { type: 'signal'; pids: number[]; signal: 'SIGTERM' | 'SIGKILL'; label: string }
  /** Still running after SIGKILL: report APP_NOT_CLOSED (once per launch). */
  | { type: 'not-closed'; label: string };

export interface GuardTiming {
  graceMs: number;
  /** A disallowed app opened again soon after it was closed. */
  reopenGraceMs: number;
  reopenWindowMs: number;
  /** Between SIGTERM and SIGKILL, and before calling it "not closed". */
  killAfterMs: number;
  /** After "not closed": try again this often, without new alerts. */
  retryMs: number;
}

export const DEFAULT_TIMING: GuardTiming = {
  graceMs: 30_000,
  reopenGraceMs: 5_000,
  reopenWindowMs: 10 * 60_000,
  killAfterMs: 5_000,
  retryMs: 60_000,
};

type Phase = 'logged' | 'grace' | 'term' | 'kill' | 'failed';

interface Tracked {
  reason: CloseReason;
  phase: Phase;
  due: number;
  value: string;
  label: string;
  publisher?: string;
  blockedCounted: boolean;
}

/**
 * Closing disallowed apps, as a pure state machine (PRD A-6): it is given what runs now and
 * returns what to do; the controller runs the commands. Warn, wait 30 s (5 s when reopened
 * within 10 minutes), SIGTERM, SIGKILL 5 s later, and report an app that still runs. In log-only
 * modes apps are only counted. An app added to the list meanwhile is left alone.
 */
export class AppGuard {
  private readonly tracked = new Map<string, Tracked>();
  private readonly closedAt = new Map<string, number>();

  constructor(
    private readonly judge: AppJudge,
    private readonly timing: GuardTiming = DEFAULT_TIMING,
  ) {}

  tick(apps: readonly GuardApp[], rules: GuardRules, now: number): GuardAction[] {
    const actions: GuardAction[] = [];
    for (const [path, at] of this.closedAt) {
      if (now - at > this.timing.reopenWindowMs) this.closedAt.delete(path);
    }
    // Nothing checked (mode Off, or no work session): forget what was under way. Not recorded
    // as closed, so after a break an app gets the full warning time again.
    if (!rules.log && !rules.block) {
      this.tracked.clear();
      return actions;
    }
    const running = new Map(apps.map((a) => [a.bundlePath, a]));
    // Closed (by the guard or the employee): remember it for the shorter grace on reopen.
    for (const [path, t] of this.tracked) {
      if (running.has(path)) continue;
      if (t.phase !== 'logged') this.closedAt.set(path, now);
      this.tracked.delete(path);
    }

    for (const app of apps) {
      // No answer from its Info.plist (macOS) or signature check (Windows) this time: keep
      // whatever was under way, decide later.
      if (app.infoUnknown) continue;
      const verdict = this.judge(app, rules);
      const path = app.bundlePath;
      if (verdict.kind !== 'not-listed' && verdict.kind !== 'own-proxy') {
        this.tracked.delete(path);
        continue;
      }
      let t = this.tracked.get(path);
      if (t && t.reason !== verdict.kind) t = undefined; // e.g. reopened the normal way
      if (!t) {
        t = {
          reason: verdict.kind,
          phase: 'logged',
          due: now,
          value: verdict.kind === 'not-listed' ? verdict.value : '',
          label: verdict.label,
          ...(verdict.kind === 'not-listed' && verdict.publisher
            ? { publisher: verdict.publisher }
            : {}),
          blockedCounted: false,
        };
        this.tracked.set(path, t);
        if (t.reason === 'own-proxy') actions.push({ type: 'own-proxy', label: t.label });
        else if (!rules.block) actions.push(attemptOf(t, false));
      }
      if (!rules.block) {
        t.phase = 'logged';
        continue;
      }
      if (t.phase === 'logged') {
        // Newly seen, or log-only became blocking: start the warning.
        const recent = this.closedAt.has(path);
        const grace = recent ? this.timing.reopenGraceMs : this.timing.graceMs;
        t.phase = 'grace';
        t.due = now + grace;
        if (!t.blockedCounted && t.reason === 'not-listed') {
          t.blockedCounted = true;
          actions.push(attemptOf(t, true));
        }
        actions.push({
          type: 'warn',
          label: t.label,
          seconds: Math.round(grace / 1000),
          reason: t.reason,
        });
        continue;
      }
      if (now < t.due) continue;
      switch (t.phase) {
        case 'grace':
          actions.push({ type: 'signal', pids: app.pids, signal: 'SIGTERM', label: t.label });
          t.phase = 'term';
          t.due = now + this.timing.killAfterMs;
          break;
        case 'term':
          actions.push({ type: 'signal', pids: app.pids, signal: 'SIGKILL', label: t.label });
          t.phase = 'kill';
          t.due = now + this.timing.killAfterMs;
          break;
        case 'kill':
          actions.push({ type: 'not-closed', label: t.label });
          t.phase = 'failed';
          t.due = now + this.timing.retryMs;
          break;
        case 'failed':
          actions.push({ type: 'signal', pids: app.pids, signal: 'SIGKILL', label: t.label });
          t.due = now + this.timing.retryMs;
          break;
      }
    }
    return actions;
  }
}

function attemptOf(t: Tracked, blocked: boolean): GuardAction {
  return {
    type: 'attempt',
    value: t.value,
    label: t.label,
    ...(t.publisher ? { publisher: t.publisher } : {}),
    blocked,
  };
}
