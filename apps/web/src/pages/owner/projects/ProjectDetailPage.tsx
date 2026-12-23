import type { ProjectDetail, Task } from '@lk/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useUser } from '../../../auth/AuthProvider';
import { openProjectChat } from '../../../api/chats';
import { listDepartments } from '../../../api/departments';
import { listEmployees } from '../../../api/employees';
import { listJobRoles } from '../../../api/jobRoles';
import { getProject, setProjectManager, updateProject } from '../../../api/projects';
import { deleteTask } from '../../../api/tasks';
import {
  PlainText,
  PriorityBadge,
  SetPriceForm,
  TaskPriceTime,
  TaskStatusBadge,
  useInvalidateTasks,
} from '../../../components/TaskViews';
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Notice,
  PageHeader,
  SelectField,
  Spinner,
  TextAreaField,
} from '../../../components/ui';
import { ProgressBar } from '../../../components/WorkViews';
import { countsText, percentOf } from '../../../lib/completion';
import { roleLabel } from '../../../lib/labels';
import { formatDateTime } from '../../../lib/time';
import { senderText, subAdminChoices, workBase, type WorkScope } from '../../../lib/workScope';
import { AssignTaskModal } from '../AssignTaskModal';
import { GenerateTasksCard } from './GenerateTasksCard';
import { TaskFormModal, type TaskFormTarget } from './TaskFormModal';

/**
 * Summary, every task with its status, and per task: Assign, Edit, Delete. The owner also
 * chooses the sub-admin who runs it (Phase 14); that sub-admin sees the whole project and
 * sends tasks to their departments.
 */
export function ProjectDetailPage({ scope = 'owner' }: { scope?: WorkScope }) {
  const { id = '' } = useParams();
  const base = workBase(scope);
  const project = useQuery({
    queryKey: ['project', id],
    queryFn: () => getProject(id),
    refetchInterval: 30_000,
  });
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles });
  const [assigning, setAssigning] = useState<Task | null>(null);
  const [form, setForm] = useState<TaskFormTarget | null>(null);
  const invalidate = useInvalidateTasks();
  const remove = useMutation({ mutationFn: deleteTask, onSuccess: invalidate });
  const user = useUser();
  const navigate = useNavigate();
  // Phase 18: the project's group chat (the owner, its sub-admin and everyone with a task in it).
  const chat = useMutation({
    mutationFn: () => openProjectChat(id),
    onSuccess: (c) => void navigate(`${scope === 'owner' ? '/owner' : '/me'}/chats/${c.id}`),
  });

  if (project.isPending) return <Spinner label="Loading project…" />;
  // An error wins over the last copy: a sub-admin whose project was taken back gets a 404
  // and must not keep its buttons.
  if (project.isError || !project.data) {
    return (
      <div className="space-y-4">
        <Link
          to={`${base}/projects`}
          className="inline-flex min-h-11 items-center text-sm text-blue-800"
        >
          ‹ All projects
        </Link>
        <ErrorBox error={project.error ?? 'This project could not be loaded.'} />
      </div>
    );
  }
  const p = project.data;

  return (
    <div className="space-y-4">
      <Link
        to={`${base}/projects`}
        className="inline-flex min-h-11 items-center text-sm text-blue-800"
      >
        ‹ All projects
      </Link>
      <PageHeader
        title={p.title}
        actions={
          scope === 'owner' || p.managerId === user.id ? (
            <Button variant="secondary" loading={chat.isPending} onClick={() => chat.mutate()}>
              Open group chat
            </Button>
          ) : undefined
        }
      />
      <ErrorBox error={chat.error} />
      <ProgressBar {...percentOf(p.counts)} />
      <SummaryCard key={p.updatedAt} project={p} />
      {scope === 'owner' && <SubAdminCard project={p} />}

      <section className="space-y-3" aria-label="Tasks">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Tasks</h2>
            <p className="text-sm text-gray-600">{countsText(p.counts)}</p>
          </div>
          <Button variant="secondary" onClick={() => setForm({ kind: 'add', projectId: p.id })}>
            Add task
          </Button>
        </div>
        <ErrorBox error={remove.error} />
        <GenerateTasksCard key={p.id} project={p} />
        {p.tasks.map((task) => {
          const unsent = task.assigneeId === null;
          const open = task.status !== 'COMPLETED';
          const sender = senderText(task.createdBy, scope);
          return (
            <Card key={task.id} className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-medium text-gray-900">{task.title}</h3>
                <div className="flex flex-wrap gap-1">
                  <TaskStatusBadge status={task.status} unsent={unsent} />
                  <PriorityBadge priority={task.priority} />
                </div>
              </div>
              <p className="text-sm text-gray-600">
                {roleLabel(roles.data, task.jobRoleId)}
                {task.assigneeName && ` · ${task.assigneeName}`}
                {task.assignedAt && ` · sent ${formatDateTime(task.assignedAt)}`}
              </p>
              {sender && <p className="text-xs text-gray-600">{sender}</p>}
              {open && !task.canEdit && (
                <p className="text-xs text-gray-600">Only the owner can edit this task.</p>
              )}
              <PlainText text={task.descriptionTechnical} className="text-sm text-gray-800" />
              {task.status === 'BLOCKED' && task.blockedReason && (
                <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">
                  Blocked: {task.blockedReason}
                </p>
              )}
              <TaskPriceTime price={task.price} trackedMs={task.trackedMs} />
              {scope === 'owner' && (
                <details>
                  <summary className="min-h-11 cursor-pointer content-center text-sm text-blue-800">
                    {task.price === null ? 'Set price' : 'Change price'}
                  </summary>
                  <SetPriceForm task={task} />
                </details>
              )}
              <div className="flex flex-wrap gap-2">
                {open && (
                  <Button
                    variant={unsent ? 'primary' : 'secondary'}
                    onClick={() => setAssigning(task)}
                  >
                    {unsent ? 'Assign' : 'Send to someone else'}
                  </Button>
                )}
                {task.canEdit && (
                  <Button variant="secondary" onClick={() => setForm({ kind: 'edit', task })}>
                    Edit
                  </Button>
                )}
                {unsent && (
                  <Button
                    variant="ghost"
                    loading={remove.isPending && remove.variables === task.id}
                    onClick={() => {
                      if (window.confirm(`Delete the task “${task.title}”?`))
                        remove.mutate(task.id);
                    }}
                  >
                    Delete
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </section>

      {p.briefOriginal && (
        <details className="rounded-xl border border-gray-200 bg-white p-4">
          <summary className="min-h-11 cursor-pointer content-center font-medium">
            Original description
          </summary>
          <PlainText text={p.briefOriginal} className="mt-2 text-sm text-gray-800" />
        </details>
      )}

      <AssignTaskModal task={assigning} scope={scope} onClose={() => setAssigning(null)} />
      <TaskFormModal target={form} onClose={() => setForm(null)} />
    </div>
  );
}

function SummaryCard({ project }: { project: ProjectDetail }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(project.title);
  const [summary, setSummary] = useState(project.summaryTechnical);
  const invalidate = useInvalidateTasks();
  const save = useMutation({
    mutationFn: () =>
      updateProject(project.id, { title: title.trim(), summaryTechnical: summary.trim() }),
    onSuccess: async () => {
      await invalidate();
      setEditing(false);
    },
  });

  if (!editing) {
    return (
      <Card className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Summary for team members</h2>
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
        </div>
        <PlainText text={project.summaryTechnical} className="text-sm text-gray-800" />
      </Card>
    );
  }
  const invalid = title.trim().length < 2 || !summary.trim();
  return (
    <Card className="space-y-3">
      <Field
        label="Project name"
        value={title}
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
      />
      <TextAreaField
        label="Summary for team members"
        rows={5}
        maxLength={4000}
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
      />
      <ErrorBox error={save.error} />
      <div className="flex gap-2">
        <Button disabled={invalid} loading={save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
        <Button variant="secondary" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

/**
 * Owner only (Phase 14): who runs this project. Only employees with sub-admin access are
 * offered; one who lost the access stays shown until the owner picks someone else.
 */
function SubAdminCard({ project }: { project: ProjectDetail }) {
  const employees = useQuery({
    queryKey: ['employees', { status: 'ACTIVE' }],
    queryFn: () => listEmployees({ status: 'ACTIVE' }),
  });
  const departments = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const [value, setValue] = useState(project.managerId ?? '');
  // Follow a change made elsewhere (another tab, a Remove); after a save it is the same value.
  const [shown, setShown] = useState(project.managerId);
  if (shown !== project.managerId) {
    setShown(project.managerId);
    setValue(project.managerId ?? '');
  }
  const invalidate = useInvalidateTasks();
  const save = useMutation({
    mutationFn: () => setProjectManager(project.id, value || null),
    onSuccess: invalidate,
  });
  const loaded = employees.data !== undefined && departments.data !== undefined;
  const subAdmins = subAdminChoices(employees.data ?? [], departments.data ?? []);
  const current = project.managerId;
  const lostAccess = current !== null && loaded && !subAdmins.some((e) => e.id === current);

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">Sub-admin</h2>
        <p className="text-sm text-gray-600">
          A sub-admin runs this project with you: they see all its tasks and send them to the team
          members of their departments.
        </p>
      </div>
      {lostAccess && (
        <Notice>
          {project.managerName} has no sub-admin access now. Choose someone else, or Nobody.
        </Notice>
      )}
      <ErrorBox error={employees.error ?? departments.error} />
      <SelectField
        label="Sub-admin"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          save.reset();
        }}
      >
        <option value="">Nobody (only you)</option>
        {lostAccess && current && (
          <option value={current}>{project.managerName} (no access now)</option>
        )}
        {subAdmins.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </SelectField>
      {loaded && subAdmins.length === 0 && (
        <p className="text-sm text-gray-600">
          Nobody has sub-admin access yet. Give it on a team member’s page.
        </p>
      )}
      <ErrorBox error={save.error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          disabled={value === (current ?? '')}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          Save sub-admin
        </Button>
        {save.isSuccess && (
          <span role="status" className="text-sm text-green-800">
            Saved.
          </span>
        )}
      </div>
    </Card>
  );
}
