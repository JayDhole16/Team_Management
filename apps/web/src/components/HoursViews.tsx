import type { MonthHours, ReportSession } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { serverNow } from '../api/clock';
import { fetchMonthHours, fetchTodayHours } from '../api/reports';
import { DAY_FLAG_TEXT, END_REASON_LABEL } from '../lib/labels';
import {
  formatDateTime,
  formatDay,
  formatHours,
  formatMonth,
  formatTime,
  istMonth,
  shiftMonth,
} from '../lib/time';
import type { IconName } from './icons';
import { Button, Card, EmptyState, ErrorBox, StatTile, type Tone } from './ui';

export function MonthPicker({
  month,
  maxMonth,
  onChange,
}: {
  month: string;
  maxMonth: string;
  onChange: (month: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="secondary"
        aria-label="Previous month"
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        ‹
      </Button>
      <span className="min-w-36 text-center font-medium">{formatMonth(month)}</span>
      <Button
        variant="secondary"
        aria-label="Next month"
        disabled={month >= maxMonth}
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        ›
      </Button>
    </div>
  );
}

/** Month summary and per-day list. Idle time is shown separately, never deducted (PRD Q1). */
export function MonthHoursView({ data }: { data: MonthHours }) {
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Total" value={formatHours(data.totalSec)} />
        <Stat label="Idle (included)" value={formatHours(data.idleSec)} />
        <Stat label="Days worked" value={String(data.workDays)} />
      </dl>
      {data.days.length === 0 ? (
        <EmptyState title="No time logged this month" />
      ) : (
        <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
          {data.days.map((day) => (
            <li key={day.date} className="px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-gray-800">{formatDay(day.date)}</span>
                <span className="text-sm font-medium">
                  {formatHours(day.workedSec)}
                  {day.idleSec > 0 && (
                    <span className="ml-2 font-normal text-gray-500">
                      idle {formatHours(day.idleSec)}
                    </span>
                  )}
                </span>
              </div>
              {day.flags.map((flag) => (
                <p key={flag} className="mt-1 text-xs text-amber-800">
                  ⚠ {DAY_FLAG_TEXT[flag]}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Time counts only while the desktop agent runs (decided 2026-12-08). */
export function sessionCountNote(s: Pick<ReportSession, 'startedAt' | 'countedFrom'>): string {
  if (s.countedFrom === null) return ' · not counted (desktop agent not running)';
  if (Date.parse(s.countedFrom) > Date.parse(s.startedAt)) {
    return ` · counted from ${formatTime(s.countedFrom)} (desktop agent started)`;
  }
  return '';
}

/** Sessions of the month, newest first; the gaps between them are the breaks. */
export function SessionList({ data }: { data: MonthHours }) {
  if (data.sessions.length === 0) return null;
  const sessions = [...data.sessions].reverse();
  return (
    <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white text-sm">
      {sessions.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <span>
            {formatDateTime(s.startedAt)} – {s.endedAt ? formatTime(s.endedAt) : 'now'}
          </span>
          <span className="text-gray-600">
            {formatHours(s.workedSec)}
            {s.endReason && ` · ${END_REASON_LABEL[s.endReason]}`}
            {sessionCountNote(s)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Stat({
  label,
  value,
  tone,
  to,
  hint,
  icon,
}: {
  label: string;
  value: string;
  tone?: Tone;
  to?: string;
  hint?: string;
  icon?: IconName;
}) {
  return <StatTile label={label} value={value} tone={tone} to={to} hint={hint} icon={icon} />;
}

/**
 * Another person's hours: the owner's employee page and a sub-admin's team member page
 * (Phase 13; the server checks that the member is in the sub-admin's departments).
 */
export function UserHoursCard({ userId }: { userId: string }) {
  const [month, setMonth] = useState(() => istMonth(serverNow()));
  const today = useQuery({
    queryKey: ['hours-today', userId],
    queryFn: () => fetchTodayHours({ userId }),
    refetchInterval: 60_000,
  });
  const monthly = useQuery({
    queryKey: ['hours-month', userId, month],
    queryFn: () => fetchMonthHours({ userId, month }),
  });
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Hours</h2>
      <dl className="mb-4 grid grid-cols-2 gap-2">
        <Stat label="Today" value={today.data ? formatHours(today.data.todaySec) : '…'} />
        <Stat label="This month" value={today.data ? formatHours(today.data.monthSec) : '…'} />
      </dl>
      <div className="mb-3">
        <MonthPicker month={month} maxMonth={istMonth(serverNow())} onChange={setMonth} />
      </div>
      <ErrorBox error={today.error ?? monthly.error} />
      {monthly.data && (
        <div className="space-y-4">
          <MonthHoursView data={monthly.data} />
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm text-blue-800">
              Sessions and breaks
            </summary>
            <SessionList data={monthly.data} />
          </details>
        </div>
      )}
    </Card>
  );
}
