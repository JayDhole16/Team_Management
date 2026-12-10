import {
  CONSENT_TEXT,
  CONSENT_VERSION,
  EXTRA_BREAK_MAX_MINUTES,
  EXTRA_BREAK_MIN_MINUTES,
  type IdleReason,
} from '@lk/shared';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  BREAKS_OVER_TEXT,
  breakLeftLine,
  breakLine,
  breakOffer,
  choiceLabel,
  formatIstTime,
} from '../shared/break-text';
import type { AgentViewState } from '../shared/ipc-contract';
import { QUIT_WITH_FILTER, quitStopsWebsites, restrictionLine } from '../shared/restriction-text';
import { formatClock, formatDuration, sessionSeconds, viewDayStatus } from '../shared/timer';

/** The agent's state from the main process; null until the first answer. */
function useAgentState(): AgentViewState | null {
  const [state, setState] = useState<AgentViewState | null>(null);
  useEffect(() => {
    const off = window.agent.onState(setState);
    void window.agent.getState().then(setState);
    return off;
  }, []);
  return state;
}

function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** IPC calls reject only when the main process refused the input; the state carries errors. */
function call(action: () => Promise<void>) {
  void action().catch(() => undefined);
}

export function App() {
  const state = useAgentState();
  if (!state) return <p className="p-6 text-sm text-gray-600">Loading…</p>;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <h1 className="font-semibold">Leaders Key Agent</h1>
        {state.screen === 'home' && <ConnectionBadge state={state} />}
      </header>
      <main className="flex-1 p-4">
        {state.screen === 'consent' && <ConsentScreen />}
        {state.screen === 'login' && <LoginScreen state={state} />}
        {state.screen === 'home' && <HomeScreen state={state} />}
        {state.screen === 'signed-out' && <SignedOutScreen />}
        {state.screen === 'outdated' && <OutdatedScreen message={state.message} />}
      </main>
      <footer className="px-4 pb-3 text-xs text-gray-500">
        Version {state.agentVersion} · {state.serverUrl}
      </footer>
    </div>
  );
}

function ConnectionBadge({ state }: { state: AgentViewState }) {
  if (state.connection === 'offline') {
    return (
      <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900">
        Offline{state.queued > 0 ? ` · ${state.queued} waiting` : ''}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-900">
      Connected
    </span>
  );
}

function Button({
  children,
  onClick,
  disabled,
  tone = 'primary',
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  tone?: 'primary' | 'secondary' | 'danger';
  type?: 'button' | 'submit';
}) {
  const tones = {
    primary: 'bg-blue-700 text-white hover:bg-blue-800',
    secondary: 'border border-gray-300 bg-white text-gray-900 hover:bg-gray-100',
    danger: 'bg-red-700 text-white hover:bg-red-800',
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`min-h-11 w-full rounded-md px-4 font-medium disabled:opacity-50 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

function Message({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
      {text}
    </p>
  );
}

/** First run (ARCHITECTURE section 13, point 2): the same consent text as registration. */
function ConsentScreen() {
  const [agreed, setAgreed] = useState(false);
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Before you start</h2>
      <div className="max-h-80 space-y-3 overflow-y-auto rounded-md border border-gray-200 bg-white p-3 text-sm whitespace-pre-line">
        {CONSENT_TEXT}
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
        />
        I have read this and I agree.
      </label>
      <Button
        disabled={!agreed}
        onClick={() => call(() => window.agent.acceptConsent({ version: CONSENT_VERSION }))}
      >
        Continue
      </Button>
    </div>
  );
}

function LoginScreen({ state }: { state: AgentViewState }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    // The password goes to the main process once, then to the server; it is never stored.
    call(() => window.agent.login({ email, password }));
    setPassword('');
  }
  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <h2 className="text-lg font-semibold">Sign in</h2>
      <p className="text-sm text-gray-600">
        Use the email and password you registered with on the website. After signing in, press Start
        day to begin your work session.
      </p>
      <label className="block text-sm">
        Email
        <input
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 block min-h-11 w-full rounded-md border border-gray-300 px-3"
        />
      </label>
      <label className="block text-sm">
        Password
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 block min-h-11 w-full rounded-md border border-gray-300 px-3"
        />
      </label>
      <Message text={state.message} />
      <Button type="submit" disabled={state.busy}>
        {state.busy ? 'Signing in…' : 'Sign in'}
      </Button>
      <p className="text-sm text-gray-600">
        Not registered yet? Ask the owner for an access code and register on the website first.
      </p>
      <Button tone="secondary" onClick={() => call(() => window.agent.openDashboard())}>
        Open the website
      </Button>
    </form>
  );
}

function HomeScreen({ state }: { state: AgentViewState }) {
  const now = useNow();
  const [confirm, setConfirm] = useState<'end' | 'restart' | null>(null);
  const elapsed = sessionSeconds(state, now);
  const status = viewDayStatus(state);
  const offline = state.connection === 'offline';
  const disabled = state.busy || offline;
  const run = (action: () => Promise<void>) => {
    setConfirm(null);
    call(action);
  };
  const statusText = {
    NOT_STARTED: 'Day not started',
    WORKING: 'Working',
    PAUSED: 'On break',
    ENDED: 'Day ended',
  }[status];
  return (
    <div className="space-y-4">
      {state.idlePrompt && (
        <IdlePrompt prompt={state.idlePrompt} offline={state.connection === 'offline'} />
      )}
      {state.employeeName && (
        <p className="text-sm text-gray-600">Signed in as {state.employeeName}</p>
      )}
      {state.checking && (
        <p className="flex items-center gap-2 text-sm font-medium text-red-700">
          <span aria-hidden className="h-3 w-3 animate-pulse rounded-full bg-red-600" />
          Camera on: presence check
        </p>
      )}
      <CameraTestCard state={state} />
      <FaceNotice state={state} />

      {state.startPrompt && (status === 'NOT_STARTED' || status === 'PAUSED') && (
        <div className="space-y-3 rounded-md border border-blue-200 bg-blue-50 p-4">
          <h2 className="font-semibold">
            {status === 'NOT_STARTED' ? 'Start your day?' : 'Start work?'}
          </h2>
          <p className="text-sm text-gray-700">
            Your work session is not running. Hours are counted only after you start.
          </p>
          <Button disabled={disabled} onClick={() => run(() => window.agent.startSession())}>
            {status === 'NOT_STARTED' ? 'Start day' : 'Resume work'}
          </Button>
          <Button tone="secondary" onClick={() => call(() => window.agent.dismissStartPrompt())}>
            Not now
          </Button>
        </div>
      )}

      <section className="space-y-2 rounded-md border border-gray-200 bg-white p-4 text-center">
        <p className="text-sm text-gray-600">{statusText}</p>
        <p className="font-mono text-4xl tabular-nums" aria-label="Session timer">
          {elapsed === null ? '–:––:––' : formatClock(elapsed)}
        </p>
        {status === 'NOT_STARTED' && (
          <>
            <p className="text-sm text-gray-600">Hours count only after you press Start day.</p>
            <Button disabled={disabled} onClick={() => run(() => window.agent.startSession())}>
              Start day
            </Button>
          </>
        )}
        {status === 'WORKING' && (
          <BreakControls state={state} disabled={disabled} onEndDay={() => setConfirm('end')} />
        )}
        {status === 'PAUSED' && (
          <>
            <BreakCountdown state={state} now={now} />
            <Button disabled={disabled} onClick={() => run(() => window.agent.startSession())}>
              Resume work
            </Button>
          </>
        )}
        {(status === 'WORKING' || status === 'PAUSED') &&
          (confirm === 'end' ? (
            <div className="space-y-2 rounded-md bg-gray-50 p-3 text-left">
              <p className="text-sm font-medium">End your day?</p>
              <p className="text-sm text-gray-700">
                Work stops now. You can start again later today if you need to.
              </p>
              <Button disabled={disabled} onClick={() => run(() => window.agent.endDay())}>
                End day
              </Button>
              <Button tone="secondary" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button tone="secondary" disabled={disabled} onClick={() => setConfirm('end')}>
              End day
            </Button>
          ))}
        {status === 'ENDED' && (
          <>
            <p className="text-sm">
              {state.day?.endedAt
                ? `You ended your day at ${formatIstTime(state.day.endedAt)}.`
                : 'You ended your day.'}
            </p>
            <p className="text-sm font-medium">
              Today you worked {formatDuration(state.day?.todaySec ?? 0)}.
            </p>
            {confirm === 'restart' ? (
              <div className="space-y-2 rounded-md bg-gray-50 p-3 text-left">
                <p className="text-sm font-medium">Start work again?</p>
                <p className="text-sm text-gray-700">
                  You already ended your day. Your hours start counting again from now.
                </p>
                <Button disabled={disabled} onClick={() => run(() => window.agent.startSession())}>
                  Start work again
                </Button>
                <Button tone="secondary" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <Button tone="secondary" disabled={disabled} onClick={() => setConfirm('restart')}>
                Start work again
              </Button>
            )}
          </>
        )}
      </section>

      {state.workingOn && <WorkingOnCard state={state} workingOn={state.workingOn} />}

      {offline && (
        <Message
          text={`Can't reach the server. Your time is still recorded on this computer${
            state.queued > 0 ? ` (${state.queued} heartbeats waiting)` : ''
          } and is sent when the connection is back. Start, Stop and End day need the connection.`}
        />
      )}
      {!offline && <Message text={state.message} />}

      <div className="space-y-2">
        <Button tone="secondary" onClick={() => call(() => window.agent.openDashboard())}>
          Open dashboard
        </Button>
        <Button
          tone="secondary"
          disabled={state.busy}
          onClick={() => call(() => window.agent.signOut())}
        >
          Sign out
        </Button>
      </div>
      <p className="text-xs text-gray-500" data-testid="restricted-line">
        Closing this window keeps the agent running in the tray. {restrictionLine(state)}
        {state.workType !== 'FREELANCER' &&
        state.restricted.scope === 'OWN' &&
        state.restricted.state !== 'NOT_APPLICABLE'
          ? ' on this laptop'
          : ''}
        .{quitStopsWebsites(state.restricted) && ` Keep the agent open: ${QUIT_WITH_FILTER}`}
      </p>
    </div>
  );
}

/**
 * Phase 16: Break for Office and Field workers on days with rules: Lunch 30 min (once) and Tea
 * 15 min (up to twice) while they fit in the hour. When none fits, the breaks are over: ask the
 * owner for an extra break (minutes typed here), or end the day. Otherwise a plain stop.
 */
function BreakControls({
  state,
  disabled,
  onEndDay,
}: {
  state: AgentViewState;
  disabled: boolean;
  onEndDay: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [minutes, setMinutes] = useState('15');
  const offer = breakOffer(state.workday);
  const close = () => {
    setOpen(false);
    setAsking(false);
  };
  const stop = (breakKind?: 'LUNCH' | 'TEA' | 'EXTRA') => {
    close();
    call(() => window.agent.stopSession(breakKind ? { breakKind } : undefined));
  };

  if (offer.kind === 'plain') {
    return (
      <Button tone="secondary" disabled={disabled} onClick={() => stop()}>
        Stop session (break)
      </Button>
    );
  }
  if (offer.kind === 'approved') {
    return (
      <div className="space-y-2">
        <p className="text-sm text-green-800">
          The owner approved an extra break of {offer.minutes} min.
        </p>
        <Button tone="secondary" disabled={disabled} onClick={() => stop('EXTRA')}>
          Start approved break
        </Button>
      </div>
    );
  }
  if (offer.kind === 'waiting') {
    return (
      <div className="space-y-2 text-left">
        <p className="text-sm text-gray-700">
          Your request for an extra break of {offer.minutes} min is waiting for the owner. Keep
          working until they answer.
        </p>
        <Button
          tone="secondary"
          disabled={disabled}
          onClick={() => call(() => window.agent.cancelBreakRequest())}
        >
          Cancel request
        </Button>
      </div>
    );
  }
  if (!open) {
    return (
      <Button tone="secondary" disabled={disabled} onClick={() => setOpen(true)}>
        Take a break
      </Button>
    );
  }
  if (offer.kind === 'choices') {
    return (
      <div className="space-y-2 rounded-md bg-gray-50 p-3 text-left">
        <p className="text-sm font-medium">Take a break</p>
        <p className="text-sm text-gray-700">
          {state.workday ? breakLeftLine(state.workday.breakLeftSec) : ''}. Your time stops while
          you are on a break.
        </p>
        {offer.choices.map((choice) => (
          <Button
            key={choice}
            tone={choice === 'LUNCH' ? 'primary' : 'secondary'}
            disabled={disabled}
            onClick={() => stop(choice)}
          >
            {choiceLabel(choice)}
          </Button>
        ))}
        <Button tone="secondary" onClick={close}>
          Cancel
        </Button>
      </div>
    );
  }
  const parsed = /^\d+$/.test(minutes.trim()) ? Number(minutes.trim()) : NaN;
  const valid = parsed >= EXTRA_BREAK_MIN_MINUTES && parsed <= EXTRA_BREAK_MAX_MINUTES;
  return (
    <div className="space-y-2 rounded-md bg-gray-50 p-3 text-left">
      <p className="text-sm font-medium">Your breaks for today are over</p>
      {!asking ? (
        <>
          <p className="text-sm text-gray-700">{BREAKS_OVER_TEXT}</p>
          <Button disabled={disabled} onClick={() => setAsking(true)}>
            Ask for an extra break
          </Button>
          <Button
            tone="secondary"
            disabled={disabled}
            onClick={() => {
              close();
              onEndDay();
            }}
          >
            End day
          </Button>
          <Button tone="secondary" onClick={close}>
            Cancel
          </Button>
        </>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            close();
            call(() => window.agent.requestExtraBreak({ minutes: parsed }));
          }}
        >
          <label className="block text-sm font-medium" htmlFor="extra-minutes">
            How many minutes?
          </label>
          <input
            id="extra-minutes"
            inputMode="numeric"
            autoComplete="off"
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
          <p className={`text-xs ${valid ? 'text-gray-600' : 'text-red-700'}`}>
            From {EXTRA_BREAK_MIN_MINUTES} to {EXTRA_BREAK_MAX_MINUTES} minutes. The owner sees this
            and approves or rejects it.
          </p>
          <Button type="submit" disabled={disabled || !valid}>
            Send to the owner
          </Button>
          <Button tone="secondary" onClick={() => setAsking(false)}>
            Back
          </Button>
        </form>
      )}
    </div>
  );
}

/** Phase 16, on a break: what it is, when it ends, and the time left or how far over it is. */
function BreakCountdown({ state, now }: { state: AgentViewState; now: number }) {
  const current = state.workday?.currentBreak;
  if (!current) return null;
  const end = current.plannedEndAt ? Date.parse(current.plannedEndAt) : null;
  const serverNow = now + state.serverOffsetMs;
  const leftSec = end === null ? null : Math.ceil((end - serverNow) / 1000);
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{breakLine(current)}</p>
      {leftSec !== null &&
        (leftSec > 0 ? (
          <p className="font-mono text-sm text-gray-700 tabular-nums">
            {formatClock(leftSec)} left
          </p>
        ) : (
          <p className="text-sm font-medium text-amber-800">
            {leftSec <= -60
              ? `Over by ${Math.floor(-leftSec / 60)} min. Please resume work.`
              : 'Your break time is up. Please resume work.'}
          </p>
        ))}
    </div>
  );
}

/**
 * Freelancers (Phase 15): the task the time goes to. Optional ("Not on a task" counts as
 * normal); picking a Pending task starts it. Needs an open session.
 */
function WorkingOnCard({
  state,
  workingOn,
}: {
  state: AgentViewState;
  workingOn: NonNullable<AgentViewState['workingOn']>;
}) {
  const { current, sessionOpen, choices } = workingOn;
  const disabled = state.busy || state.connection === 'offline' || !sessionOpen;
  return (
    <section className="space-y-2 rounded-md border border-gray-200 bg-white p-4">
      <label className="block text-sm font-medium" htmlFor="working-on">
        Working on
      </label>
      <select
        id="working-on"
        className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
        value={current?.taskId ?? ''}
        disabled={disabled}
        onChange={(e) => call(() => window.agent.setWorkingOn({ taskId: e.target.value || null }))}
      >
        <option value="">Not on a task</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.projectTitle ? `${c.title} (${c.projectTitle})` : c.title}
            {c.status === 'PENDING' ? ' · not started' : ''}
          </option>
        ))}
      </select>
      <p className="text-xs text-gray-600">
        {sessionOpen
          ? current
            ? `Time on this task: ${formatDuration(Math.floor(current.trackedMs / 1000))}`
            : 'Your time goes to the task you pick. Change it when you switch tasks.'
          : 'Start your day to pick a task.'}
      </p>
    </section>
  );
}

/** What the employee is told after a failed check (plain words; the owner sees the same). */
const IDLE_PROMPT_TEXT: Record<IdleReason, string> = {
  NO_ACTIVITY: 'There was no keyboard or mouse activity for a while.',
  NO_FACE: 'Nobody could be seen at the camera.',
  FACE_MISMATCH: 'The face at the camera did not match yours.',
  CAMERA_UNAVAILABLE:
    'The camera was covered or not available. Make sure it is uncovered and not used by another app.',
};

/** "Are you there?" (PRD A-5): beeped, stays on top until answered. */
function IdlePrompt({
  prompt,
  offline,
}: {
  prompt: NonNullable<AgentViewState['idlePrompt']>;
  offline: boolean;
}) {
  return (
    <div
      role="alertdialog"
      aria-labelledby="idle-title"
      className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="w-full max-w-sm space-y-3 rounded-lg bg-white p-5 shadow-xl">
        <h2 id="idle-title" className="text-xl font-semibold">
          Are you there?
        </h2>
        <p className="text-sm text-gray-800">
          {prompt.screenLocked ? 'Your screen was locked.' : IDLE_PROMPT_TEXT[prompt.reason]}
        </p>
        <p className="text-sm text-gray-600">
          {offline
            ? 'The owner will be told when the connection is back.'
            : `The owner was told at ${formatIstTime(prompt.at)}.`}{' '}
          Your time is shown as idle until you answer.
        </p>
        <Button onClick={() => call(() => window.agent.dismissIdlePrompt())}>I&apos;m here</Button>
      </div>
    </div>
  );
}

/** First run (ARCHITECTURE section 13, point 2): the OS camera prompt while the employee is here. */
function CameraTestCard({ state }: { state: AgentViewState }) {
  const test = state.cameraTest;
  if (test.status === 'done') return null;
  const run = () => call(() => window.agent.runCameraTest());
  const box = 'space-y-2 rounded-md border p-4 text-sm';
  switch (test.status) {
    case 'needed':
      return (
        <div className={`${box} border-blue-200 bg-blue-50`}>
          <h2 className="font-semibold">Camera test</h2>
          <p className="text-gray-700">
            The agent checks every few minutes that you are at your desk, using the camera for a few
            seconds. Nothing is recorded or saved. Test it now; your computer may ask you to allow
            the camera.
          </p>
          <Button onClick={run} disabled={state.checking}>
            Test the camera
          </Button>
        </div>
      );
    case 'running':
      return (
        <div className={`${box} border-gray-200 bg-white`}>
          <p>Testing the camera… Look at the screen.</p>
        </div>
      );
    case 'ok':
      return (
        <div className={`${box} border-green-200 bg-green-50`}>
          <p className="font-medium text-green-900">
            {test.recognised === false
              ? 'The camera works, but it did not recognise you.'
              : 'The camera works.'}
          </p>
          {test.recognised === false && (
            <p className="text-gray-700">
              Try again in better light. If it keeps failing, ask the owner for a face re-scan code.
            </p>
          )}
          {test.recognised === false && (
            <Button tone="secondary" onClick={run} disabled={state.checking}>
              Test again
            </Button>
          )}
        </div>
      );
    case 'no_face':
      return (
        <div className={`${box} border-amber-300 bg-amber-50`}>
          <p className="font-medium text-amber-900">The camera works, but no face was seen.</p>
          <p className="text-gray-700">Sit in front of the camera, in good light.</p>
          <Button tone="secondary" onClick={run} disabled={state.checking}>
            Test again
          </Button>
        </div>
      );
    case 'unavailable':
      return (
        <div className={`${box} border-amber-300 bg-amber-50`}>
          <p className="font-medium text-amber-900">The camera could not be used.</p>
          <p className="text-gray-700">
            Allow the camera for Leaders Key Agent (macOS: System Settings &gt; Privacy &amp;
            Security &gt; Camera; Windows: Settings &gt; Privacy &amp; security &gt; Camera &gt; Let
            desktop apps access your camera), make sure it is not covered or used by another app,
            then test again.
          </p>
          <Button tone="secondary" onClick={run} disabled={state.checking}>
            Test again
          </Button>
        </div>
      );
  }
}

/** No usable face template: presence is still checked, the match is not. */
function FaceNotice({ state }: { state: AgentViewState }) {
  if (state.face !== 'not_enrolled' && state.face !== 'needs_rescan') return null;
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm">
      <p className="font-medium text-amber-900">
        {state.face === 'not_enrolled'
          ? 'Your face is not enrolled yet.'
          : 'Your face scan was made with an older version and must be redone.'}
      </p>
      <p className="text-gray-700">
        Ask the owner for a face re-scan code and enter it on your Profile page on the website.
      </p>
      <Button tone="secondary" onClick={() => call(() => window.agent.openProfile())}>
        Open my profile
      </Button>
    </div>
  );
}

/** The owner deactivated the account, the password was reset, or the sign-in was ended. */
function SignedOutScreen() {
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">You were signed out</h2>
      <p className="text-sm text-gray-700">
        Your sign-in on this computer has ended. This happens after a password reset or when the
        owner changes your account. Time is not being tracked.
      </p>
      <p className="text-sm text-gray-700">If you think this is a mistake, contact the owner.</p>
      <Button onClick={() => call(() => window.agent.backToLogin())}>Sign in again</Button>
    </div>
  );
}

function OutdatedScreen({ message }: { message: string | null }) {
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">Update needed</h2>
      <Message text={message ?? 'This agent is too old. Install the latest version.'} />
      <Button onClick={() => call(() => window.agent.openDashboard())}>Open the website</Button>
    </div>
  );
}
