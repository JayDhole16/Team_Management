import type { Holiday } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { addHoliday, listHolidays, removeHoliday, renameHoliday } from '../../api/holidays';
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  PageHeader,
  Spinner,
} from '../../components/ui';
import { serverNow } from '../../api/clock';
import { formatDay, istDate } from '../../lib/time';
import { holidayAddedText } from '../../lib/workday';

export const HOLIDAYS_KEY = ['holidays'] as const;

/** This year in India (the default of the year picker). */
const thisYear = () => Number(istDate(serverNow()).slice(0, 4));
/** The years the server accepts (YearQuerySchema). */
const FIRST_YEAR = 2020;
const LAST_YEAR = 2100;

/**
 * Phase 16: company holidays. On a holiday nobody has break times or day alerts, and a paid-leave
 * range skips it. Phase 17 pays holidays in the salary.
 */
export function HolidaysPage() {
  const [year, setYear] = useState(thisYear);
  const holidays = useQuery({
    queryKey: [...HOLIDAYS_KEY, year],
    queryFn: () => listHolidays(year),
  });

  return (
    <div className="space-y-4">
      <PageHeader title="Holidays" />
      <p className="text-sm text-gray-700 md:max-w-2xl">
        Company holidays for everyone. On a holiday there are no break times or working-hours
        alerts. Adding a holiday on a day someone already has paid leave removes that leave (the day
        counts once, as the holiday). Sundays are always off, so you do not need to add them.
      </p>
      <AddHoliday onAdded={(day) => setYear(Number(day.slice(0, 4)))} />
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="secondary"
            disabled={year <= FIRST_YEAR}
            onClick={() => setYear(year - 1)}
            aria-label="Previous year"
          >
            ‹ {year - 1}
          </Button>
          <h2 className="text-lg font-semibold" data-testid="holiday-year">
            {year}
          </h2>
          <Button
            variant="secondary"
            disabled={year >= LAST_YEAR}
            onClick={() => setYear(year + 1)}
            aria-label="Next year"
          >
            {year + 1} ›
          </Button>
        </div>
        {holidays.isPending && <Spinner label="Loading holidays…" />}
        <ErrorBox error={holidays.error} />
        {holidays.data &&
          (holidays.data.length === 0 ? (
            <EmptyState title={`No holidays in ${year}`}>Add them above.</EmptyState>
          ) : (
            <ul className="divide-y divide-gray-200" data-testid="holiday-list">
              {holidays.data.map((h) => (
                <li key={h.id} className="py-2">
                  <HolidayRow holiday={h} />
                </li>
              ))}
            </ul>
          ))}
      </Card>
    </div>
  );
}

function useRefreshHolidays() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: HOLIDAYS_KEY });
}

function AddHoliday({ onAdded }: { onAdded: (day: string) => void }) {
  const refresh = useRefreshHolidays();
  const queryClient = useQueryClient();
  const [day, setDay] = useState('');
  const [name, setName] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => addHoliday({ day, name: name.trim() }),
    onMutate: () => setDone(null),
    onSuccess: async (holiday) => {
      setDay('');
      setName('');
      setDone(holidayAddedText(holiday.name, holiday.paidLeaveRemoved));
      // Paid-leave cards still open elsewhere drop the removed days.
      if (holiday.paidLeaveRemoved > 0) {
        await queryClient.invalidateQueries({ queryKey: ['paid-leave'] });
      }
      onAdded(holiday.day);
      await refresh();
    },
  });
  const ready = /^\d{4}-\d{2}-\d{2}$/.test(day) && name.trim().length > 0;
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (ready) add.mutate();
  }
  return (
    <Card>
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field
          label="Date"
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
          className="sm:w-48"
        />
        <Field
          label="Name"
          placeholder="For example: Diwali"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          className="flex-1"
        />
        <Button type="submit" loading={add.isPending} disabled={!ready}>
          Add holiday
        </Button>
      </form>
      <div className="mt-2">
        <ErrorBox error={add.error} />
        {done && (
          <p className="text-sm text-green-700" role="status" data-testid="holiday-added">
            {done}
          </p>
        )}
      </div>
    </Card>
  );
}

function HolidayRow({ holiday }: { holiday: Holiday }) {
  const refresh = useRefreshHolidays();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(holiday.name);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const rename = useMutation({
    mutationFn: () => renameHoliday(holiday.id, name.trim()),
    onSuccess: async () => {
      setEditing(false);
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => removeHoliday(holiday.id),
    onSuccess: async () => {
      setConfirmRemove(false);
      await refresh();
    },
  });

  if (editing) {
    return (
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) rename.mutate();
        }}
      >
        <Field
          label={`New name for ${formatDay(holiday.day)}`}
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          className="flex-1"
        />
        <Button type="submit" loading={rename.isPending} disabled={!name.trim()}>
          Save
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setName(holiday.name);
            setEditing(false);
            rename.reset();
          }}
        >
          Cancel
        </Button>
        <ErrorBox error={rename.error} />
      </form>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2" data-testid="holiday-row">
      <div className="min-w-0">
        <p className="font-medium break-words text-gray-900">{holiday.name}</p>
        <p className="text-sm text-gray-600">{formatDay(holiday.day)}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => setEditing(true)}>
          Rename
        </Button>
        <Button variant="ghost" onClick={() => setConfirmRemove(true)}>
          Remove
        </Button>
      </div>
      <Modal
        open={confirmRemove}
        title="Remove this holiday?"
        onClose={() => setConfirmRemove(false)}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            {holiday.name} on {formatDay(holiday.day)} becomes a normal working day again.
          </p>
          <ErrorBox error={remove.error} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              Remove holiday
            </Button>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
