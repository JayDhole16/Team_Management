import {
  dayPlanFor,
  formatMinutes,
  LUNCH_BREAK_MIN,
  PART_TIME_LUNCH_MAX,
  PART_TIME_MAX_MINUTES,
  PART_TIME_MIN_MINUTES,
  PART_TIME_STEP_MINUTES,
  PART_TIME_TEA_MAX,
  TEA_BREAK_MIN,
  type WorkSchedule,
} from '@lk/shared';
import { SelectField } from './ui';

type PartTime = Extract<WorkSchedule, { employmentType: 'PART_TIME' }>;

/** A new part-time schedule starts at 4 hours a day with one Tea break; the owner changes it. */
export const PART_TIME_START: PartTime = {
  employmentType: 'PART_TIME',
  dayMinutes: 240,
  lunchBreaks: 0,
  teaBreaks: 1,
};

const HOURS = range(PART_TIME_MIN_MINUTES / 60, Math.floor(PART_TIME_MAX_MINUTES / 60));
const MINUTES = range(0, 59 / PART_TIME_STEP_MINUTES).map((i) => i * PART_TIME_STEP_MINUTES);

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.floor(to) - from + 1 }, (_, i) => from + i);
}

/** "Break time a day: 45m (not counted as work)." */
export function breakTimeText(schedule: WorkSchedule): string {
  const plan = dayPlanFor(schedule);
  if (plan.allowanceMinutes === 0) return 'No breaks: Start day to End day is all work time.';
  return `Break time a day: ${formatMinutes(plan.allowanceMinutes)} (not counted as work).`;
}

/**
 * Owner only: full time (8 hours, 1 Lunch and 2 Tea breaks) or part time with the hours a day
 * (breaks not included) and how many Lunch (30 min) and Tea (15 min) breaks they get.
 */
export function ScheduleFields({
  value,
  onChange,
  name,
}: {
  value: WorkSchedule;
  onChange: (schedule: WorkSchedule) => void;
  /** The radio group's name (unique on the page). */
  name: string;
}) {
  const part = value.employmentType === 'PART_TIME' ? value : null;
  const setPart = (change: Partial<Omit<PartTime, 'employmentType'>>) => {
    if (part) onChange({ ...part, ...change });
  };
  const hours = part ? Math.floor(part.dayMinutes / 60) : 0;
  const minutes = part ? part.dayMinutes % 60 : 0;
  // From 1h to 7h 45m: every hour and minute choice is in range; clamp anyway.
  const setDay = (h: number, m: number) =>
    setPart({
      dayMinutes: Math.min(PART_TIME_MAX_MINUTES, Math.max(PART_TIME_MIN_MINUTES, h * 60 + m)),
    });

  const options: { type: WorkSchedule['employmentType']; label: string; help: string }[] = [
    {
      type: 'FULL_TIME',
      label: 'Full time',
      help: '8 hours a day, with 1 Lunch break and 2 Tea breaks (1 hour).',
    },
    {
      type: 'PART_TIME',
      label: 'Part time',
      help: 'Fewer hours a day. You choose the hours and the breaks.',
    },
  ];

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-gray-800">Full time or part time</legend>
      {options.map((o) => (
        <label
          key={o.type}
          className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${value.employmentType === o.type ? 'border-blue-600 bg-blue-50' : 'border-gray-300'}`}
        >
          <input
            type="radio"
            name={name}
            className="mt-1 h-5 w-5"
            checked={value.employmentType === o.type}
            onChange={() =>
              onChange(o.type === 'PART_TIME' ? PART_TIME_START : { employmentType: 'FULL_TIME' })
            }
          />
          <span>
            <span className="block text-sm font-medium">{o.label}</span>
            <span className="block text-xs text-gray-600">{o.help}</span>
          </span>
        </label>
      ))}
      {part && (
        <div className="space-y-3 rounded-lg border border-gray-200 p-3">
          <p className="text-sm font-medium text-gray-800">Working hours a day (without breaks)</p>
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Hours"
              value={hours}
              onChange={(e) => setDay(Number(e.target.value), minutes)}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Minutes"
              value={minutes}
              onChange={(e) => setDay(hours, Number(e.target.value))}
            >
              {MINUTES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label={`Lunch breaks (${LUNCH_BREAK_MIN} min)`}
              value={part.lunchBreaks}
              onChange={(e) => setPart({ lunchBreaks: Number(e.target.value) })}
            >
              {range(0, PART_TIME_LUNCH_MAX).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </SelectField>
            <SelectField
              label={`Tea breaks (${TEA_BREAK_MIN} min)`}
              value={part.teaBreaks}
              onChange={(e) => setPart({ teaBreaks: Number(e.target.value) })}
            >
              {range(0, PART_TIME_TEA_MAX).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </SelectField>
          </div>
          <p className="text-xs text-gray-600">
            {breakTimeText(part)} A salary is paid by the share of {formatMinutes(part.dayMinutes)}{' '}
            a day worked.
          </p>
        </div>
      )}
    </fieldset>
  );
}
