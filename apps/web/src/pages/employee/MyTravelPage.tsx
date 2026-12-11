import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { serverNow } from '../../api/clock';
import { getMyTravel } from '../../api/field';
import { useUser } from '../../auth/AuthProvider';
import { MonthPicker, Stat } from '../../components/HoursViews';
import { Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../../components/ui';
import { formatDay, formatTime, istMonth } from '../../lib/time';

const mapLink = 'inline-flex min-h-11 items-center text-sm font-medium text-blue-800 underline';

/**
 * 2026-12-11: a field worker's own travel. km per day (measured while working with My Day open,
 * paused on breaks), the places they checked in at, and a route link that opens Google Maps
 * only when they press it.
 */
export function MyTravelPage() {
  const user = useUser();
  const thisMonth = istMonth(serverNow());
  const [month, setMonth] = useState(thisMonth);
  const field = user.workType === 'FIELD';
  const travel = useQuery({
    queryKey: ['my-travel', month],
    queryFn: () => getMyTravel(month),
    enabled: field,
    placeholderData: keepPreviousData,
  });

  if (!field) {
    return (
      <div className="space-y-4">
        <PageHeader title="My travel" />
        <EmptyState title="Only for field workers" />
      </div>
    );
  }
  const data = travel.data;
  return (
    <div className="space-y-4">
      <PageHeader title="My travel" />
      <p className="text-sm text-gray-700">
        Your km is measured while you work with My Day open, and paused on breaks. It is the
        straight-line distance along your route; the road distance is longer.
      </p>
      <MonthPicker month={month} maxMonth={thisMonth} onChange={setMonth} />
      {travel.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={travel.error} />
      {data && (
        <dl className="grid grid-cols-2 gap-2 text-center">
          <Stat label="km this month" value={data.totalKm.toFixed(1)} />
          <Stat label="Days" value={String(data.days.length)} />
        </dl>
      )}
      {data && data.days.length === 0 && <EmptyState title="No travel this month" />}
      <ul className="space-y-3" data-testid="my-travel-days">
        {data?.days.map((day) => (
          <li key={day.date}>
            <Card className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">{formatDay(day.date)}</h2>
                <span className="text-sm font-medium tabular-nums">{day.km.toFixed(1)} km</span>
              </div>
              {day.checkIns.length > 0 && (
                <ol className="divide-y divide-gray-100 text-sm">
                  {day.checkIns.map((c) => (
                    <li key={c.at} className="py-1.5 break-words">
                      <span className="font-medium">{formatTime(c.at)}</span> · Check-in
                      {c.placeName && <span className="text-gray-700"> · {c.placeName}</span>}
                    </li>
                  ))}
                </ol>
              )}
              {day.routeUrl && (
                <a
                  href={day.routeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={mapLink}
                >
                  Open route in map
                </a>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
