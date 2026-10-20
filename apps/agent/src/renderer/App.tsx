import { CONSENT_TEXT, CONSENT_VERSION } from '@lk/shared';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { AgentViewState } from '../shared/ipc-contract';
import { formatClock, sessionSeconds } from '../shared/timer';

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
        Use the email and password you registered with on the website. Signing in starts your work
        session.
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
  const elapsed = sessionSeconds(state, now);
  const offline = state.connection === 'offline';
  const disabled = state.busy || offline;
  return (
    <div className="space-y-4">
      {state.employeeName && (
        <p className="text-sm text-gray-600">Signed in as {state.employeeName}</p>
      )}

      {state.startPrompt && elapsed === null && (
        <div className="space-y-3 rounded-md border border-blue-200 bg-blue-50 p-4">
          <h2 className="font-semibold">Start work?</h2>
          <p className="text-sm text-gray-700">
            Your work session is not running. Hours are counted only after you start.
          </p>
          <Button disabled={disabled} onClick={() => call(() => window.agent.startSession())}>
            Start work
          </Button>
          <Button tone="secondary" onClick={() => call(() => window.agent.dismissStartPrompt())}>
            Not now
          </Button>
        </div>
      )}

      <section className="rounded-md border border-gray-200 bg-white p-4 text-center">
        <p className="text-sm text-gray-600">{elapsed === null ? 'On break' : 'Working'}</p>
        <p className="my-2 font-mono text-4xl tabular-nums" aria-label="Session timer">
          {elapsed === null ? '–:––:––' : formatClock(elapsed)}
        </p>
        {elapsed === null ? (
          !state.startPrompt && (
            <Button disabled={disabled} onClick={() => call(() => window.agent.startSession())}>
              Resume work
            </Button>
          )
        ) : (
          <Button
            tone="secondary"
            disabled={disabled}
            onClick={() => call(() => window.agent.stopSession())}
          >
            Stop session (break)
          </Button>
        )}
      </section>

      {offline && (
        <Message
          text={`Can't reach the server. Your time is still recorded on this computer${
            state.queued > 0 ? ` (${state.queued} heartbeats waiting)` : ''
          } and is sent when the connection is back. Start and Stop need the connection.`}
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
      <p className="text-xs text-gray-500">
        Closing this window keeps the agent running in the tray. Restricted mode: off.
      </p>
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
