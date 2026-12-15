import { PLACE_NAME_MAX, type FieldLocation, type FieldPointKind } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { acceptMyConsent, checkIn, getMyConsent, getMyFieldDay } from '../api/field';
import { getLocation, locationProblemText } from '../lib/geo';
import { formatTime } from '../lib/time';
import { Button, Card, ErrorBox, Field, Notice, Spinner } from './ui';

/**
 * Phase 15: a field worker's My Day parts. They work from the phone browser with no desktop
 * agent, so the consent is accepted here. The location is read when they press Start day, Check
 * in here or End day, and (2026-12-11) measured while working with the page open
 * (FieldTracker.tsx). A check-in is optional: it names a place.
 */

export const MY_FIELD_DAY_KEY = ['my-field-day'] as const;
export const MY_CONSENT_KEY = ['my-consent'] as const;

const KIND_LABEL: Record<FieldPointKind, string> = {
  START: 'Start day',
  CHECK_IN: 'Check-in',
  END: 'End day',
  TRACK: 'Route',
};

export function useMyConsent(enabled: boolean) {
  return useQuery({ queryKey: MY_CONSENT_KEY, queryFn: getMyConsent, enabled });
}

/**
 * Shown before Start day until the current consent (with the location paragraph) is accepted.
 * Phase 18: also on the Chats page (the text now covers chat) with its own title and line.
 */
export function FieldConsentCard({
  title = 'Before you start: consent',
  intro = 'The consent text has changed. Please read it and agree before you start your day.',
  onAccepted,
}: {
  title?: string;
  intro?: string;
  onAccepted?: () => void;
} = {}) {
  const queryClient = useQueryClient();
  const consent = useMyConsent(true);
  const [agreed, setAgreed] = useState(false);
  const accept = useMutation({
    mutationFn: acceptMyConsent,
    onSuccess: (data) => {
      queryClient.setQueryData(MY_CONSENT_KEY, data);
      onAccepted?.();
    },
    // The text changed while it was open: load the new one.
    onError: () => void queryClient.invalidateQueries({ queryKey: MY_CONSENT_KEY }),
  });

  if (consent.isPending) return <Spinner label="Loading…" />;
  if (!consent.data) return <ErrorBox error={consent.error} />;
  const { version, text } = consent.data;

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-sm text-gray-700">{intro}</p>
      <div className="max-h-80 space-y-3 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
        {/* Plain text paragraphs, never HTML. */}
        {text.split('\n\n').map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
        />
        I have read this and I agree
      </label>
      <ErrorBox error={accept.error} />
      <Button
        className="w-full"
        disabled={!agreed}
        loading={accept.isPending}
        onClick={() => accept.mutate(version)}
      >
        Agree and continue
      </Button>
    </Card>
  );
}

/** Reads the location, telling the page while it waits ("Getting your location…"). */
export function useLocationReader() {
  const [locating, setLocating] = useState(false);
  const [last, setLast] = useState<FieldLocation | null>(null);
  async function read(): Promise<FieldLocation> {
    setLocating(true);
    try {
      const location = await getLocation();
      setLast(location);
      return location;
    } finally {
      setLocating(false);
    }
  }
  return { read, locating, problem: last ? locationProblemText(last) : null };
}

export function LocatingNotice({
  locating,
  problem,
}: {
  locating: boolean;
  problem: string | null;
}) {
  if (locating) {
    return (
      <p className="text-sm text-gray-700" role="status">
        Getting your location…
      </p>
    );
  }
  if (problem) return <Notice tone="amber">{problem}</Notice>;
  return null;
}

/** "Check in here" and today's points: times and place names, never coordinates. */
export function FieldDayCard({ canCheckIn }: { canCheckIn: boolean }) {
  const queryClient = useQueryClient();
  const day = useQuery({ queryKey: MY_FIELD_DAY_KEY, queryFn: getMyFieldDay });
  const [placeName, setPlaceName] = useState('');
  const reader = useLocationReader();
  const visit = useMutation({
    mutationFn: async () => {
      const name = placeName.trim();
      return checkIn({ location: await reader.read(), ...(name ? { placeName: name } : {}) });
    },
    onSuccess: async () => {
      setPlaceName('');
      await queryClient.invalidateQueries({ queryKey: MY_FIELD_DAY_KEY });
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    visit.mutate();
  }

  const points = day.data?.points ?? [];
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Visits today</h2>
      {globalThis.isSecureContext === false && (
        <Notice tone="amber">
          This page is not on a secure (https) address, so your phone cannot share your location.
          Your hours still count. Tell the owner.
        </Notice>
      )}
      {canCheckIn && (
        <form onSubmit={onSubmit} className="space-y-2" noValidate>
          <Field
            label="Place name (optional)"
            maxLength={PLACE_NAME_MAX}
            placeholder="e.g. Sharma Traders"
            value={placeName}
            onChange={(e) => setPlaceName(e.target.value)}
          />
          <Button type="submit" className="w-full" loading={visit.isPending}>
            Check in here
          </Button>
          <LocatingNotice locating={reader.locating} problem={reader.problem} />
          <ErrorBox error={visit.error} />
          {visit.isSuccess && !reader.problem && <Notice tone="green">Checked in.</Notice>}
        </form>
      )}
      {day.isPending ? (
        <Spinner small label="Loading…" />
      ) : points.length === 0 ? (
        <p className="text-sm text-gray-600">
          Your km is measured on its own while you work. Check in only to name a place you visit.
        </p>
      ) : (
        <ol className="divide-y divide-gray-100 text-sm" data-testid="field-points">
          {points.map((p) => (
            <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span className="min-w-0 break-words">
                <span className="font-medium">{formatTime(p.at)}</span> · {KIND_LABEL[p.kind]}
                {p.placeName && <span className="text-gray-700"> · {p.placeName}</span>}
              </span>
              <span className={`text-xs ${p.located ? 'text-green-800' : 'text-amber-800'}`}>
                {p.located ? 'Location saved' : 'Location not available'}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
