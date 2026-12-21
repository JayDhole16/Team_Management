import { LLM_UNAVAILABLE_MESSAGE, PROJECT_MAX_TASKS, type ProjectDetail } from '@lk/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useReducer, useState } from 'react';
import { breakdownBrief, isAiFailure } from '../../../api/ai';
import { listJobRoles } from '../../../api/jobRoles';
import { addProjectTasks } from '../../../api/projects';
import { PlainText, useInvalidateTasks } from '../../../components/TaskViews';
import { Button, Card, ErrorBox, Notice, Spinner, TextAreaField } from '../../../components/ui';
import { useAiHealth } from '../../../hooks/useAiHealth';
import { useLeaveWarning } from '../../../hooks/useLeaveWarning';
import { DraftTaskCard } from './DraftTaskCard';
import { draftReducer, initialDraft, toCreateBody, validateDraft } from './projectDraft';

/** The most the AI reads at once (BreakdownBodySchema). */
const BRIEF_MAX = 3000;

/**
 * A project with no tasks yet (e.g. just made from a client's request): the AI suggests them from
 * the team summary, the owner edits them, then all are saved together. The AI gets only the text
 * in this box, which starts as the summary the owner wrote, never the client's own words.
 */
export function GenerateTasksCard({ project }: { project: ProjectDetail }) {
  // null = not edited: follows the summary when that changes.
  const [edited, setEdited] = useState<string | null>(null);
  const brief = edited ?? project.summaryTechnical.slice(0, BRIEF_MAX);
  const [draft, dispatch] = useReducer(draftReducer, initialDraft);
  const [showErrors, setShowErrors] = useState(false);
  const invalidate = useInvalidateTasks();
  const ai = useAiHealth();
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles });

  const generate = useMutation({
    mutationFn: () => breakdownBrief(brief.trim()),
    onSuccess: (result) => {
      setShowErrors(false);
      dispatch({ type: 'generated', result });
    },
  });
  const save = useMutation({
    mutationFn: () => addProjectTasks(project.id, { tasks: toCreateBody(draft).tasks }),
    onSuccess: async () => {
      dispatch({ type: 'reset' });
      await invalidate();
    },
  });

  const reviewing = draft.mode !== null;
  useLeaveWarning(reviewing, 'Leave this page? The suggested tasks are not saved yet.');

  // Once the project has tasks this is done, unless suggestions are still being worked on.
  if (project.tasks.length > 0 && !reviewing && !generate.isPending) return null;

  const taskErrors = validateDraft(draft).tasks;
  const tooMany = draft.tasks.length > PROJECT_MAX_TASKS;

  function onGenerate() {
    if (
      reviewing &&
      !window.confirm('Ask the AI again? This replaces the tasks below, including your edits.')
    ) {
      return;
    }
    generate.mutate();
  }

  function onSave() {
    setShowErrors(true);
    if (Object.keys(taskErrors).length === 0) save.mutate();
  }

  return (
    <>
      <Card className="space-y-3">
        <div>
          <h3 className="font-semibold">Let the AI suggest the tasks</h3>
          <p className="text-sm text-gray-600">
            You check and change them before anything is saved. Or press Add task to write them
            yourself.
          </p>
        </div>
        <TextAreaField
          label="What the AI reads"
          hint="Starts as your summary. Add details here if you like; leave out the client's private details."
          rows={4}
          maxLength={BRIEF_MAX}
          value={brief}
          onChange={(e) => setEdited(e.target.value)}
        />
        {ai.data !== undefined && ai.data.status !== 'ok' && (
          <Notice tone="amber">{LLM_UNAVAILABLE_MESSAGE}</Notice>
        )}
        {generate.isPending && (
          <Spinner label="The AI is planning the tasks… this can take up to a minute." />
        )}
        <ErrorBox error={generate.error}>
          {isAiFailure(generate.error) && (
            <span className="mt-1 block">You can still add tasks by hand with Add task.</span>
          )}
        </ErrorBox>
        <Button
          onClick={onGenerate}
          disabled={brief.trim().length < 10 || save.isPending}
          loading={generate.isPending}
        >
          {reviewing ? 'Generate again' : 'Generate tasks with AI'}
        </Button>
      </Card>

      {reviewing && (
        <section className="space-y-3" aria-label="Suggested tasks">
          <h3 className="font-semibold">Suggested tasks ({draft.tasks.length}), not saved yet</h3>
          {draft.questions.length > 0 && (
            <Notice tone="amber">
              <span className="font-medium">The AI needs more details:</span>
              <ul className="list-disc space-y-1 pl-5">
                {draft.questions.map((q, i) => (
                  <li key={i}>
                    <PlainText text={q} />
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          {draft.tasks.map((task, index) => (
            <DraftTaskCard
              key={task.key}
              number={index + 1}
              task={task}
              dispatch={dispatch}
              errors={showErrors ? taskErrors[task.key] : undefined}
              roles={roles.data ?? []}
            />
          ))}
          <ErrorBox
            error={tooMany ? `At most ${PROJECT_MAX_TASKS} tasks at a time.` : save.error}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={onSave}
              disabled={draft.tasks.length === 0 || tooMany || generate.isPending}
              loading={save.isPending}
            >
              Save {draft.tasks.length === 1 ? '1 task' : `${draft.tasks.length} tasks`}
            </Button>
            <Button
              variant="secondary"
              disabled={save.isPending || generate.isPending}
              onClick={() => dispatch({ type: 'reset' })}
            >
              Discard
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
