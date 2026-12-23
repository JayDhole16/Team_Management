import {
  describeAlert,
  IDLE_REASON_LABELS,
  quietReason,
  TAMPER_KIND_LABELS,
  TamperKindSchema,
  WorkdayAlertKindSchema,
  workdayAlertText,
  workdayAlertTitle,
  type Alert,
  type AlertKind,
} from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { ackAlert, fetchOpenAlertCount } from '../api/alerts';
import { fetchLive } from '../api/live';
import { ackTeamAlert } from '../api/team';
import { approveBreakRequest, rejectBreakRequest } from '../api/workday';
import { formatDateTime } from '../lib/time';
import { useAlertSound } from '../realtime/AlertSoundProvider';
import {
  ALERTS_KEY,
  LIVE_KEY,
  OPEN_ALERTS_KEY,
  TEAM_ALERTS_KEY,
  TEAM_OPEN_ALERTS_KEY,
} from '../realtime/effects';
import { Badge, Button, Card, ErrorBox } from './ui';

/** Owner: number of open (unacknowledged) alerts. Live events refresh it; polling is a fallback. */
export function useOpenAlertCount() {
  return useQuery({
    queryKey: OPEN_ALERTS_KEY,
    queryFn: fetchOpenAlertCount,
    refetchInterval: 60_000,
  });
}

/** Owner: the live board. Live events refresh it; polling catches anything missed. */
export function useLive() {
  return useQuery({ queryKey: LIVE_KEY, queryFn: fetchLive, refetchInterval: 30_000 });
}

/** Whose alert pages: the owner's (every alert) or a sub-admin's (their departments, Phase 13). */
export type AlertScope = 'owner' | 'team';

const ALERT_LIST_KEYS: Record<AlertScope, string[]> = {
  owner: [ALERTS_KEY[0], OPEN_ALERTS_KEY[0]],
  team: [TEAM_ALERTS_KEY[0], TEAM_OPEN_ALERTS_KEY[0]],
};

export function useInvalidateAlerts(scope: AlertScope = 'owner') {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        ALERT_LIST_KEYS[scope].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ),
    [queryClient, scope],
  );
}

/** What happened, in plain words (server text only, rendered as text). */
function alertHeadline(alert: Alert): string {
  if (alert.kind === 'IDLE' || alert.kind === 'TAMPER' || alert.kind === 'WORKDAY') {
    return alert.employeeName ?? 'A team member';
  }
  return 'Security alert';
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The open-alert badge. */
export const ALERT_KIND_BADGE: Record<AlertKind, string> = {
  IDLE: 'Idle',
  SECURITY: 'Security',
  TAMPER: 'Restricted mode',
  WORKDAY: 'Working hours',
};

function alertDetail(alert: Alert): string {
  if (alert.kind === 'IDLE' && alert.idleReason) {
    const reason = IDLE_REASON_LABELS[alert.idleReason];
    // e.g. "(screen locked)", written by the server.
    const note = alert.message ? ` (${alert.message})` : '';
    return capitalize(reason) + note;
  }
  if (alert.kind === 'TAMPER') {
    const kind = TamperKindSchema.safeParse(alert.tamperKind);
    const what = kind.success ? TAMPER_KIND_LABELS[kind.data] : 'restricted mode problem';
    // e.g. "(Signed in on a Windows computer)", written by the server or the agent: plain text.
    const note = alert.message ? ` (${alert.message})` : '';
    return capitalize(what) + note;
  }
  if (alert.kind === 'WORKDAY') {
    const kind = WorkdayAlertKindSchema.safeParse(alert.workdayKind);
    if (kind.success) {
      // e.g. "Break ran over: still on a 30 min break 5 min after it should have ended".
      // A part-timer's own day: "Day past 5 hours: more than 5 hours at work…".
      const text = workdayAlertText(kind.data, alert.workdayMinutes, alert.workdayTargetMinutes);
      return `${workdayAlertTitle(kind.data, alert.workdayTargetMinutes)}: ${text}`;
    }
  }
  return describeAlert(alert);
}

const REQUEST_OUTCOME: Partial<Record<string, string>> = {
  APPROVED: 'Approved',
  USED: 'Approved (taken)',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled by the team member',
  EXPIRED: 'Not answered before the day ended',
};

/**
 * Phase 16: an extra-break request. The owner (never a sub-admin) sees the minutes asked for
 * and approves or rejects it; afterwards the card says what happened.
 */
function BreakRequestActions({ alert, scope }: { alert: Alert; scope: AlertScope }) {
  const invalidate = useInvalidateAlerts(scope);
  const request = alert.breakRequest;
  const decide = useMutation({
    mutationFn: (approve: boolean) =>
      request
        ? approve
          ? approveBreakRequest(request.id)
          : rejectBreakRequest(request.id)
        : Promise.reject(new Error('No request')),
    onSettled: invalidate,
  });
  if (!request) return null;
  if (request.status !== 'PENDING') {
    const outcome = REQUEST_OUTCOME[request.status] ?? request.status;
    return (
      <p className="text-sm text-gray-700" data-testid="break-request-outcome">
        {outcome}
        {request.decidedByName &&
        (request.status === 'APPROVED' ||
          request.status === 'USED' ||
          request.status === 'REJECTED')
          ? ` by ${request.decidedByName}`
          : ''}
        {request.decidedAt ? ` at ${formatDateTime(request.decidedAt)}` : ''}
      </p>
    );
  }
  if (scope !== 'owner') return null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-gray-900">Extra break asked: {request.minutes} min</p>
      <ErrorBox error={decide.error} />
      <div className="flex flex-wrap gap-2">
        <Button
          loading={decide.isPending && decide.variables}
          disabled={decide.isPending}
          onClick={() => decide.mutate(true)}
        >
          Approve {request.minutes} min
        </Button>
        <Button
          variant="danger"
          loading={decide.isPending && !decide.variables}
          disabled={decide.isPending}
          onClick={() => decide.mutate(false)}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}

export function AlertCard({ alert, scope = 'owner' }: { alert: Alert; scope?: AlertScope }) {
  const invalidate = useInvalidateAlerts(scope);
  const ack = useMutation({
    mutationFn: () => (scope === 'team' ? ackTeamAlert(alert.id) : ackAlert(alert.id)),
    onSuccess: invalidate,
  });
  const open = alert.ownerAckAt === null;
  // A waiting extra-break request is answered with Approve or Reject, not acknowledged.
  const waitingRequest = alert.breakRequest?.status === 'PENDING';
  return (
    // Red until acknowledged (needs you now); afterwards a plain card with a green "Acknowledged".
    <Card
      className={`space-y-2 border-l-4 ${open ? 'border-red-300 border-l-red-600 bg-red-50' : 'border-l-green-600'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2" data-alert-open={open}>
        <div className="min-w-0">
          <p className={`font-semibold break-words ${open ? 'text-red-900' : 'text-gray-900'}`}>
            {alertHeadline(alert)}
          </p>
          <p className="text-sm break-words text-gray-800">{alertDetail(alert)}</p>
          <p className="text-xs text-gray-600">{formatDateTime(alert.at)}</p>
          {quietReason(alert) && <p className="text-xs text-gray-600">{quietReason(alert)}</p>}
          {alert.ownerAckAt && alert.ackByName && (
            <p className="text-xs text-gray-600">
              Acknowledged by {alert.ackByName} at {formatDateTime(alert.ownerAckAt)}
            </p>
          )}
          {alert.employeeAckAt && (
            <p className="text-xs text-gray-600">
              {alert.employeeName ?? 'The team member'} answered &ldquo;Are you there?&rdquo; at{' '}
              {formatDateTime(alert.employeeAckAt)}
            </p>
          )}
        </div>
        {open ? (
          <span className="flex flex-wrap items-center gap-1">
            <Badge tone="red">{ALERT_KIND_BADGE[alert.kind]}</Badge>
            <Badge tone="red">
              {waitingRequest ? 'Waiting for your answer' : 'Not acknowledged'}
            </Badge>
          </span>
        ) : (
          <Badge tone="green">✓ Acknowledged</Badge>
        )}
      </div>
      {alert.breakRequest && <BreakRequestActions alert={alert} scope={scope} />}
      <ErrorBox error={ack.error} />
      {open && !waitingRequest && (
        <Button loading={ack.isPending} onClick={() => ack.mutate()}>
          Acknowledge
        </Button>
      )}
    </Card>
  );
}

/**
 * The header control: browsers play sound only after a click on the page, so the owner taps
 * "Enable alerts" once per page load (it says "Tap to turn sound back on" after a reload).
 */
export function SoundButton({ compact = false }: { compact?: boolean }) {
  const sound = useAlertSound();
  const [failed, setFailed] = useState(false);
  const enable = () => {
    void sound.enable().then((ok) => setFailed(!ok));
  };
  // Compact = in the navy top bar: light text and outlines that read on navy.
  if (sound.state === 'on') {
    return (
      <button
        type="button"
        onClick={sound.test}
        className={
          compact
            ? 'inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-green-300 hover:bg-white/10'
            : 'inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-green-800 hover:bg-green-50'
        }
        title="Alert sound is on. Tap to hear a test beep."
        data-testid="sound-on"
      >
        Sound on{compact ? '' : ' · Test'}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      {compact ? (
        <button
          type="button"
          onClick={enable}
          className={`inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold ${sound.state === 'wanted' ? 'bg-amber-400 text-amber-950 hover:bg-amber-300' : 'border border-white/30 text-white hover:bg-white/10'}`}
        >
          {sound.state === 'wanted' ? 'Tap to turn sound back on' : 'Enable alerts'}
        </button>
      ) : (
        <Button variant={sound.state === 'wanted' ? 'primary' : 'secondary'} onClick={enable}>
          {sound.state === 'wanted' ? 'Tap to turn sound back on' : 'Enable alerts'}
        </Button>
      )}
      {failed && (
        <span className={`text-xs ${compact ? 'text-red-300' : 'text-red-700'}`}>
          This browser cannot play sound.
        </span>
      )}
    </span>
  );
}

/** Larger version for the Live and Alerts pages, with what it does and a way to turn it off. */
export function SoundPanel({ team = false }: { team?: boolean }) {
  const sound = useAlertSound();
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Alert sound</h2>
      {sound.state === 'on' ? (
        <>
          <p className="text-sm text-gray-700">
            {team
              ? 'On. This page beeps when an idle, restricted mode or working-hours alert of your team comes in, while it is open (and the phone is unlocked).'
              : 'On. This page beeps when an idle, security, restricted mode or working-hours alert (or an extra-break request) comes in, while it is open (and the phone is unlocked).'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={sound.test}>
              Test sound
            </Button>
            <Button variant="ghost" onClick={sound.disable}>
              Turn sound off
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-gray-700">
            Browsers play sound only after you tap the page. Tap once to hear alerts here; set your
            volume with the test beep.
          </p>
          <SoundButton />
        </>
      )}
    </Card>
  );
}
