import type { PaidLeaveAddResult, PaidLeaveSkipReason } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { serverNow } from '../api/clock';
import { addPaidLeave, listPaidLeave, removePaidLeave } from '../api/holidays';
import { formatDay, istDate } from '../lib/time';
import { Button, Card, ErrorBox, Field, Notice } from './ui';

const SKIP_REASON: Record<PaidLeaveSkipReason, string> = {
  SUNDAY: 'Sunday',
  HOLIDAY: 'holiday',
  ALREADY: 'already paid leave',
};

/** "Added 4 days. Skipped: Sun, 25 Oct 2026 (Sunday)." */
export function paidLeaveResultText(result: PaidLeaveAddResult): string {
  const added =
    result.added.length === 0
      ? 'No days added.'
      : `Added ${result.added.length} ${result.added.length === 1 ? 'day' : 'days'}.`;
  if (result.skipped.length === 0) return added;
  const skipped = result.skipped
    .map((s) => `${formatDay(s.day)} (${SKIP_REASON[s.reason]})`)
    .join(', ');
  return `${added} Skipped: ${skipped}.`;
}

/**
 * Phase 16, owner: an Office or Field worker's paid-leave days. On paid leave they have no break
 * times or day alerts; Phase 17 pays these days. Sundays and holidays are never stored.
 */
export function PaidLeaveCard({ userId, canAdd }: { userId: string; canAdd: boolean }) {
  const queryClient = useQueryClient();
  const [year, setYear] = useState(() => Number(istDate(serverNow()).slice(0, 4)));
  const key = ['paid-leave', userId, year];
  const leave = useQuery({ queryKey: key, queryFn: () => listPaidLeave(userId, year) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['paid-leave', userId] });

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => addPaidLeave(userId, { from, to: to || from }),
    onSuccess: async (res) => {
      setResult(paidLeaveResultText(res));
      setFrom('');
      setTo('');
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (day: string) => removePaidLeave(userId, day),
    onSettled: refresh,
  });
  const ready = /^\d{4}-\d{2}-\d{2}$/.test(from) && (to === '' || to >= from);
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    if (ready) add.mutate();
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Paid leave</h2>
      <p className="text-sm text-gray-700">
        On paid leave there are no break times or working-hours alerts. Sundays and holidays in a
        range are skipped.
      </p>
      {canAdd && (
        <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field
            label="From"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="sm:w-48"
          />
          <Field
            label="To (leave empty for one day)"
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="sm:w-56"
          />
          <Button type="submit" loading={add.isPending} disabled={!ready}>
            Add paid leave
          </Button>
        </form>
      )}
      <ErrorBox error={add.error ?? remove.error} />
      {result && (
        <div data-testid="paid-leave-result">
          <Notice tone="green">{result}</Notice>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          disabled={year <= 2020}
          onClick={() => setYear(year - 1)}
          aria-label="Previous year"
        >
          ‹ {year - 1}
        </Button>
        <span className="font-medium">{year}</span>
        <Button
          variant="ghost"
          disabled={year >= 2100}
          onClick={() => setYear(year + 1)}
          aria-label="Next year"
        >
          {year + 1} ›
        </Button>
      </div>
      <ErrorBox error={leave.error} />
      {leave.data &&
        (leave.data.days.length === 0 ? (
          <p className="text-sm text-gray-600">No paid leave in {year}.</p>
        ) : (
          <ul className="divide-y divide-gray-200" data-testid="paid-leave-list">
            {leave.data.days.map((day) => (
              <li key={day} className="flex items-center justify-between gap-2 py-1">
                <span className="text-sm text-gray-900">{formatDay(day)}</span>
                <Button
                  variant="ghost"
                  loading={remove.isPending && remove.variables === day}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(day)}
                  aria-label={`Remove paid leave on ${formatDay(day)}`}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ))}
    </Card>
  );
}
