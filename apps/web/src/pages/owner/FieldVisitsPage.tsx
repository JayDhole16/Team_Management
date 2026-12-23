import {
  KM_MAX_ACCURACY_M,
  KM_MAX_SPEED_KMH,
  MonthSchema,
  type FieldLocationStatus,
  type FieldPointKind,
  type FieldVisitDay,
  type KmNote,
} from '@lk/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { serverNow } from '../../api/clock';
import { listEmployees } from '../../api/employees';
import { getFieldVisits, getTeamFieldWorkers } from '../../api/field';
import { MonthPicker, Stat } from '../../components/HoursViews';
import { Card, EmptyState, ErrorBox, PageHeader, SelectField, Spinner } from '../../components/ui';
import { pointMapUrl } from '../../lib/mapLinks';
import { formatDay, formatTime, istMonth } from '../../lib/time';

const KIND_LABEL: Record<FieldPointKind, string> = {
  START: 'Start day',
  CHECK_IN: 'Check-in',
  END: 'End day',
  TRACK: 'Route',
};

const NOT_LOCATED: Record<Exclude<FieldLocationStatus, 'OK'>, string> = {
  DENIED: 'Location not available (blocked on the phone)',
  UNAVAILABLE: 'Location not available (the phone could not read it)',
  TIMEOUT: 'Location not available (the phone took too long)',
  NOT_SENT: 'Location not available (not sent)',
};

/** Why a located point adds no km (the km rules decided 2026-12-10). */
const KM_NOTE: Record<KmNote, string> = {
  LOW_ACCURACY: `Not counted in km: less accurate than ${KM_MAX_ACCURACY_M} m`,
  TOO_FAST: `Trip to here not counted in km: faster than ${KM_MAX_SPEED_KMH} km/h`,
};

const mapLink = 'inline-flex min-h-11 items-center text-sm font-medium text-blue-800 underline';

interface WorkerChoice {
  id: string;
  name: string;
  removed?: boolean;
}

/** The owner's choices: every field worker, and someone who was one (opened from a link). */
function useOwnerChoices(enabled: boolean, employeeId: string | null) {
  const employees = useQuery({
    queryKey: ['employees', 'all'],
    queryFn: () => listEmployees(),
    enabled,
  });
  const all = employees.data ?? [];
  const field = all.filter((e) => e.workType === 'FIELD');
  const listed = all.find((e) => e.id === employeeId);
  const choices: WorkerChoice[] = (
    listed && listed.workType !== 'FIELD' ? [...field, listed] : field
  ).map((e) => ({ id: e.id, name: e.name, removed: e.status === 'DEACTIVATED' }));
  return { choices, isPending: employees.isPending, error: employees.error };
}

/** A sub-admin's choices: the field workers of their departments. */
function useTeamChoices(enabled: boolean) {
  const workers = useQuery({
    queryKey: ['team', 'field-workers'],
    queryFn: getTeamFieldWorkers,
    enabled,
  });
  return { choices: workers.data ?? [], isPending: workers.isPending, error: workers.error };
}

/**
 * Phase 15: a field worker's visits for a month, for the owner and (2026-12-11) the sub-admin of
 * the worker's department (`team`). km is the straight-line sum of the day's trips between the
 * measured route and the Start day, check-in and End day points of one work session (not a
 * point less accurate than the limit, not a trip faster than 150 km/h, nothing during a break).
 * Map links go to Google Maps only when clicked.
 */
export function FieldVisitsPage({ team = false }: { team?: boolean }) {
  const [params, setParams] = useSearchParams();
  const thisMonth = istMonth(serverNow());
  const asked = MonthSchema.safeParse(params.get('month'));
  const month = asked.success && asked.data <= thisMonth ? asked.data : thisMonth;
  const ownerChoices = useOwnerChoices(!team, params.get('employeeId'));
  const teamChoices = useTeamChoices(team);
  const employees = team ? teamChoices : ownerChoices;
  const choices: WorkerChoice[] = employees.choices;
  const employeeId = params.get('employeeId') ?? choices[0]?.id ?? '';
  const visits = useQuery({
    queryKey: ['field-visits', employeeId, month],
    queryFn: () => getFieldVisits({ userId: employeeId, month }),
    enabled: employeeId !== '',
    placeholderData: keepPreviousData,
  });
  const set = (patch: { employeeId?: string; month?: string }) => {
    const next = new URLSearchParams();
    next.set('employeeId', patch.employeeId ?? employeeId);
    next.set('month', patch.month ?? month);
    setParams(next, { replace: true });
  };

  const data = visits.data;
  const checkIns =
    data?.days.reduce((n, d) => n + d.points.filter((p) => p.kind === 'CHECK_IN').length, 0) ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader title={team ? 'Team field visits' : 'Field visits'} />
      <p className="text-sm text-gray-700">
        While a field worker is working with My Day open, the phone measures the route about every
        50 m; their location is also saved at Start day, Check in here and End day. The km is the
        straight-line distance along those points; travel during a break is not counted. Locations
        come from the phone and can be wrong.
      </p>
      <Card className="space-y-3">
        {employees.isPending ? (
          <Spinner small label="Loading…" />
        ) : choices.length === 0 ? (
          <EmptyState title="No field workers yet">
            {team
              ? 'Nobody in your departments is a field worker.'
              : "Choose Field as the work type when you add a team member, or in a team member's settings."}
          </EmptyState>
        ) : (
          <SelectField
            label="Field worker"
            value={employeeId}
            onChange={(e) => set({ employeeId: e.target.value })}
          >
            {choices.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
                {e.removed ? ' (removed)' : ''}
              </option>
            ))}
          </SelectField>
        )}
        <MonthPicker month={month} maxMonth={thisMonth} onChange={(m) => set({ month: m })} />
      </Card>
      <ErrorBox error={employees.error ?? visits.error} />
      {data && (
        <dl className="grid grid-cols-3 gap-2 text-center">
          <Stat label="Total km" value={data.totalKm.toFixed(1)} />
          <Stat label="Days" value={String(data.days.length)} />
          <Stat label="Check-ins" value={String(checkIns)} />
        </dl>
      )}
      {data && data.days.length === 0 && <EmptyState title="No visits this month" />}
      <ul className="space-y-3">
        {data?.days.map((day) => (
          <li key={day.date} data-testid="field-day">
            <DayCard day={day} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function DayCard({ day }: { day: FieldVisitDay }) {
  const route = day.routeUrl;
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{formatDay(day.date)}</h2>
        <span className="text-sm font-medium text-gray-900">{day.km.toFixed(1)} km</span>
      </div>
      <ol className="divide-y divide-gray-100">
        {day.points.map((p) => (
          <li key={p.id} className="py-2 text-sm">
            <p className="break-words">
              <span className="font-medium">{formatTime(p.at)}</span> · {KIND_LABEL[p.kind]}
              {p.placeName && <span className="text-gray-700"> · {p.placeName}</span>}
            </p>
            {p.status === 'OK' && p.lat !== null && p.lng !== null ? (
              <p className="flex flex-wrap items-center gap-x-3 text-gray-700">
                {p.accuracyM !== null && <span>±{Math.round(p.accuracyM)} m</span>}
                <a
                  href={pointMapUrl(p.lat, p.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={mapLink}
                >
                  Open in map
                </a>
                {p.kmNote && <span className="text-amber-800">{KM_NOTE[p.kmNote]}</span>}
              </p>
            ) : (
              <p className="text-amber-800">
                {NOT_LOCATED[p.status === 'OK' ? 'NOT_SENT' : p.status]}
              </p>
            )}
          </li>
        ))}
      </ol>
      {day.trackedPoints > 0 && (
        <p className="text-sm text-gray-700">
          Route measured while working: {day.trackedPoints}{' '}
          {day.trackedPoints === 1 ? 'point' : 'points'}
        </p>
      )}
      {route && (
        <a href={route} target="_blank" rel="noopener noreferrer" className={mapLink}>
          Open route in map
        </a>
      )}
    </Card>
  );
}
