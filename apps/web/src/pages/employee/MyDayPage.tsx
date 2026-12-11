import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DayStatus, StopSessionBody } from '@lk/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { fetchTodayHours } from '../../api/reports';
import { endDay, startSession, stopSession } from '../../api/sessions';
import { useAuth, useUser } from '../../auth/AuthProvider';
import { authSession } from '../../auth/session';
import {
  FieldConsentCard,
  FieldDayCard,
  LocatingNotice,
  MY_FIELD_DAY_KEY,
  useLocationReader,
  useMyConsent,
} from '../../components/FieldDayCard';
import { TrackingCard, useFieldTracker } from '../../components/FieldTracker';
import {
  BreakCountdown,
  BreakPickerModal,
  BreakRequestLine,
  MY_WORKDAY_KEY,
  RulesOffNotice,
  useMyWorkday,
  WorkdayNoticesCard,
} from '../../components/BreakViews';
import { Stat } from '../../components/HoursViews';
import { WORKING_ON_KEY, WorkingOnCard } from '../../components/WorkingOnCard';
import {
  Badge,
  Button,
  Card,
  ErrorBox,
  Modal,
  Notice,
  Spinner,
  type Tone,
} from '../../components/ui';
import { useNow } from '../../hooks/useNow';
import { formatClock, formatHours, formatTime, istDate } from '../../lib/time';
import { nextTask } from '../../lib/tasks';
import { agentRunning, liveTotals, serverNowFrom } from '../../lib/timer';
import { PriorityBadge, TaskStatusBadge } from '../../components/TaskViews';
import { useMyTasks } from './MyTasksPage';

export const MY_TODAY_KEY = ['my-today'] as const;

const DAY_BADGE: Record<DayStatus, { label: string; tone: Tone }> = {
  NOT_STARTED: { label: 'Not started', tone: 'grey' },
  WORKING: { label: 'Working', tone: 'green' },
  PAUSED: { label: 'On break', tone: 'blue' },
  ENDED: { label: 'Day ended', tone: 'grey' },
};

/**
 * Large session timer with Start day, Stop (break), Resume and End day (decided with the user
 * 2026-10-21: nothing starts by itself at login). The timer is derived from the server's
 * `countedFrom` and `serverTime`; a page reload shows the same time. Time counts only while the
 * desktop agent runs (decided 2026-12-08): until it joins, the timer stays at zero.
 *
 * Phase 15: a field worker has no desktop agent (hours count from Start day); the page reads the
 * location only when they press Start day, Start work again or End day, and shows check-ins. A
 * freelancer picks the task they are working on.
 */
export function MyDayPage() {
  const user = useUser();
  const queryClient = useQueryClient();
  const { notice } = useAuth().snapshot;
  const today = useQuery({
    queryKey: MY_TODAY_KEY,
    queryFn: () => fetchTodayHours(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const now = useNow();
  const isField = user.workType === 'FIELD';
  const isFreelancer = user.workType === 'FREELANCER';
  const consent = useMyConsent(isField);
  const consentNeeded = isField && consent.data?.accepted === false;
  const reader = useLocationReader();
  // 2026-12-11: a field worker's route is measured while working with this page open (consent v7).
  const tracker = useFieldTracker(
    isField && consent.data?.accepted === true && !!today.data?.openSession,
  );
  // Phase 16: Office and Field workers pick a break; freelancers keep the plain stop.
  const workday = useMyWorkday(!isFreelancer);
  const rules = workday.data?.rulesOn ? workday.data : null;

  const [confirm, setConfirm] = useState<'end' | 'restart' | 'break' | null>(null);
  const afterChange = async () => {
    setConfirm(null);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: MY_TODAY_KEY }),
      queryClient.invalidateQueries({ queryKey: MY_WORKDAY_KEY }),
      queryClient.invalidateQueries({ queryKey: ['my-hours'] }),
      queryClient.invalidateQueries({ queryKey: MY_FIELD_DAY_KEY }),
      queryClient.invalidateQueries({ queryKey: WORKING_ON_KEY }),
    ]);
  };
  const stop = useMutation({
    mutationFn: (body?: StopSessionBody) => stopSession(body),
    onSuccess: async () => {
      resume.reset();
      end.reset();
      await afterChange();
    },
    // A choice may have stopped fitting meanwhile: show the server's current picker.
    onError: () => queryClient.invalidateQueries({ queryKey: MY_WORKDAY_KEY }),
  });
  const resume = useMutation({
    // `atDayStart`: Start day or Start work again (a field worker's location is saved), not Resume.
    mutationFn: async (atDayStart: boolean) =>
      startSession(isField && atDayStart ? { location: await reader.read() } : undefined),
    onSuccess: async () => {
      stop.reset();
      end.reset();
      authSession.clearNotice();
      await afterChange();
    },
  });
  const end = useMutation({
    mutationFn: async () => endDay(isField ? { location: await reader.read() } : undefined),
    onSuccess: async () => {
      stop.reset();
      resume.reset();
      await afterChange();
    },
  });

  // After India midnight "today" is a new day: fetch fresh totals instead of growing old ones.
  const reportDate = today.data?.date;
  const currentDate = today.data
    ? istDate(serverNowFrom(today.data.serverTime, today.dataUpdatedAt, now))
    : undefined;
  const { refetch } = today;
  useEffect(() => {
    if (reportDate && currentDate && reportDate !== currentDate) void refetch();
  }, [reportDate, currentDate, refetch]);

  if (today.isPending) return <Spinner label="Loading your day…" />;
  // A failed background refetch keeps the last data: keep the timer and show a small warning.
  if (!today.data) return <ErrorBox error={today.error} />;

  const report = today.data;
  const totals = liveTotals(report, today.dataUpdatedAt, now);
  const working = totals.sessionSec !== null;
  const dayStatus: DayStatus = working ? 'WORKING' : report.day.status;
  const badge = DAY_BADGE[dayStatus];
  const serverNowMs = serverNowFrom(report.serverTime, today.dataUpdatedAt, now);
  const agentOk = agentRunning(report.openSession?.lastHeartbeatAt ?? null, serverNowMs);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">My Day</h1>
      {notice && <Notice tone="amber">{notice}</Notice>}
      {today.isError && (
        <Notice tone="amber">Could not refresh your hours. Retrying automatically.</Notice>
      )}
      {consentNeeded && <FieldConsentCard />}
      {workday.data && <RulesOffNotice state={workday.data} />}
      <Card className="text-center">
        <div className="mb-2 flex flex-wrap justify-center gap-2">
          <Badge tone={badge.tone}>{badge.label}</Badge>
          {working &&
            !isField &&
            (agentOk ? (
              <Badge tone="green">Agent running</Badge>
            ) : (
              <Badge tone="amber">Desktop agent not running</Badge>
            ))}
          {user.faceEnrolled ? (
            <Badge tone="green">Face enrolled</Badge>
          ) : (
            <Badge tone="grey">Face not enrolled yet</Badge>
          )}
        </div>
        <p className="text-sm text-gray-600">
          {
            {
              NOT_STARTED: 'Your day has not started. Hours count only after you press Start day.',
              WORKING: 'This session',
              PAUSED: 'Your session is stopped',
              ENDED: report.day.endedAt
                ? `You ended your day at ${formatTime(report.day.endedAt)}.`
                : 'You ended your day.',
            }[dayStatus]
          }
        </p>
        <p
          data-testid="session-timer"
          className="my-2 font-mono text-5xl font-bold text-gray-900 tabular-nums"
          aria-live="off"
        >
          {working ? formatClock(totals.sessionSec ?? 0) : '--:--:--'}
        </p>
        {dayStatus === 'PAUSED' && rules && (
          <BreakCountdown state={rules} receivedAt={workday.dataUpdatedAt} now={now} />
        )}
        {dayStatus === 'ENDED' && (
          <p className="text-sm font-medium text-gray-900">
            Today you worked {formatHours(totals.todaySec)}.
          </p>
        )}
        <ErrorBox error={(confirm === 'break' ? null : stop.error) ?? resume.error ?? end.error} />
        <div className="mx-auto mt-3 flex max-w-xs flex-col gap-2">
          {dayStatus === 'NOT_STARTED' && !consentNeeded && (
            <Button
              className="w-full"
              loading={resume.isPending}
              onClick={() => resume.mutate(true)}
            >
              Start day
            </Button>
          )}
          {dayStatus === 'WORKING' &&
            (rules ? (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => {
                  stop.reset();
                  setConfirm('break');
                  void workday.refetch();
                }}
              >
                Take a break
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="w-full"
                loading={stop.isPending}
                // While the day's rules are still loading, wait: a plain stop would skip the picker.
                disabled={!isFreelancer && workday.isPending}
                onClick={() => stop.mutate(undefined)}
              >
                Stop session (break)
              </Button>
            ))}
          {dayStatus === 'PAUSED' && !consentNeeded && (
            <Button
              className="w-full"
              loading={resume.isPending}
              onClick={() => resume.mutate(false)}
            >
              Resume
            </Button>
          )}
          {(dayStatus === 'WORKING' || dayStatus === 'PAUSED') && (
            <Button variant="secondary" className="w-full" onClick={() => setConfirm('end')}>
              End day
            </Button>
          )}
          {dayStatus === 'ENDED' && !consentNeeded && (
            <Button variant="secondary" className="w-full" onClick={() => setConfirm('restart')}>
              Start work again
            </Button>
          )}
        </div>
        {rules && dayStatus === 'WORKING' && <BreakRequestLine state={rules} />}
        {isField && (
          <div className="mt-3">
            <LocatingNotice locating={reader.locating} problem={reader.problem} />
          </div>
        )}
        {working && !isField && totals.waitingForAgent && (
          <div className="mt-3" data-testid="waiting-for-agent">
            <Notice tone="amber">
              Your time is not counted yet. Open Leaders Key Agent on your computer: your time
              counts only while it is running.
            </Notice>
          </div>
        )}
        {working && !isField && !totals.waitingForAgent && !agentOk && (
          <p className="mt-3 text-xs text-gray-600">
            The desktop agent is not running on your computer. Start Leaders Key Agent: time without
            it is not counted.
          </p>
        )}
      </Card>
      <Modal open={confirm === 'end'} title="End your day?" onClose={() => setConfirm(null)}>
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            You worked {formatHours(totals.todaySec)} today. Work stops now. If you need to, you can
            start again later today.
            {isField && ' Your location is saved now.'}
          </p>
          <ErrorBox error={end.error} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button loading={end.isPending} onClick={() => end.mutate()}>
              End day
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
      {rules && (
        <BreakPickerModal
          open={confirm === 'break' && dayStatus === 'WORKING'}
          state={rules}
          onClose={() => setConfirm(null)}
          onStop={(body) => stop.mutate(body)}
          stopping={stop.isPending}
          stopError={stop.error}
          onEndDay={() => setConfirm('end')}
        />
      )}
      <Modal
        open={confirm === 'restart'}
        title="Start work again?"
        onClose={() => setConfirm(null)}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            You already ended your day. Your hours start counting again from now.
            {isField && ' Your location is saved now.'}
          </p>
          <ErrorBox error={resume.error} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button loading={resume.isPending} onClick={() => resume.mutate(true)}>
              Start work again
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
      {isField && <TrackingCard state={tracker} dayStatus={dayStatus} />}
      {isField && <FieldDayCard canCheckIn={dayStatus === 'WORKING' || dayStatus === 'PAUSED'} />}
      {isFreelancer && <WorkingOnCard />}
      {rules && <WorkdayNoticesCard state={rules} />}
      <dl className="grid grid-cols-2 gap-3">
        <Stat label="Today" value={formatHours(totals.todaySec)} />
        <Stat label="This month" value={formatHours(totals.monthSec)} />
      </dl>
      <NextTask />
    </div>
  );
}

/** Shortcut to the task to work on next (docs/SCREENS.md, My Day). */
function NextTask() {
  const tasks = useMyTasks();
  if (!tasks.data) return null;
  const task = nextTask(tasks.data);
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Next task</h2>
      {task ? (
        <Link
          to="/me/tasks"
          className="block rounded-lg border border-gray-200 p-3 hover:bg-gray-50"
        >
          <span className="block font-medium break-words text-gray-900">{task.title}</span>
          <span className="mt-2 flex flex-wrap gap-1">
            <TaskStatusBadge status={task.status} />
            <PriorityBadge priority={task.priority} />
          </span>
        </Link>
      ) : (
        <p className="text-sm text-gray-600">
          Nothing waiting.{' '}
          <Link to="/me/tasks" className="text-blue-800 underline">
            See all my tasks
          </Link>
        </p>
      )}
    </Card>
  );
}
