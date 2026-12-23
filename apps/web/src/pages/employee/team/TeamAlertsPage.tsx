import { AlertKindSchema } from '@lk/shared';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type { AlertFilter } from '../../../api/alerts';
import { ackAllTeamAlerts, listTeamAlerts, listTeamMembers } from '../../../api/team';
import {
  ALERT_KIND_BADGE,
  AlertCard,
  SoundPanel,
  useInvalidateAlerts,
} from '../../../components/AlertViews';
import { PushControls } from '../../../components/PushControls';
import { TeamSubNav, useTeamOpenAlertCount } from '../../../components/TeamViews';
import {
  Button,
  EmptyState,
  ErrorBox,
  PageHeader,
  SelectField,
  Spinner,
} from '../../../components/ui';
import { TEAM_ALERTS_KEY, TEAM_MEMBERS_KEY } from '../../../realtime/effects';

/** Security alerts are for the owner only, so a sub-admin filters idle and restricted mode. */
const TEAM_ALERT_KINDS = AlertKindSchema.options.filter((kind) => kind !== 'SECURITY');

/** Phase 13: idle and restricted mode alerts of a sub-admin's departments. */
export function TeamAlertsPage() {
  const [params, setParams] = useSearchParams();
  const filter: AlertFilter = {
    openOnly: params.get('show') !== 'all',
    employeeId: params.get('employeeId') ?? undefined,
    kind: AlertKindSchema.safeParse(params.get('kind')).data,
  };
  const setFilter = (next: AlertFilter) => {
    const search = new URLSearchParams();
    if (!next.openOnly) search.set('show', 'all');
    if (next.employeeId) search.set('employeeId', next.employeeId);
    if (next.kind) search.set('kind', next.kind);
    setParams(search, { replace: true });
  };

  const members = useQuery({
    queryKey: [TEAM_MEMBERS_KEY[0], 'list'],
    queryFn: () => listTeamMembers(),
  });
  const openCount = useTeamOpenAlertCount(true);
  const alerts = useInfiniteQuery({
    queryKey: [TEAM_ALERTS_KEY[0], 'list', filter],
    queryFn: ({ pageParam }) => listTeamAlerts(filter, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 60_000,
  });
  const items = alerts.data?.pages.flatMap((p) => p.items) ?? [];
  const invalidate = useInvalidateAlerts('team');
  const ackAll = useMutation({ mutationFn: ackAllTeamAlerts, onSuccess: invalidate });
  // Only up to the newest alert on screen (by arrival): one that arrives meanwhile stays open.
  const newestOpen = items.find((a) => a.ownerAckAt === null);
  const newestReceived = items.reduce<string | undefined>(
    (max, a) => (max === undefined || a.receivedAt > max ? a.receivedAt : max),
    undefined,
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={openCount.data ? `Team alerts (${openCount.data.count} open)` : 'Team alerts'}
        actions={
          newestOpen &&
          !filter.employeeId &&
          !filter.kind && (
            <Button
              variant="secondary"
              loading={ackAll.isPending}
              onClick={() => newestReceived && ackAll.mutate(newestReceived)}
            >
              Acknowledge all
            </Button>
          )
        }
      />
      <TeamSubNav openAlerts={openCount.data?.count} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Which alerts">
        {[
          { open: true, label: 'Open' },
          { open: false, label: 'All' },
        ].map((opt) => (
          <Button
            key={opt.label}
            variant={filter.openOnly === opt.open ? 'primary' : 'secondary'}
            aria-pressed={filter.openOnly === opt.open}
            onClick={() => setFilter({ ...filter, openOnly: opt.open })}
          >
            {opt.label}
          </Button>
        ))}
      </div>
      <div className="grid gap-2 md:max-w-2xl md:grid-cols-2">
        <SelectField
          label="Type"
          value={filter.kind ?? ''}
          onChange={(e) =>
            setFilter({ ...filter, kind: AlertKindSchema.safeParse(e.target.value).data })
          }
        >
          <option value="">All types</option>
          {TEAM_ALERT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {ALERT_KIND_BADGE[kind]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Team member"
          value={filter.employeeId ?? ''}
          onChange={(e) => setFilter({ ...filter, employeeId: e.target.value || undefined })}
        >
          <option value="">Everyone in your departments</option>
          {(members.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </SelectField>
      </div>
      {alerts.isPending && <Spinner label="Loading alerts…" />}
      <ErrorBox error={alerts.error ?? ackAll.error ?? members.error ?? openCount.error} />
      {alerts.data && items.length === 0 && (
        <EmptyState title={filter.openOnly ? 'No open alerts' : 'No alerts yet'}>
          Failed idle checks and restricted mode problems of your departments appear here.
        </EmptyState>
      )}
      <ul className="space-y-3">
        {items.map((a) => (
          <li key={a.id}>
            <AlertCard alert={a} scope="team" />
          </li>
        ))}
      </ul>
      {alerts.hasNextPage && (
        <Button
          variant="secondary"
          loading={alerts.isFetchingNextPage}
          onClick={() => void alerts.fetchNextPage()}
        >
          Show older alerts
        </Button>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <SoundPanel team />
        <PushControls team />
      </div>
    </div>
  );
}
