import { z } from 'zod';
import { DateOnlySchema, IdSchema, safeText } from './common';

// The WHATWG URL class exists in browsers and in Node; this package compiles with the ES library
// only, so declare just the part used here.
declare const URL: new (input: string) => { readonly hostname: string };

/**
 * Restricted mode on company MacBooks (PRD A-6, A-7, ARCHITECTURE section 9, Phase 10).
 *
 * Blocking happens only when ALL are true (decided 2026-12-08):
 * - the owner set the employee to COMPANY_MACBOOK,
 * - the agent runs on macOS,
 * - the one-time admin setup marked this Mac (a root-owned marker naming the employee's
 *   macOS account) and that account is the one logged in,
 * - the owner's mode is ENFORCE,
 * - the Mac is not in log-only (dry-run).
 * Personal devices are never restricted (CLAUDE.md rule 5).
 */

/** One mode for all company MacBooks. LEARN only records what would have been blocked. */
export const RestrictionModeSchema = z.enum(['OFF', 'LEARN', 'ENFORCE']);
export type RestrictionMode = z.infer<typeof RestrictionModeSchema>;

export const RESTRICTION_MODE_LABELS: Record<RestrictionMode, string> = {
  OFF: 'Off',
  LEARN: 'Learn (log only)',
  ENFORCE: 'On (block)',
};

export const AllowlistKindSchema = z.enum(['APP', 'DOMAIN']);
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
  /** APP: bundle id. DOMAIN: lowercase domain (also allows its subdomains). */
  value: z.string(),
  label: z.string(),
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
  })
  .strict()
  .transform((body, ctx) => {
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
  .object({ label: safeText(1, 80).optional(), enabled: z.boolean().optional() })
  .strict()
  .refine((b) => b.label !== undefined || b.enabled !== undefined, 'Nothing to update');
export type PatchAllowlistEntryBody = z.infer<typeof PatchAllowlistEntryBodySchema>;

export const RestrictionPatchBodySchema = z.object({ mode: RestrictionModeSchema }).strict();
export type RestrictionPatchBody = z.infer<typeof RestrictionPatchBodySchema>;

/** What the agent on a Mac reports about itself (shown to the owner, never trusted for access). */
export const RestrictionStateSchema = z.enum([
  /** Not a company MacBook here: another OS, no admin setup, or another macOS account. */
  'NOT_APPLICABLE',
  /** Set up, but no rules from the server yet (never signed in on this Mac). */
  'WAITING',
  'OFF',
  'LEARN',
  /** The owner's mode is On, but this Mac was set up as log-only. */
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
  DRY_RUN: 'Log only (this Mac is set up as dry-run)',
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

export const RestrictionSettingsSchema = z.object({
  mode: RestrictionModeSchema,
  updatedAt: z.iso.datetime(),
  entries: z.array(AllowlistEntrySchema),
  devices: RestrictionDeviceSummarySchema,
});
export type RestrictionSettings = z.infer<typeof RestrictionSettingsSchema>;

/** Always allowed apps, described for the owner's page (the agent applies the real rules). */
export const ALWAYS_ALLOWED_APPS_TEXT = [
  'The Leaders Key agent',
  'macOS itself (Finder, Dock, login window, menu bar, Control Center …)',
  'System Settings',
  'Helper programs inside an allowed app',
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
  /** App name as macOS shows it (apps only). */
  label: z.string().nullable(),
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

/** What the agent enforces. Sent only to COMPANY_MACBOOK employees on macOS (null otherwise). */
export const AgentRestrictionPolicySchema = z.object({
  mode: RestrictionModeSchema,
  /** Enabled bundle ids. */
  apps: z.array(z.string().max(255)).max(1000),
  /** Enabled domains (each also allows its subdomains). */
  domains: z.array(z.string().max(253)).max(2000),
});
export type AgentRestrictionPolicy = z.infer<typeof AgentRestrictionPolicySchema>;

export const TamperKindSchema = z.enum([
  'PROXY_CHANGED',
  'PROXY_PORT_TAKEN',
  'SETUP_REMOVED',
  'APP_NOT_CLOSED',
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
  DEVICE_MISMATCH: 'Company MacBook setting does not match this computer',
};

export const RestrictionStatusSchema = z
  .object({
    platform: z.enum(['macos', 'windows']),
    /** A valid, root-owned marker from the admin setup script was found. */
    companySetup: z.boolean(),
    /** The logged-in macOS account is the one named in the marker. */
    userListed: z.boolean(),
    /** The marker says log-only. */
    dryRun: z.boolean(),
    state: RestrictionStateSchema,
    /** The Mac's proxy points at the agent and the agent holds the port; null when not used. */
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
    value: z.string().regex(ATTEMPT_VALUE_RE),
    label: safeText(1, 100).optional(),
    /** True: really blocked. False: would have been (learn mode or dry-run). */
    blocked: z.boolean(),
    /** Total for that day so far (the agent sends running totals, so a retry never double
     *  counts: the server keeps the larger number). */
    count: z.number().int().min(1).max(1_000_000),
    firstAt: z.iso.datetime({ offset: true }),
    lastAt: z.iso.datetime({ offset: true }),
  })
  .strict();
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
