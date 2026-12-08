import {
  ALWAYS_ALLOWED_APPS_TEXT,
  ALWAYS_ALLOWED_SITES_TEXT,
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
  attemptBadge,
  attemptName,
  deviceSummaryText,
  ENFORCE_CONFIRM,
  entriesOf,
  MODE_HELP,
  MODE_ORDER,
  siteDraft,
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
 * O-9: which apps and websites work on company MacBooks (restricted mode). Personal laptops are
 * never restricted; the server sends rules only to company MacBook employees on macOS.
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
        These rules apply only to employees set to <strong>Company MacBook</strong>, on the Mac
        prepared with the setup script. Personal laptops are never restricted.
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
          <div className="grid gap-4 lg:grid-cols-2">
            <EntryList kind="APP" entries={entriesOf(settings.data.entries, 'APP')} />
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
    save.mutate(next);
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
            loading={save.isPending && save.variables === m}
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

const KIND_TEXT: Record<AllowlistKind, { title: string; empty: string; testId: string }> = {
  APP: { title: 'Allowed apps', empty: 'No apps on the list.', testId: 'app-list' },
  DOMAIN: { title: 'Allowed websites', empty: 'No websites on the list.', testId: 'site-list' },
};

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
              {kind === 'APP' || e.value !== e.label ? (
                <p className="font-mono text-xs break-all text-gray-600">{e.value}</p>
              ) : null}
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
      {kind === 'APP' ? <AddAppForm /> : <AddSiteForm />}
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
    <form onSubmit={onSubmit} className="space-y-2 border-t border-gray-200 pt-3" noValidate>
      <h3 className="text-sm font-semibold">Add an app</h3>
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
        Add app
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
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Apps</h3>
          <ul className="list-disc pl-5 text-sm text-gray-800">
            {ALWAYS_ALLOWED_APPS_TEXT.map((t) => (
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
            label="Employee"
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
                    {g.kind === 'APP' ? 'App' : 'Website'}: {attemptName(g)}
                  </p>
                  {g.kind === 'APP' && g.label && (
                    <p className="font-mono text-xs break-all text-gray-600">{g.value}</p>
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
      <h2 className="font-semibold">Company MacBook alerts</h2>
      <p className="text-sm text-gray-700">
        Changed blocking settings, an app that could not be closed, or a company MacBook account
        used on another computer.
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
          See all company MacBook alerts
        </Link>
      )}
    </Card>
  );
}
