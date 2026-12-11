import { KM_TRACK_MAX_ACCURACY_M, TRACK_SEND_EVERY_SEC, type MyFieldDay } from '@lk/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../api/errors';
import { getMyFieldDay, sendTrack } from '../api/field';
import { forgetFix, positionToLocation, rememberFix } from '../lib/geo';
import { shouldKeep, shouldRetryTrack, TrackQueue, type Fix } from '../lib/tracker';
import { MY_FIELD_DAY_KEY } from './FieldDayCard';
import { Card, Notice } from './ui';

/**
 * Route tracking on a field worker's phone (decided 2026-12-11, consent v7): only while their
 * day is WORKING and this page is open (browsers stop reading location when the screen locks
 * or another app is in front, so the page keeps the screen on). Never before Start day, on a
 * break or after End day. Points are kept in memory only and sent in batches; what is still
 * queued when work stops is sent then (the server keeps points that lie inside the session).
 */

export type TrackerState = 'off' | 'starting' | 'on' | 'denied' | 'unavailable';

/** A fix that waited longer than this is too old to anchor the end of a session. */
const LAST_FIX_FRESH_MS = 60_000;

type WakeLockLike = { release(): Promise<void> };

function useWakeLock(active: boolean) {
  useEffect(() => {
    const wakeLock = (
      globalThis.navigator as
        { wakeLock?: { request(t: 'screen'): Promise<WakeLockLike> } } | undefined
    )?.wakeLock;
    if (!active || !wakeLock) return;
    let lock: WakeLockLike | null = null;
    let cancelled = false;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      wakeLock
        .request('screen')
        .then((l) => {
          if (cancelled) void l.release();
          else lock = l;
        })
        .catch(() => undefined);
    };
    take();
    // The browser lets the lock go when the page is hidden: take it again on return.
    document.addEventListener('visibilitychange', take);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', take);
      void lock?.release();
    };
  }, [active]);
}

/** The browser can read the location here (https page with the Geolocation API). */
const geoAvailable = () =>
  globalThis.navigator?.geolocation !== undefined && globalThis.isSecureContext !== false;

function subscribeVisibility(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** True while the page is on screen (not a hidden tab, not behind another app). */
function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === 'visible',
    () => true,
  );
}

export function useFieldTracker(working: boolean): TrackerState {
  // Never in the background: a hidden page stops measuring (and sends what is queued), also
  // where the browser would keep giving positions to a hidden tab.
  const visible = usePageVisible();
  const active = working && visible;
  const queryClient = useQueryClient();
  // What the phone last reported while active (a fix, or why there is none).
  const [reported, setReported] = useState<'starting' | 'on' | 'denied' | 'unavailable'>(
    'starting',
  );
  const queue = useRef(new TrackQueue());
  const sending = useRef(false);
  useWakeLock(active);

  useEffect(() => {
    const geo = globalThis.navigator?.geolocation;
    if (!active || !geo || !geoAvailable()) return;
    const pending = queue.current;
    // A new session starts a new route: its first fix is always kept.
    let lastKept: Fix | null = null;
    let lastFix: Fix | null = null;

    const send = async () => {
      if (sending.current || pending.size === 0) return;
      sending.current = true;
      const batch = pending.take();
      try {
        const result = await sendTrack(batch);
        queryClient.setQueryData<MyFieldDay>(MY_FIELD_DAY_KEY, (day) =>
          day ? { ...day, km: result.todayKm } : day,
        );
      } catch (err) {
        // Offline or the server busy: try again with the next batch. Refused for good (not a
        // field worker any more, consent needed): those points are dropped.
        if (shouldRetryTrack(err instanceof ApiError ? err.status : 0)) pending.putBack(batch);
      } finally {
        sending.current = false;
      }
    };

    const watch = geo.watchPosition(
      (pos) => {
        const fix: Fix = {
          at: pos.timestamp || Date.now(),
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: pos.coords.accuracy,
        };
        lastFix = fix;
        rememberFix(positionToLocation(pos));
        setReported('on');
        if (shouldKeep(fix, lastKept)) {
          pending.add(fix);
          lastKept = fix;
        }
      },
      (err) => setReported(err.code === 1 ? 'denied' : 'unavailable'),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 60_000 },
    );
    const timer = setInterval(() => void send(), TRACK_SEND_EVERY_SEC * 1000);

    return () => {
      geo.clearWatch(watch);
      clearInterval(timer);
      // Work stopped (break, End day, leaving the page): the last position ends the route, and
      // everything still queued is sent now.
      const last = lastFix as Fix | null;
      if (last && last !== lastKept && Date.now() - last.at < LAST_FIX_FRESH_MS) {
        if (last.accuracyM <= KM_TRACK_MAX_ACCURACY_M) pending.add(last);
      }
      sending.current = false;
      void send();
      forgetFix();
      setReported('starting');
    };
  }, [active, queryClient]);

  if (!working) return 'off';
  if (!visible) return 'starting';
  if (!geoAvailable()) return 'unavailable';
  return reported;
}

/** My Day (field workers): whether the route is being measured, and today's km. */
export function TrackingCard({
  state,
  dayStatus,
}: {
  state: TrackerState;
  dayStatus: 'NOT_STARTED' | 'WORKING' | 'PAUSED' | 'ENDED';
}) {
  const day = useQuery({ queryKey: MY_FIELD_DAY_KEY, queryFn: getMyFieldDay });
  const km = day.data?.km ?? null;
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Travel today</h2>
        <span className="text-lg font-semibold tabular-nums" data-testid="km-today">
          {(km ?? 0).toFixed(1)} km
        </span>
      </div>
      {state === 'on' || state === 'starting' ? (
        <p className="flex items-center gap-2 text-sm text-green-800" role="status">
          <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-green-600" />
          {state === 'on'
            ? 'Measuring your route. Keep this page open; the screen stays on.'
            : 'Finding your location…'}
        </p>
      ) : state === 'denied' ? (
        <Notice tone="amber">
          Location is blocked for this website, so your km is not measured. To allow it, open the
          browser menu, then Site settings (or the lock icon next to the address), then Location:
          Allow.
        </Notice>
      ) : state === 'unavailable' ? (
        <Notice tone="amber">
          Your location cannot be read on this page, so your km is not measured. Turn on Location in
          the phone settings and use the https address.
        </Notice>
      ) : (
        <p className="text-sm text-gray-600">
          {dayStatus === 'PAUSED'
            ? 'Paused on a break: travel now is not counted.'
            : dayStatus === 'ENDED'
              ? 'Your day has ended. Travel is not measured.'
              : 'Your route is measured from Start day while this page is open.'}
        </p>
      )}
      <Link
        to="/me/travel"
        className="inline-flex min-h-11 items-center text-sm font-medium text-blue-800 underline"
      >
        My travel (past days and months)
      </Link>
    </Card>
  );
}
