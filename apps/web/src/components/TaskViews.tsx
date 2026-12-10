import type { Task, TaskPriority, TaskStatus } from '@lk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState, type FormEvent } from 'react';
import { setTaskPrice } from '../api/tasks';
import { PRIORITY, TASK_STATUS } from '../lib/labels';
import { formatRupees, parsePrice } from '../lib/tasks';
import { formatHours } from '../lib/time';
import { Badge, Button, ErrorBox, Field, Notice } from './ui';

export function TaskStatusBadge({
  status,
  unsent = false,
}: {
  status: TaskStatus;
  unsent?: boolean;
}) {
  if (unsent) return <Badge tone="amber">Not sent yet</Badge>;
  const { label, tone } = TASK_STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const { label, tone } = PRIORITY[priority];
  return <Badge tone={tone}>{label}</Badge>;
}

/**
 * Task, summary and AI text. Always a plain text node (never HTML: LLM output is untrusted),
 * keeping the writer's line breaks.
 */
export function PlainText({ text, className = '' }: { text: string; className?: string }) {
  return <p className={`break-words whitespace-pre-wrap ${className}`}>{text}</p>;
}

/** After any task change: refresh every list that shows tasks. */
export function useInvalidateTasks() {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        ['projects', 'project', 'tasks', 'my-tasks', 'completion', 'working-on'].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      ),
    [queryClient],
  );
}

/**
 * Phase 15: a task's price (the server sends it only to the owner and to the freelancer doing
 * the task) and the time a freelancer tracked on it. Nothing when there is neither.
 */
export function TaskPriceTime({ price, trackedMs }: { price: number | null; trackedMs: number }) {
  const parts = [
    price !== null && `Price: ${formatRupees(price)}`,
    trackedMs > 0 && `Time on this task: ${formatHours(trackedMs / 1000)}`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="text-sm text-gray-800">{parts.join(' · ')}</p>;
}

/** Owner only (the server refuses anyone else): set or clear a task's price in whole rupees. */
export function SetPriceForm({ task }: { task: Pick<Task, 'id' | 'price'> }) {
  const invalidate = useInvalidateTasks();
  const [value, setValue] = useState(task.price === null ? '' : String(task.price));
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: (price: number | null) => setTaskPrice(task.id, price),
    onSuccess: () => invalidate(),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parsePrice(value);
    if (!parsed.ok) {
      setError('Enter whole rupees from 0 to 1,00,00,000, or leave it empty for no price.');
      return;
    }
    setError(undefined);
    save.mutate(parsed.price);
  }

  return (
    <form onSubmit={onSubmit} className="mt-2 space-y-2" noValidate>
      <Field
        label="Price in rupees (optional)"
        inputMode="numeric"
        placeholder="e.g. 5000"
        value={value}
        error={error}
        hint="Only you and the freelancer doing the task see it."
        onChange={(e) => {
          setValue(e.target.value);
          save.reset();
        }}
      />
      <ErrorBox error={save.error} />
      {save.isSuccess && <Notice tone="green">Price saved.</Notice>}
      <Button type="submit" variant="secondary" loading={save.isPending}>
        Save price
      </Button>
    </form>
  );
}
