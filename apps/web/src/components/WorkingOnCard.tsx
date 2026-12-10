import { useMutation, useQuery } from '@tanstack/react-query';
import { getWorkingOn, setWorkingOn } from '../api/tasks';
import { formatHours } from '../lib/time';
import { useInvalidateTasks } from './TaskViews';
import { Card, ErrorBox, SelectField, Spinner } from './ui';

export const WORKING_ON_KEY = ['working-on'] as const;

/**
 * Phase 15, freelancers: "Working on" picks the task the time goes to (optional; "Not on a task"
 * counts as normal). Picking a Pending task starts it. A break, End day, Complete or Blocked
 * clears it. The time shown is the server's (refreshed every minute), never a local counter.
 */
export function WorkingOnCard() {
  const invalidate = useInvalidateTasks();
  const workingOn = useQuery({
    queryKey: WORKING_ON_KEY,
    queryFn: getWorkingOn,
    refetchInterval: 60_000,
  });
  const pick = useMutation({
    mutationFn: setWorkingOn,
    // A picked Pending task is now In progress: refresh the task lists too.
    onSuccess: () => invalidate(),
  });

  if (workingOn.isPending) return <Spinner label="Loading…" />;
  if (!workingOn.data) return <ErrorBox error={workingOn.error} />;
  const { current, sessionOpen, choices } = workingOn.data;

  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Working on</h2>
      <SelectField
        label="Task"
        value={current?.taskId ?? ''}
        disabled={!sessionOpen || pick.isPending}
        hint={
          sessionOpen
            ? 'Your time goes to the task you pick. Change it when you switch tasks.'
            : 'Start your day to pick a task.'
        }
        onChange={(e) => pick.mutate(e.target.value || null)}
      >
        <option value="">Not on a task</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.projectTitle ? `${c.title} (${c.projectTitle})` : c.title}
            {c.status === 'PENDING' ? ' · not started' : ''}
          </option>
        ))}
      </SelectField>
      {current && (
        <p className="text-sm text-gray-800" data-testid="working-on-time">
          Time on this task: <strong>{formatHours(current.trackedMs / 1000)}</strong>
        </p>
      )}
      <ErrorBox error={pick.error} />
    </Card>
  );
}
