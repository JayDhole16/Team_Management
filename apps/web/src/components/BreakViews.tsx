import {
  EXTRA_BREAK_MAX_MINUTES,
  EXTRA_BREAK_MIN_MINUTES,
  workdayNoticeText,
  type BreakChoice,
  type StopSessionBody,
  type WorkdayState,
} from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { cancelBreakRequest, fetchWorkday, requestExtraBreak } from '../api/workday';
import { formatCountdown, formatTime } from '../lib/time';
import { serverNowFrom } from '../lib/timer';
import {
  breakLeftText,
  breakPickerView,
  breakStatus,
  choiceLabel,
  parseExtraMinutes,
  rulesOffText,
} from '../lib/workday';
import { Button, Card, ErrorBox, Field, Modal, Notice } from './ui';

/** Phase 16: today's break time, choices, extra-break request and notices. */
export const MY_WORKDAY_KEY = ['my-workday'] as const;

export function useMyWorkday(enabled: boolean) {
  return useQuery({
    queryKey: MY_WORKDAY_KEY,
    queryFn: fetchWorkday,
    enabled,
    // Live events refresh it; polling catches a reminder or an answer that was missed.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * The break picker (Office and Field workers, on days with rules): Lunch 30 min (once) and
 * Tea 15 min (up to twice) while they fit in the hour. When no choice fits: "Your breaks for
 * today are over", with End day or a request to the owner for an extra break (decided with the
 * user 2026-12-10).
 */
export function BreakPickerModal({
  open,
  state,
  onClose,
  onStop,
  stopping,
  stopError,
  onEndDay,
}: {
  open: boolean;
  state: WorkdayState;
  onClose: () => void;
  onStop: (body: StopSessionBody) => void;
  stopping: boolean;
  stopError: unknown;
  onEndDay: () => void;
}) {
  const view = breakPickerView(state);
  const title =
    view.kind === 'choices'
      ? 'Take a break'
      : view.kind === 'over'
        ? 'Your breaks for today are over'
        : 'Extra break';
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <div className="space-y-4">
        {view.kind === 'choices' && (
          <>
            <p className="text-sm text-gray-700" data-testid="break-left">
              {breakLeftText(state.breakLeftSec, state.breakAllowanceSec)}. Your time stops counting
              while you are on a break.
            </p>
            <ErrorBox error={stopError} />
            <div className="flex flex-col gap-2">
              {view.choices.map((choice: BreakChoice) => (
                <Button
                  key={choice}
                  className="w-full"
                  variant={choice === 'LUNCH' ? 'primary' : 'secondary'}
                  loading={stopping}
                  onClick={() => onStop({ breakKind: choice })}
                >
                  {choiceLabel(choice)}
                </Button>
              ))}
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
            </div>
          </>
        )}
        {view.kind === 'over' && <BreaksOver onEndDay={onEndDay} onClose={onClose} />}
        {view.kind === 'waiting' && (
          <WaitingForOwner
            requestId={view.request.id}
            minutes={view.request.minutes}
            onClose={onClose}
          />
        )}
        {view.kind === 'approved' && (
          <>
            <p className="text-sm text-gray-700">
              The owner approved an extra break of {view.request.minutes} min. Your time stops
              counting while you are on it. You can use it once, today.
            </p>
            <ErrorBox error={stopError} />
            <div className="flex flex-col gap-2">
              <Button
                className="w-full"
                loading={stopping}
                onClick={() => onStop({ breakKind: 'EXTRA' })}
              >
                Start approved break
              </Button>
              <Button variant="ghost" onClick={onClose}>
                Not now
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** No choice fits: End day, or ask the owner for an extra break of the minutes typed. */
function BreaksOver({ onEndDay, onClose }: { onEndDay: () => void; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState('15');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const send = useMutation({
    mutationFn: requestExtraBreak,
    onSettled: () => queryClient.invalidateQueries({ queryKey: MY_WORKDAY_KEY }),
  });
  const submit = () => {
    const parsed = parseExtraMinutes(text, EXTRA_BREAK_MIN_MINUTES, EXTRA_BREAK_MAX_MINUTES);
    if (!parsed.ok) {
      setFieldError(parsed.message);
      return;
    }
    setFieldError(undefined);
    send.mutate(parsed.minutes);
  };
  if (!asking) {
    return (
      <>
        <p className="text-sm text-gray-700">
          You have used your 1 hour of breaks today. If you want an extra break, ask the owner: you
          can take it only after they approve it. Or end your day.
        </p>
        <div className="flex flex-col gap-2">
          <Button className="w-full" onClick={() => setAsking(true)}>
            Ask for an extra break
          </Button>
          <Button variant="secondary" className="w-full" onClick={onEndDay}>
            End day
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </>
    );
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field
        label="How many minutes?"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={fieldError}
        hint={`From ${EXTRA_BREAK_MIN_MINUTES} to ${EXTRA_BREAK_MAX_MINUTES} minutes. The owner sees this and approves or rejects it.`}
      />
      <ErrorBox error={send.error} />
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button type="submit" loading={send.isPending}>
          Send to the owner
        </Button>
        <Button variant="secondary" onClick={() => setAsking(false)}>
          Back
        </Button>
      </div>
    </form>
  );
}

function WaitingForOwner({
  requestId,
  minutes,
  onClose,
}: {
  requestId: string;
  minutes: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => cancelBreakRequest(requestId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: MY_WORKDAY_KEY }),
  });
  return (
    <>
      <p className="text-sm text-gray-700">
        Your request for an extra break of {minutes} min is waiting for the owner. Keep working
        until they answer; you will see their answer here.
      </p>
      <ErrorBox error={cancel.error} />
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button variant="secondary" loading={cancel.isPending} onClick={() => cancel.mutate()}>
          Cancel request
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Keep working
        </Button>
      </div>
    </>
  );
}

/** One line under the session buttons about an open request (no modal needed to see it). */
export function BreakRequestLine({ state }: { state: WorkdayState }) {
  const request = state.request;
  if (!request) return null;
  return (
    <div className="mt-3" data-testid="break-request-line">
      {request.status === 'PENDING' ? (
        <Notice tone="blue">
          Extra break ({request.minutes} min) asked at {formatTime(request.requestedAt)}: waiting
          for the owner.
        </Notice>
      ) : (
        <Notice tone="green">
          The owner approved your extra break ({request.minutes} min). Press Take a break, then
          Start approved break, when you go.
        </Notice>
      )}
    </div>
  );
}

/** While on a break: what it is, when it ends, and the time left or how far over it is. */
export function BreakCountdown({
  state,
  receivedAt,
  now,
}: {
  state: WorkdayState;
  receivedAt: number;
  now: number;
}) {
  if (!state.currentBreak) return null;
  const status = breakStatus(state.currentBreak, serverNowFrom(state.serverTime, receivedAt, now));
  return (
    <div className="mt-2" data-testid="break-status">
      <p className="text-sm font-medium text-gray-900">{status.title}</p>
      {status.leftSec !== null &&
        (status.overMin > 0 || status.leftSec === 0 ? (
          <p className="text-sm font-medium text-amber-800">
            {status.overMin > 0
              ? `Over by ${status.overMin} min. Please resume work.`
              : 'Your break time is up. Please resume work.'}
          </p>
        ) : (
          <p className="font-mono text-sm text-gray-700 tabular-nums">
            {formatCountdown(status.leftSec)} left
          </p>
        ))}
    </div>
  );
}

/** Today is a holiday, paid leave or a Sunday: no break times or day alerts. */
export function RulesOffNotice({ state }: { state: WorkdayState }) {
  const text = rulesOffText(state);
  if (!text) return null;
  return <Notice tone="blue">{text}</Notice>;
}

/** Today's notices (8 hours done, past 9 hours, break time up, the owner's answers). */
export function WorkdayNoticesCard({ state }: { state: WorkdayState }) {
  if (state.notices.length === 0) return null;
  // Newest first; at most five.
  const notices = [...state.notices].reverse().slice(0, 5);
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Today&rsquo;s reminders</h2>
      <ul className="space-y-2" data-testid="workday-notices">
        {notices.map((n) => {
          const text = workdayNoticeText(n);
          return (
            <li key={n.key} className="text-sm">
              <span className="font-medium text-gray-900">{text.title}</span>{' '}
              <span className="text-gray-600">· {formatTime(n.at)}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
