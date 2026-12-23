import {
  attemptAllowable,
  effectiveOwnMode,
  isBundleId,
  normalizeDomain,
  normalizeExeName,
  PublisherSchema,
  type AllowlistEntry,
  type AllowlistKind,
  type BlockedAttemptGroup,
  type OwnLaptopSummary,
  type RestrictionDeviceSummary,
  type RestrictionMode,
} from '@lk/shared';
import type { NewAllowlistEntry } from '../../api/restriction';
import type { Tone } from '../../components/ui';

/** What each mode does, in plain words for the owner. */
export const MODE_HELP: Record<RestrictionMode, string> = {
  OFF: 'Nothing is blocked or logged.',
  LEARN:
    'Nothing is blocked. During work sessions, apps and websites that are not on the lists are logged below, so you can see what people need.',
  ENFORCE:
    'During a work session, apps not on the list are closed after a 30-second warning and websites not on the list do not open. On a break, before Start day and after End day nothing is blocked.',
};

export const ENFORCE_CONFIRM =
  'Switch restricted mode On? During work sessions, apps and websites not on the list will be closed or blocked on company MacBooks (and on own laptops if that switch is On too).';

/** The own-laptop switch (Phase 10b), in plain words. */
export const OWN_MODE_HELP: Record<RestrictionMode, string> = {
  OFF: "Team members' own laptops are not restricted. Nothing on them is changed or logged.",
  LEARN:
    "During work sessions, own laptops log apps and websites that are not on the lists. Nothing is blocked. The laptop's proxy settings point at the agent only during the session.",
  ENFORCE:
    'During work sessions, own laptops close apps not on the lists (after a 30-second warning) and refuse websites not on the list. On a break, before Start day and after End day the laptop is back to normal.',
};

export const OWN_ENFORCE_CONFIRM =
  "Switch On for team members' own laptops? During work sessions, apps and websites not on the lists will be closed or blocked on every team member's own Windows or Mac laptop that runs the agent. Have you tried Log only first?";

/** When the main switch keeps the own-laptop switch from applying fully, say so. */
export function ownEffectiveNote(main: RestrictionMode, own: RestrictionMode): string | null {
  const applied = effectiveOwnMode(main, own);
  if (applied === own) return null;
  return applied === 'OFF'
    ? 'Restricted mode is Off above, so nothing runs on own laptops.'
    : 'Restricted mode is on Learn above, so own laptops only log.';
}

/** "3 own laptops: 1 blocking, 2 not in a work session." (signed-in agents only) */
export function ownSummaryText(d: OwnLaptopSummary): string {
  if (d.total === 0) return 'No own laptop has reported yet.';
  const parts = [
    d.enforcing > 0 && `${d.enforcing} blocking`,
    d.logOnly > 0 && `${d.logOnly} log only`,
    d.paused > 0 && `${d.paused} not in a work session (nothing changed)`,
    d.off > 0 && `${d.off} off (switch Off, or consent not accepted yet)`,
    d.unknown > 0 && `${d.unknown} not reported yet`,
  ].filter(Boolean);
  const noun = d.total === 1 ? 'own laptop' : 'own laptops';
  return `${d.total} ${noun}: ${parts.join(', ')}.`;
}

/** What a blocked item is, for the owner. */
export const ATTEMPT_KIND_NAME: Record<AllowlistKind, string> = {
  APP: 'Mac app',
  WIN_APP: 'Windows app',
  DOMAIN: 'Website',
};

/** The labelled order of the mode switch. */
export const MODE_ORDER: RestrictionMode[] = ['OFF', 'LEARN', 'ENFORCE'];

/** Entries of one kind, by name. */
export function entriesOf(entries: AllowlistEntry[], kind: AllowlistKind): AllowlistEntry[] {
  return entries
    .filter((e) => e.kind === kind)
    .sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));
}

/** "2 company MacBooks: 1 blocking, 1 log only." (signed-in agents only) */
export function deviceSummaryText(d: RestrictionDeviceSummary): string {
  if (d.total === 0) return 'No company MacBook agent is signed in yet.';
  const parts = [
    d.enforcing > 0 && `${d.enforcing} blocking`,
    d.logOnly > 0 && `${d.logOnly} log only`,
    d.paused > 0 && `${d.paused} not in a work session (nothing blocked)`,
    d.notSetUp > 0 && `${d.notSetUp} not set up or used on another computer`,
    d.unknown > 0 && `${d.unknown} not reported yet`,
  ].filter(Boolean);
  const noun = d.total === 1 ? 'company MacBook' : 'company MacBooks';
  return `${d.total} ${noun}: ${parts.join(', ')}.`;
}

export function attemptBadge(g: BlockedAttemptGroup): { label: string; tone: Tone } {
  if (g.allowed && attemptAllowable(g)) return { label: 'Allowed now', tone: 'green' };
  return g.blocked
    ? { label: 'Blocked', tone: 'red' }
    : { label: 'Would be blocked', tone: 'amber' };
}

/**
 * Why "Allow" would not help, or null when it would: an app without an app id cannot be put on
 * the list, and an app outside /Applications stays blocked even when its id is listed.
 */
export function allowHint(g: BlockedAttemptGroup): string | null {
  if (attemptAllowable(g)) return null;
  if (g.kind === 'WIN_APP') return 'This program name cannot be put on the list.';
  return isBundleId(g.value)
    ? 'It runs from outside the Applications folder, so it stays blocked. Ask the admin to install it in Applications, then allow it.'
    : 'This app has no app id, so it cannot be put on the list.';
}

/** The name shown for a blocked item: the app name if the Mac gave one, else the id or site. */
export const attemptName = (g: BlockedAttemptGroup): string => g.label ?? g.value;

const LABEL_MAX = 80;

/**
 * One tap "Allow" on a blocked item: the entry to add. A Windows program is allowed only with
 * the publisher that signed it (when it was signed), so a renamed copy of another program is not.
 */
export function allowDraft(g: BlockedAttemptGroup): NewAllowlistEntry {
  const label = (g.kind === 'DOMAIN' ? g.value : (g.label ?? g.value)).trim().slice(0, LABEL_MAX);
  return {
    kind: g.kind,
    value: g.value,
    label: label || g.value.slice(0, LABEL_MAX),
    ...(g.kind === 'WIN_APP' && g.publisher ? { publisher: g.publisher } : {}),
  };
}

export type DraftResult =
  { ok: true; body: NewAllowlistEntry } | { ok: false; field: 'label' | 'value'; message: string };

/** Checks the add-an-app form before sending (the server checks again). */
export function appDraft(name: string, bundleId: string): DraftResult {
  const label = name.trim();
  const value = bundleId.trim();
  if (!label) return { ok: false, field: 'label', message: 'Enter the app name.' };
  if (label.length > LABEL_MAX)
    return { ok: false, field: 'label', message: `At most ${LABEL_MAX} characters.` };
  if (!isBundleId(value))
    return { ok: false, field: 'value', message: 'Enter the app id, e.g. com.microsoft.VSCode' };
  return { ok: true, body: { kind: 'APP', value, label } };
}

export type WinDraftResult =
  | { ok: true; body: NewAllowlistEntry }
  | { ok: false; field: 'label' | 'value' | 'publisher'; message: string };

/** Checks the add-a-Windows-app form: "C:\…\Code.exe" becomes "code.exe". */
export function winAppDraft(name: string, program: string, publisher: string): WinDraftResult {
  const label = name.trim();
  if (!label) return { ok: false, field: 'label', message: 'Enter the app name.' };
  if (label.length > LABEL_MAX)
    return { ok: false, field: 'label', message: `At most ${LABEL_MAX} characters.` };
  const value = normalizeExeName(program);
  if (!value)
    return { ok: false, field: 'value', message: 'Enter the program file name, e.g. Code.exe' };
  const signer = publisher.trim();
  if (!signer) return { ok: true, body: { kind: 'WIN_APP', value, label } };
  const parsed = PublisherSchema.safeParse(signer);
  if (!parsed.success)
    return { ok: false, field: 'publisher', message: 'At most 200 characters, plain text.' };
  return { ok: true, body: { kind: 'WIN_APP', value, label, publisher: parsed.data } };
}

/** Checks the add-a-website form: "https://GitHub.com/x" becomes "github.com". */
export function siteDraft(input: string): DraftResult {
  const domain = normalizeDomain(input);
  if (!domain)
    return { ok: false, field: 'value', message: 'Enter a website name, e.g. github.com' };
  return { ok: true, body: { kind: 'DOMAIN', value: domain, label: domain.slice(0, LABEL_MAX) } };
}
