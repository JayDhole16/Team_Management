import { TASK_STATUSES } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { listAlerts } from '../../api/alerts';
import { listCodes } from '../../api/codes';
import { listEmployees } from '../../api/employees';
import { listTasks } from '../../api/tasks';
import { listUpdates } from '../../api/updates';
import { useUser } from '../../auth/AuthProvider';
import { AlertCard, useLive, useOpenAlertCount } from '../../components/AlertViews';
import { Stat } from '../../components/HoursViews';
import { Icon } from '../../components/icons';
import { InboxLink, RecentUpdates, useUnreadUpdates } from '../../components/UpdateViews';
import { Button, Card, ErrorBox, PageHeader, SectionTitle, TONE_FOR } from '../../components/ui';
import { useOwnerCounts } from '../../layouts/ownerMenu';
import { useNow } from '../../hooks/useNow';
import { TASK_STATUS } from '../../lib/labels';
import {
  countByStatus,
  grownSinceLoad,
  LIVE_STATUS,
  LIVE_STATUS_ORDER,
  teamTodaySec,
} from '../../lib/liveStatus';
import { formatHours } from '../../lib/time';
import { serverNowFrom } from '../../lib/timer';
import { ALERTS_KEY } from '../../realtime/effects';
import { AddEmployeeModal } from './AddEmployeeModal';
import { NEW_PROJECT_LINK_CLASS } from './projects/ProjectsPage';

export function OverviewPage() {
  const user = useUser();
  const [adding, setAdding] = useState(false);
  const live = useLive();
  const openAlerts = useOpenAlertCount();
  const recentAlerts = useQuery({
    queryKey: [ALERTS_KEY[0], 'recent'],
    queryFn: () => listAlerts({ limit: 3 }),
  });
  const now = useNow(30_000);
  const liveCounts = live.data ? countByStatus(live.data.employees) : null;
  const counts = useOwnerCounts();
  const teamToday = live.data
    ? teamTodaySec(
        live.data.employees,
        grownSinceLoad(
          live.data.serverTime,
          serverNowFrom(live.data.serverTime, live.dataUpdatedAt, now),
        ),
      )
    : null;
  const employees = useQuery({
    queryKey: ['employees', { status: 'ACTIVE' }],
    queryFn: () => listEmployees({ status: 'ACTIVE' }),
  });
  const codes = useQuery({ queryKey: ['codes'], queryFn: listCodes, refetchInterval: 10_000 });
  const waiting = codes.data?.filter((c) => c.status === 'ACTIVE' || c.status === 'CLAIMED').length;
  const tasks = useQuery({
    queryKey: ['tasks', {}],
    queryFn: () => listTasks(),
    refetchInterval: 30_000,
  });
  const unread = useUnreadUpdates();
  const recent = useQuery({
    queryKey: ['updates', 'recent'],
    queryFn: () => listUpdates({ limit: 3 }),
    refetchInterval: 30_000,
  });

  const alertCount = openAlerts.data?.count;
  const updateCount = unread.data?.count;
  const n = (v: number | undefined) => (v === undefined ? '…' : String(v));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Hello, ${user.name} 👋`}
        description="What needs you first, then how the team is doing today."
        actions={
          <>
            <Link to="/owner/projects/new" className={`${NEW_PROJECT_LINK_CLASS} gap-2`}>
              <Icon name="plusCircle" />
              New project
            </Link>
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <Icon name="userPlus" className="mr-2 h-5 w-5" />
              Add new team member
            </Button>
          </>
        }
      />

      {/* Red: needs you now. Green: new to read. Amber: waiting for an answer. */}
      <section aria-labelledby="attention-heading" className="space-y-2">
        <SectionTitle id="attention-heading">Needs your attention</SectionTitle>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Stat
            label="Open alerts"
            icon="bell"
            value={n(alertCount)}
            tone={alertCount === undefined ? 'grey' : alertCount > 0 ? TONE_FOR.alert : 'green'}
            hint={alertCount === 0 ? 'All clear' : 'Acknowledge them on Alerts'}
            to="/owner/alerts"
          />
          <Stat
            label="Unread updates"
            icon="mail"
            value={n(updateCount)}
            tone={updateCount ? TONE_FOR.newMessage : 'grey'}
            to="/owner/updates"
          />
          <Stat
            label="Unread messages"
            icon="chat"
            value={n(counts.unreadChats)}
            tone={counts.unreadChats ? TONE_FOR.newMessage : 'grey'}
            to="/owner/chats"
          />
          <Stat
            label="Client requests waiting"
            icon="clients"
            value={n(counts.pendingRequests)}
            tone={counts.pendingRequests ? TONE_FOR.waiting : 'grey'}
            to="/owner/clients"
          />
          <Stat
            label="Invites waiting"
            icon="mail"
            value={n(waiting)}
            tone={waiting ? TONE_FOR.info : 'grey'}
            to="/owner/invites"
          />
        </dl>
      </section>

      <section aria-labelledby="live-heading" className="space-y-2">
        <SectionTitle id="live-heading">
          <Link to="/owner/live" className="text-blue-800 underline-offset-2 hover:underline">
            Live status
          </Link>
        </SectionTitle>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {LIVE_STATUS_ORDER.map((status) => (
            <Stat
              key={status}
              label={LIVE_STATUS[status].label}
              icon={LIVE_STATUS[status].icon}
              value={liveCounts ? String(liveCounts[status]) : '…'}
              tone={liveCounts && liveCounts[status] > 0 ? LIVE_STATUS[status].tone : 'grey'}
            />
          ))}
        </dl>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Stat
            label="Team hours today"
            icon="clock"
            value={teamToday === null ? '…' : formatHours(teamToday)}
          />
          <Stat
            label="Active team members"
            icon="clients"
            value={employees.data ? String(employees.data.length) : '…'}
            to="/owner/employees"
          />
        </dl>
      </section>

      <section aria-labelledby="tasks-heading" className="space-y-2">
        <SectionTitle id="tasks-heading">
          <Link to="/owner/tasks" className="text-blue-800 underline-offset-2 hover:underline">
            Tasks
          </Link>
        </SectionTitle>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {TASK_STATUSES.map((status) => {
            const count = tasks.data?.filter((t) => t.status === status).length;
            return (
              <Stat
                key={status}
                label={TASK_STATUS[status].label}
                icon={TASK_STATUS[status].icon}
                value={n(count)}
                tone={TASK_STATUS[status].tone}
              />
            );
          })}
        </dl>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {recentAlerts.data && recentAlerts.data.items.length > 0 && (
          <Card className="space-y-2">
            <h2 className="font-semibold">Recent alerts</h2>
            <ul className="space-y-2">
              {recentAlerts.data.items.map((a) => (
                <li key={a.id}>
                  <AlertCard alert={a} />
                </li>
              ))}
            </ul>
            <Link
              to="/owner/alerts"
              className="inline-flex min-h-11 items-center text-sm text-blue-800"
            >
              Open alerts
            </Link>
          </Card>
        )}
        {recent.data && recent.data.items.length > 0 && (
          <Card>
            <h2 className="font-semibold">Recent updates</h2>
            <RecentUpdates updates={recent.data.items} showName />
            <InboxLink>Open updates</InboxLink>
          </Card>
        )}
      </div>
      <ErrorBox
        error={
          live.error ??
          openAlerts.error ??
          recentAlerts.error ??
          employees.error ??
          codes.error ??
          tasks.error ??
          recent.error ??
          unread.error
        }
      />
      <Link
        to="/owner/employees"
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-semibold shadow-sm hover:border-blue-300"
      >
        <Icon name="clients" className="h-5 w-5 text-blue-700" />
        See team members
      </Link>
      <AddEmployeeModal open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
