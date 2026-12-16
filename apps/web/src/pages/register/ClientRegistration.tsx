import type { ClientClaim } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker } from 'react-router';
import { ApiError } from '../../api/errors';
import { fetchClientTerms, registerClient } from '../../api/register';
import { Button, ErrorBox, Field, Notice, Spinner } from '../../components/ui';
import { formatTime } from '../../lib/time';
import { PublicLayout } from '../public/PublicLayout';
import { Checkbox } from './Checkbox';
import {
  clientRegisterBody,
  emptyClientDetails,
  validateClientDetails,
  type ClientDetailErrors,
  type ClientDetails,
} from './clientDetails';

type Step = 'details' | 'terms' | 'done';
const TITLES: Record<Step, string> = {
  details: 'Your details',
  terms: 'Client terms',
  done: 'Account ready',
};

/**
 * Phase 19: a client's registration after the code step. One step per screen; everything typed
 * stays in memory until the last step. No job role, device type, face scan or desktop agent.
 */
export function ClientRegistration({ claim }: { claim: ClientClaim }) {
  const [step, setStep] = useState<Step>('details');
  const [details, setDetails] = useState<ClientDetails>(emptyClientDetails);
  const [error, setError] = useState<unknown>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), [step]);

  const inProgress = step !== 'done';
  useEffect(() => {
    if (!inProgress) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [inProgress]);
  const blocker = useBlocker(inProgress);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    const leave = window.confirm(
      'Leave registration? Your code is already used, so you will need a new code from the owner.',
    );
    if (leave) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  const index = step === 'details' ? 2 : step === 'terms' ? 3 : 4;

  return (
    <PublicLayout>
      <div className="space-y-4">
        <div>
          <p className="text-xs font-medium tracking-wide text-gray-500 uppercase">
            Step {index} of 4 · Client account
          </p>
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
            {TITLES[step]}
          </h2>
        </div>
        {inProgress && (
          <p className="text-xs text-gray-600">
            Finish by {formatTime(claim.expiresAt)}. Do not refresh or close this page.
          </p>
        )}
        {step === 'details' && (
          <DetailsForm
            initial={details}
            error={error}
            onNext={(d) => {
              setDetails(d);
              setError(null);
              setStep('terms');
            }}
          />
        )}
        {step === 'terms' && (
          <TermsStep
            onBack={() => setStep('details')}
            onAccept={async (version) => {
              try {
                await registerClient(clientRegisterBody(claim.registrationToken, details, version));
                setStep('done');
              } catch (err) {
                setError(err);
                // Fixable problems go back to the form; a code problem stays here.
                if (
                  err instanceof ApiError &&
                  ['EMAIL_TAKEN', 'WEAK_PASSWORD', 'VALIDATION_ERROR'].includes(err.code)
                ) {
                  setStep('details');
                } else {
                  throw err;
                }
              }
            }}
          />
        )}
        {step === 'done' && (
          <div className="space-y-4">
            <Notice tone="green">Your client account is ready.</Notice>
            <p className="text-sm text-gray-700">
              Log in to send project requests to Leaders Key, follow their progress and chat with
              the owner. Nothing on your computer or phone is tracked.
            </p>
            <Link
              to="/login"
              className="flex min-h-11 items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 shadow-sm px-4 text-sm font-medium text-white"
            >
              Log in
            </Link>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}

function DetailsForm({
  initial,
  error,
  onNext,
}: {
  initial: ClientDetails;
  error: unknown;
  onNext: (d: ClientDetails) => void;
}) {
  const [d, setD] = useState(initial);
  const [errors, setErrors] = useState<ClientDetailErrors>({});
  const set = (key: keyof ClientDetails) => (value: string) =>
    setD((prev) => ({ ...prev, [key]: value }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problems = validateClientDetails(d);
    setErrors(problems);
    if (Object.keys(problems).length === 0) onNext(d);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <ErrorBox error={error} />
      <Field
        label="Full name"
        autoComplete="name"
        value={d.name}
        error={errors.name}
        onChange={(e) => set('name')(e.target.value)}
      />
      <Field
        label="Company (optional)"
        autoComplete="organization"
        value={d.companyName}
        error={errors.companyName}
        onChange={(e) => set('companyName')(e.target.value)}
      />
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        value={d.email}
        error={errors.email}
        onChange={(e) => set('email')(e.target.value)}
      />
      <Field
        label="Phone (optional)"
        type="tel"
        autoComplete="tel"
        value={d.phone}
        error={errors.phone}
        onChange={(e) => set('phone')(e.target.value)}
      />
      <Field
        label="Password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters. Not a common password, and not your email name."
        value={d.password}
        error={errors.password}
        onChange={(e) => set('password')(e.target.value)}
      />
      <Field
        label="Password again"
        type="password"
        autoComplete="new-password"
        value={d.passwordConfirm}
        error={errors.passwordConfirm}
        onChange={(e) => set('passwordConfirm')(e.target.value)}
      />
      <Button type="submit" className="w-full">
        Continue
      </Button>
    </form>
  );
}

function TermsStep({
  onBack,
  onAccept,
}: {
  onBack: () => void;
  onAccept: (version: string) => Promise<void>;
}) {
  const terms = useQuery({
    queryKey: ['client-terms'],
    queryFn: fetchClientTerms,
    staleTime: Infinity,
  });
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (terms.isPending) return <Spinner label="Loading…" />;
  if (terms.isError) {
    return (
      <div className="space-y-3">
        <ErrorBox error={terms.error} />
        <Button variant="secondary" onClick={() => void terms.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const { version, text } = terms.data;

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      await onAccept(version);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <ErrorBox error={error} />
      <div className="max-h-80 space-y-3 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
        {/* Plain text paragraphs, never HTML. */}
        {text.split('\n\n').map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
      </div>
      <Checkbox checked={accepted} onChange={setAccepted}>
        I have read this and I agree
      </Checkbox>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onBack} disabled={busy}>
          Back
        </Button>
        <Button disabled={!accepted} loading={busy} onClick={() => void accept()}>
          Create account
        </Button>
      </div>
    </div>
  );
}
