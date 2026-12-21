import type { TaskPriority } from '@lk/shared';
import type { Dispatch } from 'react';
import { Badge, Button, Card, Field, SelectField, TextAreaField } from '../../../components/ui';
import { PRIORITY_OPTIONS } from '../../../lib/labels';
import type { DraftAction, DraftTask, DraftTaskPatch } from './projectDraft';

/** One task the owner checks and edits before saving (New project, and an empty project). */
export function DraftTaskCard({
  number,
  task,
  dispatch,
  errors,
  roles,
}: {
  number: number;
  task: DraftTask;
  dispatch: Dispatch<DraftAction>;
  errors: { title?: string; descriptionTechnical?: string } | undefined;
  roles: { id: string; label: string }[];
}) {
  const update = (patch: DraftTaskPatch) => dispatch({ type: 'task', key: task.key, patch });

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">Task {number}</h3>
        <div className="flex items-center gap-2">
          {task.needsReview && <Badge tone="amber">Check the role</Badge>}
          <Button
            variant="ghost"
            aria-label={`Remove task ${number}`}
            onClick={() => dispatch({ type: 'remove-task', key: task.key })}
          >
            Remove
          </Button>
        </div>
      </div>
      <Field
        label="Task title"
        value={task.title}
        maxLength={200}
        error={errors?.title}
        onChange={(e) => update({ title: e.target.value })}
      />
      <TextAreaField
        label="Task description"
        rows={4}
        maxLength={4000}
        value={task.descriptionTechnical}
        error={errors?.descriptionTechnical}
        onChange={(e) => update({ descriptionTechnical: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Role"
          value={task.jobRoleId}
          onChange={(e) => update({ jobRoleId: e.target.value })}
        >
          <option value="">No role</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Priority"
          value={task.priority}
          onChange={(e) => update({ priority: e.target.value as TaskPriority })}
        >
          {PRIORITY_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </SelectField>
      </div>
    </Card>
  );
}
