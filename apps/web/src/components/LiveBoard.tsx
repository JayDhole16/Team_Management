import { IDLE_REASON_LABELS, type LiveEmployee, type LiveList } from '@lk/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useNow } from '../hooks/useNow';
import {
  agentMissing,
  countByStatus,
  counting,
  grownSinceLoad,
  LIVE_STATUS,
  LIVE_STATUS_ORDER,
  lastSeenText,
  sortLive,
} from '../lib/liveStatus';
import { elapsedSec, serverNowFrom } from '../lib/timer';
import { formatClock, formatHours, formatTime } from '../lib/time';
import { WORK_TYPE_BADGE } from '../lib/labels';
import { useRealtimeConnected } from '../realtime/RealtimeProvider';
import { Badge, ErrorBox, Notice, Spinner, StatTile, type Tone } from './ui';

/**
 * The counts by status and one card per employee (owner: everyone; a sub-admin: their
 * departments). `children` sits between the counts and the cards.
 */
export function LiveBoard({
  live,
  cardHref,
  empty,
  children,
}: {
  live: UseQueryResult<LiveList>;
  cardHref: (userId: string) => string;
  empty: ReactNode;
  children?: ReactNode;
}) {
  const connected = useRealtimeConnected();
  const now = useNow();
  const serverNow = live.data ? serverNowFrom(live.data.serverTime, live.dataUpdatedAt, now) : now;
  const grown = live.data ? grownSinceLoad(live.data.serverTime, serverNow) : 0;
  const employees = live.data ? sortLive(live.data.employees) : [];
  const counts = countByStatus(employees);

  return (
    <>
      {!connected && live.data && (
        <Notice tone="grey">
          Live updates paused. Reconnecting… (the page still refreshes every 30 s)
        </Notice>
      )}
      <dl
        className="grid grid-cols-2 gap-2 sm:grid-cols-5 md:max-w-3xl"
        aria-label="Team members by status"
      >
        {/* Tinted like the status badges when anyone is in that status (Idle amber, Working
            green, On break blue). */}
        {LIVE_STATUS_ORDER.map((status) => (
          <StatTile
            key={status}
            label={LIVE_STATUS[status].label}
            value={live.data ? String(counts[status]) : '…'}
            tone={live.data && counts[status] > 0 ? LIVE_STATUS[status].tone : 'grey'}
            testId={`count-${status}`}
          />
        ))}
      </dl>
      {children}
      {live.isPending && <Spinner label="Loading live status…" />}
      <ErrorBox error={live.error} />
      {live.data && employees.length === 0 && empty}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {employees.map((e) => (
          <li key={e.userId}>
            <LiveCard
              employee={e}
              to={cardHref(e.userId)}
              serverNow={serverNow}
              grown={grown}
              now={now}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

/** The card's left edge in the status colour (Working green, Idle amber, On break blue). */
const STATUS_EDGE: Record<Tone, string> = {
  green: 'border-l-green-600',
  amber: 'border-l-amber-500',
  blue: 'border-l-blue-600',
  grey: 'border-l-gray-300',
  red: 'border-l-red-600',
};

function LiveCard({
  employee: e,
  to,
  serverNow,
  grown,
  now,
}: {
  employee: LiveEmployee;
  to: string;
  serverNow: number;
  grown: number;
  now: number;
}) {
  const missing = agentMissing(e);
  const status = LIVE_STATUS[e.status];
  return (
    <Link
      to={to}
      data-testid="live-card"
      data-status={e.status}
      className={`block rounded-xl border border-l-4 bg-white p-3 shadow-sm transition-shadow hover:shadow-md ${STATUS_EDGE[status.tone]} ${missing ? 'border-red-400 ring-1 ring-red-400' : 'border-gray-200'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold break-words text-gray-900">{e.name}</p>
          <p className="text-sm text-gray-600">{e.jobRole ?? 'No role'}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          {WORK_TYPE_BADGE[e.workType] && <Badge tone="grey">{WORK_TYPE_BADGE[e.workType]}</Badge>}
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
      </div>
      {missing && (
        <p className="mt-2 text-sm font-medium text-red-800">
          Agent not running{e.session?.countedFrom === null && ': time not counted'}
        </p>
      )}
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-gray-600">Session</dt>
        <dd className="font-mono text-gray-900">
          {e.session?.countedFrom
            ? formatClock(elapsedSec(e.session.countedFrom, serverNow))
            : e.session
              ? 'Not counted'
              : '—'}
        </dd>
        <dt className="text-gray-600">Today</dt>
        <dd className="text-gray-900">{formatHours(e.todaySec + (counting(e) ? grown : 0))}</dd>
        {/* A field worker has no desktop agent to be "seen" by. */}
        {e.workType !== 'FIELD' && (
          <>
            <dt className="text-gray-600">Last seen</dt>
            <dd className="text-gray-900">{lastSeenText(e.lastSeenAt, now)}</dd>
          </>
        )}
        {e.lastIdle && (
          <>
            <dt className="text-gray-600">Last idle</dt>
            <dd className="text-gray-900">
              {IDLE_REASON_LABELS[e.lastIdle.reason]} ({formatTime(e.lastIdle.at)})
            </dd>
          </>
        )}
      </dl>
    </Link>
  );
}
