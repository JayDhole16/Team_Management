import {
  attemptAllowable,
  isBundleId,
  normalizeDomain,
  type AllowlistEntry,
  type AllowlistKind,
  type BlockedAttemptGroup,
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
  'Switch restricted mode On? During work sessions, apps and websites not on the list will be closed or blocked on company MacBooks.';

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
  return isBundleId(g.value)
    ? 'It runs from outside the Applications folder, so it stays blocked. Ask the admin to install it in Applications, then allow it.'
    : 'This app has no app id, so it cannot be put on the list.';
}

/** The name shown for a blocked item: the app name if the Mac gave one, else the id or site. */
export const attemptName = (g: BlockedAttemptGroup): string => g.label ?? g.value;

const LABEL_MAX = 80;

/** One tap "Allow" on a blocked item: the entry to add. */
export function allowDraft(g: BlockedAttemptGroup): NewAllowlistEntry {
  const label = (g.kind === 'APP' ? (g.label ?? g.value) : g.value).trim().slice(0, LABEL_MAX);
  return { kind: g.kind, value: g.value, label: label || g.value.slice(0, LABEL_MAX) };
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

/** Checks the add-a-website form: "https://GitHub.com/x" becomes "github.com". */
export function siteDraft(input: string): DraftResult {
  const domain = normalizeDomain(input);
  if (!domain)
    return { ok: false, field: 'value', message: 'Enter a website name, e.g. github.com' };
  return { ok: true, body: { kind: 'DOMAIN', value: domain, label: domain.slice(0, LABEL_MAX) } };
}
