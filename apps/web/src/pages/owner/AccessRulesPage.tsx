import {
  ALWAYS_ALLOWED_APPS_TEXT,
  ALWAYS_ALLOWED_SITES_TEXT,
  ALWAYS_ALLOWED_WINDOWS_TEXT,
  OWN_MODE_LABELS,
  RESTRICTION_MODE_LABELS,
  type AllowlistEntry,
  type AllowlistKind,
  type BlockedAttemptGroup,
  type RestrictionMode,
} from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { listAlerts } from '../../api/alerts';
import { listEmployees } from '../../api/employees';
import {
  BLOCKED_ATTEMPTS_KEY,
  createAllowlistEntry,
  deleteAllowlistEntry,
  getRestriction,
  listBlockedAttempts,
  RESTRICTION_KEY,
  setRestrictionMode,
  updateAllowlistEntry,
  type BlockedAttemptFilter,
  type NewAllowlistEntry,
} from '../../api/restriction';
import { AlertCard } from '../../components/AlertViews';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Notice,
  PageHeader,
  SelectField,
  Spinner,
} from '../../components/ui';
import { formatDateTime } from '../../lib/time';
import { ALERTS_KEY } from '../../realtime/effects';
import {
  allowDraft,
  appDraft,
  allowHint,
  ATTEMPT_KIND_NAME,
  attemptBadge,
  attemptName,
  deviceSummaryText,
  ENFORCE_CONFIRM,
  entriesOf,
  MODE_HELP,
  MODE_ORDER,
  OWN_ENFORCE_CONFIRM,
  OWN_MODE_HELP,
  ownEffectiveNote,
  ownSummaryText,
  siteDraft,
  winAppDraft,
} from './accessRules';

/** Refreshes everything an allowlist change can affect (the "Allowed now" badges too). */
function useInvalidateRules() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [RESTRICTION_KEY[0], BLOCKED_ATTEMPTS_KEY[0]].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

/**
 * O-9: which apps and websites work during work sessions (restricted mode): on company MacBooks
 * prepared with the setup script, and from Phase 10b on employees' own Windows and Mac laptops
 * (their own switch, On from the start since consent v5 was approved on 2026-12-09).
 */
export function AccessRulesPage() {
  const settings = useQuery({
    queryKey: RESTRICTION_KEY,
    queryFn: getRestriction,
    refetchInterval: 60_000,
  });

  return (
    <div className="space-y-4">
      <PageHeader title="Access rules" />
      <Notice>
        Rules apply only during work sessions: never before Start day, on a break or after End day.{' '}
        <strong>Company MacBooks</strong> prepared with the setup script follow the first switch.
        Team members&apos; <strong>own laptops</strong> (Windows or Mac) follow the second switch
        too, and only after the team member accepted the current consent.
      </Notice>
      {settings.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={settings.error} />
      {settings.data && (
        <>
          <ModeCard
            mode={settings.data.mode}
            updatedAt={settings.data.updatedAt}
            summary={deviceSummaryText(settings.data.devices)}
          />
          <OwnLaptopsCard
            mode={settings.data.mode}
            ownMode={settings.data.ownMode}
            summary={ownSummaryText(settings.data.ownDevices)}
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <EntryList kind="APP" entries={entriesOf(settings.data.entries, 'APP')} />
            <EntryList kind="WIN_APP" entries={entriesOf(settings.data.entries, 'WIN_APP')} />
            <EntryList kind="DOMAIN" entries={entriesOf(settings.data.entries, 'DOMAIN')} />
          </div>
        </>
      )}
      <AlwaysAllowed />
      <BlockedAttempts />
      <TamperAlerts />
    </div>
  );
}

function ModeCard({
  mode,
  updatedAt,
  summary,
}: {
  mode: RestrictionMode;
  updatedAt: string;
  summary: string;
}) {
  const invalidate = useInvalidateRules();
  const save = useMutation({ mutationFn: setRestrictionMode, onSuccess: invalidate });

  function choose(next: RestrictionMode) {
    if (next === mode) return;
    if (next === 'ENFORCE' && !window.confirm(ENFORCE_CONFIRM)) return;
    save.mutate({ mode: next });
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Restricted mode</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Restricted mode">
        {MODE_ORDER.map((m) => (
          <Button
            key={m}
            variant={m === mode ? 'primary' : 'secondary'}
            aria-pressed={m === mode}
            loading={save.isPending && save.variables.mode === m}
            disabled={save.isPending}
            onClick={() => choose(m)}
          >
            {RESTRICTION_MODE_LABELS[m]}
          </Button>
        ))}
      </div>
      <p className="text-sm text-gray-800" data-testid="mode-help">
        {MODE_HELP[mode]}
      </p>
      <ErrorBox error={save.error} />
      <p className="text-sm text-gray-700" data-testid="device-summary">
        {summary}
      </p>
      <p className="text-xs text-gray-600">
        Changed {formatDateTime(updatedAt)}. Company MacBooks pick up changes within a minute.
      </p>
    </Card>
  );
}

/** Own laptops (Phase 10b): their own switch, applied together with the main one. */
function OwnLaptopsCard({
  mode,
  ownMode,
  summary,
}: {
  mode: RestrictionMode;
  ownMode: RestrictionMode;
  summary: string;
}) {
  const invalidate = useInvalidateRules();
  const save = useMutation({ mutationFn: setRestrictionMode, onSuccess: invalidate });
  const note = ownEffectiveNote(mode, ownMode);

  function choose(next: RestrictionMode) {
    if (next === ownMode) return;
    if (next === 'ENFORCE' && !window.confirm(OWN_ENFORCE_CONFIRM)) return;
    save.mutate({ ownMode: next });
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Own laptops</h2>
      <p className="text-sm text-gray-700">
        Team members&apos; own Windows and Mac laptops running the agent. Start with Log only and
        look at what gets logged before you switch On.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Own laptops">
        {MODE_ORDER.map((m) => (
          <Button
            key={m}
            variant={m === ownMode ? 'primary' : 'secondary'}
            aria-pressed={m === ownMode}
            loading={save.isPending && save.variables.ownMode === m}
            disabled={save.isPending}
            onClick={() => choose(m)}
          >
            {OWN_MODE_LABELS[m]}
          </Button>
        ))}
      </div>
      <p className="text-sm text-gray-800" data-testid="own-mode-help">
        {OWN_MODE_HELP[ownMode]}
      </p>
      {note && (
        <p className="text-sm text-amber-800" data-testid="own-mode-note">
          {note}
        </p>
      )}
      <ErrorBox error={save.error} />
      <p className="text-sm text-gray-700" data-testid="own-device-summary">
        {summary}
      </p>
      <p className="text-xs text-gray-600">
        If a team member quits the agent during a work session, their normal internet comes back and
        you get an alert.
      </p>
    </Card>
  );
}

const KIND_TEXT: Record<AllowlistKind, { title: string; empty: string; testId: string }> = {
  APP: { title: 'Allowed Mac apps', empty: 'No Mac apps on the list.', testId: 'app-list' },
  WIN_APP: {
    title: 'Allowed Windows apps',
    empty: 'No Windows apps on the list.',
    testId: 'win-app-list',
  },
  DOMAIN: { title: 'Allowed websites', empty: 'No websites on the list.', testId: 'site-list' },
};

/** The second line of an entry: the app id or program file, and for Windows who signed it. */
function entryDetail(e: AllowlistEntry): string | null {
  if (e.kind === 'WIN_APP') {
    return `${e.value} · ${e.publisher ? `signed by ${e.publisher}` : 'any publisher'}`;
  }
  return e.kind === 'APP' || e.value !== e.label ? e.value : null;
}

function EntryList({ kind, entries }: { kind: AllowlistKind; entries: AllowlistEntry[] }) {
  const invalidate = useInvalidateRules();
  const toggle = useMutation({
    mutationFn: (e: AllowlistEntry) => updateAllowlistEntry(e.id, { enabled: !e.enabled }),
    onSettled: invalidate,
  });
  const remove = useMutation({ mutationFn: deleteAllowlistEntry, onSettled: invalidate });
  const text = KIND_TEXT[kind];

  function onRemove(e: AllowlistEntry) {
    if (window.confirm(`Remove ${e.label} from the list?`)) remove.mutate(e.id);
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{text.title}</h2>
      <ErrorBox error={toggle.error ?? remove.error} />
      {entries.length === 0 && <p className="text-sm text-gray-600">{text.empty}</p>}
      <ul className="space-y-2" data-testid={text.testId}>
        {entries.map((e) => (
          <li
            key={e.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 p-3"
          >
            <div className="min-w-0">
              <p className="font-medium break-words">{e.label}</p>
              {entryDetail(e) !== null && (
                <p className="font-mono text-xs break-all text-gray-600">{entryDetail(e)}</p>
              )}
              {!e.enabled && <Badge tone="grey">Turned off</Badge>}
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                loading={toggle.isPending && toggle.variables?.id === e.id}
                onClick={() => toggle.mutate(e)}
              >
                {e.enabled ? 'Turn off' : 'Turn on'}
              </Button>
              <Button
                variant="ghost"
                loading={remove.isPending && remove.variables === e.id}
                onClick={() => onRemove(e)}
                aria-label={`Remove ${e.label}`}
              >
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {kind === 'APP' ? <AddAppForm /> : kind === 'WIN_APP' ? <AddWinAppForm /> : <AddSiteForm />}
    </Card>
  );
}

function useAddEntry(onDone: () => void) {
  const invalidate = useInvalidateRules();
  return useMutation({
    mutationFn: (body: NewAllowlistEntry) => createAllowlistEntry(body),
    onSuccess: () => {
      onDone();
      return invalidate();
    },
  });
}

function AddAppForm() {
  const [name, setName] = useState('');
  const [bundleId, setBundleId] = useState('');
  const [errors, setErrors] = useState<{ label?: string; value?: string }>({});
  const add = useAddEntry(() => {
    setName('');
    setBundleId('');
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const draft = appDraft(name, bundleId);
    if (!draft.ok) {
      setErrors({ [draft.field]: draft.message });
      return;
    }
    setErrors({});
    add.mutate(draft.body);
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-2 border-t border-gray-200 pt-3"
      aria-label="Add a Mac app"
      noValidate
    >
      <h3 className="text-sm font-semibold">Add a Mac app</h3>
      <Field
        label="App name"
        value={name}
        maxLength={80}
        error={errors.label}
        onChange={(e) => setName(e.target.value)}
      />
      <Field
        label="App id"
        value={bundleId}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        error={errors.value}
        onChange={(e) => setBundleId(e.target.value)}
        hint={
          <>
            On the Mac, open Terminal and run{' '}
            <code className="break-all">osascript -e &apos;id of app &quot;Name&quot;&apos;</code>
          </>
        }
      />
      <ErrorBox error={add.error} />
      <Button type="submit" loading={add.isPending}>
        Add Mac app
      </Button>
    </form>
  );
}

function AddWinAppForm() {
  const [name, setName] = useState('');
  const [program, setProgram] = useState('');
  const [publisher, setPublisher] = useState('');
  const [errors, setErrors] = useState<{ label?: string; value?: string; publisher?: string }>({});
  const add = useAddEntry(() => {
    setName('');
    setProgram('');
    setPublisher('');
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const draft = winAppDraft(name, program, publisher);
    if (!draft.ok) {
      setErrors({ [draft.field]: draft.message });
      return;
    }
    setErrors({});
    add.mutate(draft.body);
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-2 border-t border-gray-200 pt-3"
      aria-label="Add a Windows app"
      noValidate
    >
      <h3 className="text-sm font-semibold">Add a Windows app</h3>
      <Field
        label="App name"
        value={name}
        maxLength={80}
        error={errors.label}
        onChange={(e) => setName(e.target.value)}
      />
      <Field
        label="Program file"
        value={program}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        error={errors.value}
        onChange={(e) => setProgram(e.target.value)}
        hint="For example Code.exe. In Task Manager, right-click the app and choose Properties: it is the name at the top."
      />
      <Field
        label="Publisher (recommended)"
        value={publisher}
        maxLength={200}
        error={errors.publisher}
        onChange={(e) => setPublisher(e.target.value)}
        hint="For example Microsoft Corporation. In the same Properties window, the Digital Signatures tab shows it. With a publisher, a renamed copy of another program is not allowed."
      />
      <ErrorBox error={add.error} />
      <Button type="submit" loading={add.isPending}>
        Add Windows app
      </Button>
    </form>
  );
}

function AddSiteForm() {
  const [site, setSite] = useState('');
  const [error, setError] = useState<string>();
  const add = useAddEntry(() => setSite(''));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const draft = siteDraft(site);
    if (!draft.ok) {
      setError(draft.message);
      return;
    }
    setError(undefined);
    add.mutate(draft.body);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-2 border-t border-gray-200 pt-3" noValidate>
      <h3 className="text-sm font-semibold">Add a website</h3>
      <Field
        label="Website"
        value={site}
        inputMode="url"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        error={error}
        onChange={(e) => setSite(e.target.value)}
        hint="For example github.com. Its sub-sites (like api.github.com) are allowed too."
      />
      <ErrorBox error={add.error} />
      <Button type="submit" loading={add.isPending}>
        Add website
      </Button>
    </form>
  );
}

function AlwaysAllowed() {
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Always allowed</h2>
      <p className="text-sm text-gray-700">These keep working whatever the lists say.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <h3 className="text-sm font-semibold">Mac apps</h3>
          <ul className="list-disc pl-5 text-sm text-gray-800">
            {ALWAYS_ALLOWED_APPS_TEXT.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Windows apps</h3>
          <ul className="list-disc pl-5 text-sm text-gray-800">
            {ALWAYS_ALLOWED_WINDOWS_TEXT.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Websites</h3>
          <ul className="list-disc pl-5 text-sm text-gray-800">
            {ALWAYS_ALLOWED_SITES_TEXT.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}

function BlockedAttempts() {
  const [filter, setFilter] = useState<BlockedAttemptFilter>({ days: 7 });
  const employees = useQuery({ queryKey: ['employees', {}], queryFn: () => listEmployees() });
  const attempts = useQuery({
    queryKey: [BLOCKED_ATTEMPTS_KEY[0], filter],
    queryFn: () => listBlockedAttempts(filter),
    refetchInterval: 60_000,
  });
  const invalidate = useInvalidateRules();
  const allow = useMutation({
    mutationFn: (g: BlockedAttemptGroup) => createAllowlistEntry(allowDraft(g)),
    onSettled: invalidate,
  });

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Blocked apps and websites</h2>
      <p className="text-sm text-gray-700">
        What people tried to open that is not on the lists. Only names are recorded, never what was
        on the page.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-2" role="group" aria-label="Period">
          {([7, 30] as const).map((days) => (
            <Button
              key={days}
              variant={filter.days === days ? 'primary' : 'secondary'}
              aria-pressed={filter.days === days}
              onClick={() => setFilter({ ...filter, days })}
            >
              Last {days} days
            </Button>
          ))}
        </div>
        <div className="w-full sm:w-64">
          <SelectField
            label="Team member"
            value={filter.employeeId ?? ''}
            onChange={(e) => setFilter({ ...filter, employeeId: e.target.value || undefined })}
          >
            <option value="">Everyone</option>
            {(employees.data ?? []).map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
      {attempts.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={attempts.error ?? allow.error} />
      {attempts.data?.length === 0 && (
        <EmptyState title="Nothing blocked">
          In Learn mode, apps and websites that would be blocked appear here.
        </EmptyState>
      )}
      <ul className="space-y-2" data-testid="attempt-list">
        {attempts.data?.map((g) => {
          const badge = attemptBadge(g);
          const hint = allowHint(g);
          return (
            <li
              key={`${g.kind}:${g.value}:${String(g.blocked)}`}
              className="space-y-1 rounded-md border border-gray-200 p-3 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium break-words">
                    {ATTEMPT_KIND_NAME[g.kind]}: {attemptName(g)}
                  </p>
                  {g.kind !== 'DOMAIN' && g.label && (
                    <p className="font-mono text-xs break-all text-gray-600">{g.value}</p>
                  )}
                  {g.kind === 'WIN_APP' && (
                    <p className="text-xs text-gray-600">
                      {g.publisher ? `Signed by ${g.publisher}` : 'Not signed by a publisher'}
                    </p>
                  )}
                </div>
                <Badge tone={badge.tone}>{badge.label}</Badge>
              </div>
              <p className="text-gray-700">
                {g.count} {g.count === 1 ? 'time' : 'times'} ·{' '}
                {g.employees.map((e) => e.name).join(', ')} · last {formatDateTime(g.lastAt)}
              </p>
              {hint ? (
                <p className="text-gray-600">{hint}</p>
              ) : (
                !g.allowed && (
                  <Button
                    variant="secondary"
                    loading={allow.isPending && allow.variables === g}
                    onClick={() => allow.mutate(g)}
                  >
                    Allow
                  </Button>
                )
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function TamperAlerts() {
  const alerts = useQuery({
    queryKey: [ALERTS_KEY[0], 'tamper'],
    queryFn: () => listAlerts({ kind: 'TAMPER', limit: 5 }),
    refetchInterval: 60_000,
  });
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Restricted mode alerts</h2>
      <p className="text-sm text-gray-700">
        Changed blocking settings, an app that could not be closed, the agent quit during a work
        session on an own laptop, or a company MacBook account used on another computer.
      </p>
      <ErrorBox error={alerts.error} />
      {alerts.data?.items.length === 0 && <p className="text-sm text-gray-600">No alerts.</p>}
      <ul className="space-y-2">
        {alerts.data?.items.map((a) => (
          <li key={a.id}>
            <AlertCard alert={a} />
          </li>
        ))}
      </ul>
      {alerts.data && alerts.data.items.length > 0 && (
        <Link
          to="/owner/alerts?show=all&kind=TAMPER"
          className="inline-flex min-h-11 items-center text-sm text-blue-800"
        >
          See all restricted mode alerts
        </Link>
      )}
    </Card>
  );
}
