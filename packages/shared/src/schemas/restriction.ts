import { z } from 'zod';
import { DateOnlySchema, IdSchema, safeText } from './common';

// The WHATWG URL class exists in browsers and in Node; this package compiles with the ES library
// only, so declare just the part used here.
declare const URL: new (input: string) => { readonly hostname: string };

/**
 * Restricted mode (PRD A-6, A-7, ARCHITECTURE section 9, Phases 10 and 10b). Nothing is ever
 * restricted outside a work session (CLAUDE.md rule 5).
 *
 * Company MacBook (Phase 10), blocking only when ALL are true:
 * - the agent runs on macOS,
 * - the one-time admin setup marked this Mac (a root-owned marker naming the employee's
 *   macOS account) and that account is the one logged in,
 * - the owner's mode is ENFORCE,
 * - the Mac is not in log-only (dry-run).
 *
 * Own laptop (Phase 10b, decided 2026-12-08: every employee, Windows or a Mac without the
 * company setup), blocking only when ALL are true:
 * - the owner's mode AND the "own laptops" switch are both ENFORCE (`effectiveOwnMode`),
 * - the employee accepted the current consent,
 * - a work session is running.
 * The agent sets the laptop's proxy itself and always puts it back (never left without internet).
 */

/** The owner's mode (company MacBooks, and the ceiling for own laptops). LEARN only records. */
export const RestrictionModeSchema = z.enum(['OFF', 'LEARN', 'ENFORCE']);
export type RestrictionMode = z.infer<typeof RestrictionModeSchema>;

export const RESTRICTION_MODE_LABELS: Record<RestrictionMode, string> = {
  OFF: 'Off',
  LEARN: 'Learn (log only)',
  ENFORCE: 'On (block)',
};

/**
 * Own laptops (Phase 10b): OFF, LEARN ("Log only") or ENFORCE. What applies is the stricter of
 * this and the owner's main mode, so the main Off switches everything off.
 */
export const OWN_MODE_LABELS: Record<RestrictionMode, string> = {
  OFF: 'Off',
  LEARN: 'Log only',
  ENFORCE: 'On (block)',
};

const MODE_RANK: Record<RestrictionMode, number> = { OFF: 0, LEARN: 1, ENFORCE: 2 };

/** What applies on an own laptop: the stricter (lower) of the main mode and the own switch. */
export function effectiveOwnMode(main: RestrictionMode, own: RestrictionMode): RestrictionMode {
  return MODE_RANK[main] <= MODE_RANK[own] ? main : own;
}

/** APP: macOS bundle id. DOMAIN: website. WIN_APP: Windows program file name (Phase 10b). */
export const AllowlistKindSchema = z.enum(['APP', 'DOMAIN', 'WIN_APP']);
export type AllowlistKind = z.infer<typeof AllowlistKindSchema>;

/** The agent's local proxy port when the setup script is run without `--port`. */
export const DEFAULT_PROXY_PORT = 28100;

/** Blocked and would-be-blocked attempts are kept this long. */
export const BLOCKED_ATTEMPT_RETENTION_DAYS = 90;

// --- Bundle ids and domains ---

/** macOS bundle id, e.g. com.microsoft.VSCode (find it with `osascript -e 'id of app "…"'`). */
const BUNDLE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+$/;
export const isBundleId = (value: string): boolean =>
  value.length <= 255 && BUNDLE_ID_RE.test(value);

/** Windows program file name, lowercase, e.g. code.exe (Task Manager > Details). */
const EXE_RE = /^[a-z0-9][a-z0-9 _.()+-]{0,115}\.exe$/;
export const isExeName = (value: string): boolean => EXE_RE.test(value);

/** "C:\\Program Files\\Docker\\Docker Desktop.exe" or "Code.exe" -> "docker desktop.exe" / "code.exe". */
export function normalizeExeName(input: string): string | null {
  const last =
    input
      .trim()
      .replace(/^"+|"+$/g, '')
      .split(/[\\/]/)
      .pop() ?? '';
  const name = last.trim().toLowerCase();
  return isExeName(name) ? name : null;
}

/** Who signed a Windows program (the certificate's name, e.g. "Microsoft Corporation"). */
export const PublisherSchema = safeText(1, 200).transform((v) => v.replace(/\s+/g, ' '));

/** Publishers are compared ignoring case and repeated spaces. */
export const samePublisher = (a: string, b: string): boolean =>
  a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

/** The agent adds this to the name of an app that runs from outside /Applications. */
export const OUTSIDE_APPLICATIONS_SUFFIX = ' (outside Applications)';

/**
 * Whether adding a reported app to the list would let it run: it needs a real bundle id (an app
 * without one is reported as "name:…") and must run from /Applications. Websites always can.
 */
export function attemptAllowable(a: {
  kind: AllowlistKind;
  value: string;
  label: string | null;
}): boolean {
  if (a.kind === 'DOMAIN') return true;
  if (a.kind === 'WIN_APP') return isExeName(a.value);
  return isBundleId(a.value) && !(a.label ?? '').endsWith(OUTSIDE_APPLICATIONS_SUFFIX);
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
/** An IP address (v4, or v6 with or without brackets) instead of a name. */
export const isIpLiteral = (host: string): boolean =>
  IPV4_RE.test(host) || host.includes(':') || host.startsWith('[');

/** One DNS label. Underscores appear in some real host names (CDNs), so they are accepted. */
const LABEL_RE = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/;
const ASCII_HOST_RE = /^[a-z0-9_.-]+$/;
const ASCII_ONLY_RE = /^\p{ASCII}*$/u;

/**
 * Lowercase ASCII host for matching: trailing dot dropped, international names turned into
 * punycode (`new URL` does that the same way in the browser and in Node). Null when it is not a
 * valid name. IP addresses are returned as they are (lowercased).
 */
export function normalizeHost(input: string): string | null {
  let host = input.trim().toLowerCase();
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (host === '' || host.length > 253) return null;
  if (isIpLiteral(host)) return host;
  const ascii = ASCII_ONLY_RE.test(host);
  if (ascii && !ASCII_HOST_RE.test(host)) return null;
  let parsed: string;
  try {
    parsed = new URL(`http://${host}/`).hostname;
  } catch {
    return null;
  }
  // A plain-ASCII name the URL parser rewrites is ambiguous ("0x7f.1" becomes 127.0.0.1).
  if (ascii && parsed !== host) return null;
  if (isIpLiteral(parsed)) return null;
  if (!parsed.split('.').every((l) => LABEL_RE.test(l))) return null;
  return parsed;
}

/**
 * Turns what the owner typed ("https://GitHub.com/foo", "*.github.com", "github.com:443") into a
 * domain entry ("github.com"). Null when it is not a domain with at least two labels, or is an
 * IP address. An entry also allows its subdomains.
 */
export function normalizeDomain(input: string): string | null {
  let value = input.trim().toLowerCase();
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split(/[/?#]/, 1)[0] ?? '';
  const at = value.lastIndexOf('@');
  if (at >= 0) value = value.slice(at + 1);
  value = value.replace(/^\*\./, '').replace(/^\.+/, '');
  value = value.replace(/:\d{1,5}$/, '');
  if (value === '' || isIpLiteral(value)) return null;
  const host = normalizeHost(value);
  if (!host || !host.includes('.')) return null;
  // The last label must not be all digits (that would be a mistyped IP address).
  const tld = host.slice(host.lastIndexOf('.') + 1);
  if (/^\d+$/.test(tld)) return null;
  return host;
}

/** `github.com` matches github.com and api.github.com, never evilgithub.com. */
export const hostMatchesDomain = (host: string, domain: string): boolean =>
  host === domain || host.endsWith(`.${domain}`);

/** Calendar day in Asia/Kolkata (fixed +05:30) as YYYY-MM-DD. */
export function istDate(at: Date): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

// --- Owner API ---

export const AllowlistEntrySchema = z.object({
  id: IdSchema,
  kind: AllowlistKindSchema,
  /** APP: bundle id. DOMAIN: lowercase domain (also allows its subdomains). WIN_APP: program
   *  file name, lowercase. */
  value: z.string(),
  label: z.string(),
  /** WIN_APP only: the program must be signed by this publisher (null: any). */
  publisher: z.string().nullable(),
  enabled: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type AllowlistEntry = z.infer<typeof AllowlistEntrySchema>;

export const CreateAllowlistEntryBodySchema = z
  .object({
    kind: AllowlistKindSchema,
    value: z.string().trim().min(1).max(300),
    label: safeText(1, 80),
    /** WIN_APP only. */
    publisher: PublisherSchema.optional(),
  })
  .strict()
  .transform((body, ctx) => {
    if (body.publisher !== undefined && body.kind !== 'WIN_APP') {
      ctx.issues.push({
        code: 'custom',
        input: body.publisher,
        path: ['publisher'],
        message: 'Only Windows apps have a publisher',
      });
      return z.NEVER;
    }
    if (body.kind === 'WIN_APP') {
      const name = normalizeExeName(body.value);
      if (!name) {
        ctx.issues.push({
          code: 'custom',
          input: body.value,
          path: ['value'],
          message: 'Enter the program file name, e.g. Code.exe',
        });
        return z.NEVER;
      }
      return { ...body, value: name };
    }
    if (body.kind === 'APP') {
      if (!isBundleId(body.value)) {
        ctx.issues.push({
          code: 'custom',
          input: body.value,
          path: ['value'],
          message: 'Enter the app id, e.g. com.microsoft.VSCode',
        });
        return z.NEVER;
      }
      return body;
    }
    const domain = normalizeDomain(body.value);
    if (!domain) {
      ctx.issues.push({
        code: 'custom',
        input: body.value,
        path: ['value'],
        message: 'Enter a website name, e.g. github.com',
      });
      return z.NEVER;
    }
    return { ...body, value: domain };
  });
export type CreateAllowlistEntryBody = z.infer<typeof CreateAllowlistEntryBodySchema>;

export const PatchAllowlistEntryBodySchema = z
  .object({
    label: safeText(1, 80).optional(),
    enabled: z.boolean().optional(),
    /** WIN_APP only; null removes the publisher check. */
    publisher: PublisherSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (b) => b.label !== undefined || b.enabled !== undefined || b.publisher !== undefined,
    'Nothing to update',
  );
export type PatchAllowlistEntryBody = z.infer<typeof PatchAllowlistEntryBodySchema>;

export const RestrictionPatchBodySchema = z
  .object({
    mode: RestrictionModeSchema.optional(),
    /** Own laptops (Phase 10b). */
    ownMode: RestrictionModeSchema.optional(),
  })
  .strict()
  .refine((b) => b.mode !== undefined || b.ownMode !== undefined, 'Nothing to update');
export type RestrictionPatchBody = z.infer<typeof RestrictionPatchBodySchema>;

/** Which kind of restriction runs on a computer. */
export const RestrictionScopeSchema = z.enum(['COMPANY', 'OWN']);
export type RestrictionScope = z.infer<typeof RestrictionScopeSchema>;

export const RESTRICTION_SCOPE_LABELS: Record<RestrictionScope, string> = {
  COMPANY: 'company MacBook',
  OWN: 'own laptop',
};

/** What the agent reports about itself (shown to the owner, never trusted for access). */
export const RestrictionStateSchema = z.enum([
  /** Nothing to run here: another OS, or (company Mac) no admin setup / another account. */
  'NOT_APPLICABLE',
  /** No rules from the server yet (never signed in here). */
  'WAITING',
  'OFF',
  'LEARN',
  /** The owner's mode is On, but this computer runs log-only (a Mac set up without --enforce,
   *  or a development agent that never touches the system). */
  'DRY_RUN',
  'ENFORCING',
  /**
   * Learn or On, but no work session is running (before Start day, on a break, after End day,
   * or signed out): nothing is restricted or counted (decided 2026-12-08).
   */
  'PAUSED',
]);
export type RestrictionState = z.infer<typeof RestrictionStateSchema>;

export const RESTRICTION_STATE_LABELS: Record<RestrictionState, string> = {
  NOT_APPLICABLE: 'Not used on this computer',
  WAITING: 'Waiting for the rules',
  OFF: 'Off',
  LEARN: 'Log only (learn mode)',
  DRY_RUN: 'Log only (this computer is set up as dry-run)',
  ENFORCING: 'On (blocking)',
  PAUSED: 'Paused (not in a work session)',
};

export const RestrictionDeviceSummarySchema = z.object({
  /** Signed-in agents of active COMPANY_MACBOOK employees. */
  total: z.number().int().min(0),
  enforcing: z.number().int().min(0),
  /** LEARN, DRY_RUN, OFF or WAITING. */
  logOnly: z.number().int().min(0),
  /** PAUSED: set up, but the employee is not in a work session right now. */
  paused: z.number().int().min(0),
  /** NOT_APPLICABLE: not set up, another computer or another account (device mismatch). */
  notSetUp: z.number().int().min(0),
  /** The agent has not reported yet (an older agent, or it has not started since). */
  unknown: z.number().int().min(0),
});
export type RestrictionDeviceSummary = z.infer<typeof RestrictionDeviceSummarySchema>;

/** Signed-in agents on employees' own laptops (Phase 10b), by what they last reported. */
export const OwnLaptopSummarySchema = z.object({
  total: z.number().int().min(0),
  enforcing: z.number().int().min(0),
  /** LEARN or DRY_RUN. */
  logOnly: z.number().int().min(0),
  paused: z.number().int().min(0),
  /** OFF, NOT_APPLICABLE or WAITING. */
  off: z.number().int().min(0),
  unknown: z.number().int().min(0),
});
export type OwnLaptopSummary = z.infer<typeof OwnLaptopSummarySchema>;

export const RestrictionSettingsSchema = z.object({
  mode: RestrictionModeSchema,
  /** Own laptops (Phase 10b). */
  ownMode: RestrictionModeSchema,
  updatedAt: z.iso.datetime(),
  entries: z.array(AllowlistEntrySchema),
  devices: RestrictionDeviceSummarySchema,
  ownDevices: OwnLaptopSummarySchema,
});
export type RestrictionSettings = z.infer<typeof RestrictionSettingsSchema>;

/** Always allowed apps, described for the owner's page (the agent applies the real rules). */
export const ALWAYS_ALLOWED_APPS_TEXT = [
  'The Leaders Key agent',
  'macOS itself (Finder, Dock, login window, menu bar, Control Center …)',
  'System Settings',
  'Helper programs inside an allowed app',
] as const;

/** Always allowed on Windows, described for the owner's page. */
export const ALWAYS_ALLOWED_WINDOWS_TEXT = [
  'The Leaders Key agent',
  'Windows itself (programs in the Windows folder: Explorer, Settings, Task Manager …)',
  'Programs without a window (background helpers)',
] as const;

/** Always allowed websites, described for the owner's page. */
export const ALWAYS_ALLOWED_SITES_TEXT = [
  'The Leaders Key server (this dashboard)',
  'The computer itself (localhost)',
] as const;

export const BlockedAttemptQuerySchema = z
  .object({
    days: z.coerce.number().int().min(1).max(BLOCKED_ATTEMPT_RETENTION_DAYS).default(7),
    employeeId: IdSchema.optional(),
  })
  .strict();
export type BlockedAttemptQuery = z.infer<typeof BlockedAttemptQuerySchema>;

export const BlockedAttemptGroupSchema = z.object({
  kind: AllowlistKindSchema,
  value: z.string(),
  /** App name as macOS or Windows shows it (apps only). */
  label: z.string().nullable(),
  /** WIN_APP: who signed the program, as the laptop reported it (null: not signed). */
  publisher: z.string().nullable(),
  /** True: it was blocked. False: it would have been (learn mode or dry-run). */
  blocked: z.boolean(),
  count: z.number().int().min(0),
  employees: z.array(z.object({ id: IdSchema, name: z.string() })),
  firstAt: z.iso.datetime(),
  lastAt: z.iso.datetime(),
  /** Already on the list and enabled. */
  allowed: z.boolean(),
});
export type BlockedAttemptGroup = z.infer<typeof BlockedAttemptGroupSchema>;

// --- Agent ---

export const WindowsAppRuleSchema = z.object({
  /** Lowercase program file name. */
  name: z.string().max(120),
  /** Null: any publisher (or none). */
  publisher: z.string().max(200).nullable(),
});
export type WindowsAppRule = z.infer<typeof WindowsAppRuleSchema>;

/**
 * What the agent enforces. Sent to every employee's agent on macOS or Windows (null for a web
 * token or another OS). Not strict, so an older agent ignores fields it does not know.
 */
export const AgentRestrictionPolicySchema = z.object({
  /** The owner's mode: a company MacBook (admin setup, this account) follows it. */
  mode: RestrictionModeSchema,
  /** What applies on an own laptop (Phase 10b): already capped by `mode`, and OFF until the
   *  employee accepted the current consent. */
  ownMode: RestrictionModeSchema.default('OFF'),
  /** Enabled bundle ids (Macs). */
  apps: z.array(z.string().max(255)).max(1000),
  /** Enabled Windows programs. */
  windowsApps: z.array(WindowsAppRuleSchema).max(1000).default([]),
  /** Enabled domains (each also allows its subdomains). */
  domains: z.array(z.string().max(253)).max(2000),
});
export type AgentRestrictionPolicy = z.infer<typeof AgentRestrictionPolicySchema>;

export const TamperKindSchema = z.enum([
  'PROXY_CHANGED',
  'PROXY_PORT_TAKEN',
  'SETUP_REMOVED',
  'APP_NOT_CLOSED',
  /** Own laptop: the agent was quit, or ended unexpectedly, during a work session. */
  'AGENT_CLOSED',
  /** Own laptop: the system proxy could not be set (e.g. macOS refused without admin). */
  'PROXY_NOT_SET',
  /** Raised by the server, not the agent. */
  'DEVICE_MISMATCH',
]);
export type TamperKind = z.infer<typeof TamperKindSchema>;

export const AgentTamperKindSchema = TamperKindSchema.exclude(['DEVICE_MISMATCH']);
export type AgentTamperKind = z.infer<typeof AgentTamperKindSchema>;

/** Short, for toasts and lock-screen pushes. */
export const TAMPER_KIND_LABELS: Record<TamperKind, string> = {
  PROXY_CHANGED: 'website blocking settings were changed',
  PROXY_PORT_TAKEN: 'another program took the website blocking port',
  SETUP_REMOVED: 'the company MacBook setup was removed',
  APP_NOT_CLOSED: 'a blocked app could not be closed',
  AGENT_CLOSED: 'the desktop agent was closed during a work session',
  PROXY_NOT_SET: 'the website filter could not be turned on',
  DEVICE_MISMATCH: 'Company MacBook setting does not match this computer',
};

export const RestrictionStatusSchema = z
  .object({
    platform: z.enum(['macos', 'windows']),
    /** Which restriction runs (an agent from before Phase 10b sends none: COMPANY). */
    scope: RestrictionScopeSchema.optional(),
    /** A valid, root-owned marker from the admin setup script was found. */
    companySetup: z.boolean(),
    /** The logged-in macOS account is the one named in the marker. */
    userListed: z.boolean(),
    /** The marker says log-only. */
    dryRun: z.boolean(),
    state: RestrictionStateSchema,
    /** The system proxy points at the agent and the agent holds the port; null when not used. */
    proxyOk: z.boolean().nullable(),
  })
  .strict();
export type RestrictionStatus = z.infer<typeof RestrictionStatusSchema>;

export const TamperEventItemSchema = z
  .object({
    /** Random id from the agent, so a retried report stores the event once. */
    localId: IdSchema,
    kind: AgentTamperKindSchema,
    at: z.iso.datetime({ offset: true }),
    detail: safeText(1, 200).optional(),
  })
  .strict();
export type TamperEventItem = z.infer<typeof TamperEventItemSchema>;

/** Bundle-id characters (apps) or host characters (websites, also IP addresses). */
const ATTEMPT_VALUE_RE = /^[A-Za-z0-9_.:[\]-]{1,255}$/;

export const BlockedAttemptItemSchema = z
  .object({
    /** Asia/Kolkata day the counter belongs to. */
    day: DateOnlySchema,
    kind: AllowlistKindSchema,
    /** APP: bundle id or "name:…". DOMAIN: host. WIN_APP: lowercase program file name. */
    value: z.string().max(255),
    label: safeText(1, 100).optional(),
    /** WIN_APP: who signed the program. */
    publisher: PublisherSchema.optional(),
    /** True: really blocked. False: would have been (learn mode or dry-run). */
    blocked: z.boolean(),
    /** Total for that day so far (the agent sends running totals, so a retry never double
     *  counts: the server keeps the larger number). */
    count: z.number().int().min(1).max(1_000_000),
    firstAt: z.iso.datetime({ offset: true }),
    lastAt: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((a) => (a.kind === 'WIN_APP' ? isExeName(a.value) : ATTEMPT_VALUE_RE.test(a.value)), {
    path: ['value'],
    message: 'Invalid value',
  })
  .refine((a) => a.publisher === undefined || a.kind === 'WIN_APP', {
    path: ['publisher'],
    message: 'Only Windows apps have a publisher',
  });
export type BlockedAttemptItem = z.infer<typeof BlockedAttemptItemSchema>;

export const RESTRICTION_REPORT_MAX_TAMPER = 20;
export const RESTRICTION_REPORT_MAX_ATTEMPTS = 200;

export const RestrictionReportBodySchema = z
  .object({
    status: RestrictionStatusSchema,
    tamper: z.array(TamperEventItemSchema).max(RESTRICTION_REPORT_MAX_TAMPER).default([]),
    attempts: z.array(BlockedAttemptItemSchema).max(RESTRICTION_REPORT_MAX_ATTEMPTS).default([]),
  })
  .strict();
export type RestrictionReportBody = z.infer<typeof RestrictionReportBodySchema>;
export type RestrictionReportInput = z.input<typeof RestrictionReportBodySchema>;

export const RestrictionReportResultSchema = z.object({ accepted: z.boolean() });
export type RestrictionReportResult = z.infer<typeof RestrictionReportResultSchema>;
