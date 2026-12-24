import { TASK_STATUSES, type JobRole, type Task, type TaskStatus } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { listEmployees } from '../../api/employees';
import { listJobRoles } from '../../api/jobRoles';
import { listProjects } from '../../api/projects';
import { listTasks } from '../../api/tasks';
import {
  PlainText,
  PriorityBadge,
  SetPriceForm,
  TaskPriceTime,
  TaskStatusBadge,
} from '../../components/TaskViews';
import { Icon } from '../../components/icons';
import { useAssignees } from '../../components/useAssignees';
import { ScopeNav } from '../../components/WorkViews';
import {
  Button,
  EmptyState,
  ErrorBox,
  PageHeader,
  SelectField,
  Spinner,
  type Tone,
} from '../../components/ui';
import { initials } from '../../layouts/AppShell';
import { TASK_STATUS, roleLabel } from '../../lib/labels';
import { sortTasks } from '../../lib/tasks';
import { formatDateTime } from '../../lib/time';
import { originalLabel, senderText, workBase, type WorkScope } from '../../lib/workScope';
import { AssignTaskModal } from './AssignTaskModal';
import { DirectTaskModal } from './DirectTaskModal';
import { TaskFormModal, type TaskFormTarget } from './projects/TaskFormModal';

/**
 * O-4: every sent task by status, with filters. Columns on a computer, one status at a time on
 * a phone. A sub-admin (Phase 14) sees the tasks in their scope: their departments' employees,
 * their own, the ones they sent and every task of the projects they run.
 */
export function TasksPage({ scope = 'owner' }: { scope?: WorkScope }) {
  const base = workBase(scope);
  const [assigneeId, setAssigneeId] = useState('');
  const [jobRoleId, setJobRoleId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [phoneStatus, setPhoneStatus] = useState<TaskStatus>('PENDING');
  const [direct, setDirect] = useState(false);
  const [assigning, setAssigning] = useState<Task | null>(null);
  const [form, setForm] = useState<TaskFormTarget | null>(null);

  const filter = {
    assigneeId: assigneeId || undefined,
    jobRoleId: jobRoleId || undefined,
    projectId: projectId || undefined,
  };
  const tasks = useQuery({
    queryKey: ['tasks', filter],
    queryFn: () => listTasks(filter),
    refetchInterval: 30_000,
  });
  // Owner: all employees (removed ones may still have tasks on the board). Sub-admin: the
  // people they can send to.
  const employees = useQuery({
    queryKey: ['employees', {}],
    queryFn: () => listEmployees(),
    enabled: scope === 'owner',
  });
  const team = useAssignees(scope);
  const people =
    scope === 'owner'
      ? (employees.data ?? []).map((e) => ({
          id: e.id,
          name: e.status === 'DEACTIVATED' ? `${e.name} (removed)` : e.name,
        }))
      : (team.data ?? []);
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles });
  const projects = useQuery({ queryKey: ['projects'], queryFn: listProjects });
  const projectIds = new Set((projects.data ?? []).map((p) => p.id));

  const byStatus = (status: TaskStatus) =>
    sortTasks((tasks.data ?? []).filter((t) => t.status === status));
  const actions = {
    scope,
    // A sub-admin opens only the projects they run (the server would say 404 for the rest).
    projectHref: (id: string) => (projectIds.has(id) ? `${base}/projects/${id}` : null),
    onAssign: setAssigning,
    onEdit: (task: Task) => setForm({ kind: 'edit', task }),
  };

  return (
    <div>
      <PageHeader
        title={scope === 'team' ? 'Team tasks' : 'Tasks'}
        description="Every task by status. Blocked tasks are red: someone is stuck."
        actions={<Button onClick={() => setDirect(true)}>Direct task</Button>}
      />
      <ScopeNav scope={scope} />
      <div className="mb-5 grid grid-cols-2 gap-3 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm md:grid-cols-3 md:p-4">
        <SelectField
          label="Team member"
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
        >
          <option value="">Everyone</option>
          {people.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Role" value={jobRoleId} onChange={(e) => setJobRoleId(e.target.value)}>
          <option value="">All roles</option>
          {roles.data?.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Project"
          value={projectId}
          className="col-span-2 md:col-span-1"
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="">All projects</option>
          {projects.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </SelectField>
      </div>
      {tasks.isPending && <Spinner label="Loading tasks…" />}
      <ErrorBox error={tasks.error} />
      {tasks.data?.length === 0 && (
        <EmptyState title="No tasks here">
          Send tasks from a{' '}
          <Link to={`${base}/projects`} className="text-blue-800 underline">
            project
          </Link>
          , or press “Direct task”.
        </EmptyState>
      )}
      {tasks.data && tasks.data.length > 0 && (
        <>
          {/* Phones: one status at a time. */}
          <div className="space-y-3 md:hidden">
            <SelectField
              label="Show"
              value={phoneStatus}
              onChange={(e) => setPhoneStatus(e.target.value as TaskStatus)}
            >
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS[s].label} ({byStatus(s).length})
                </option>
              ))}
            </SelectField>
            <TaskList tasks={byStatus(phoneStatus)} roles={roles.data} {...actions} />
          </div>
          {/* Wider screens: a column per status (two rows of two on a narrow screen). */}
          <div className="hidden items-start gap-4 md:grid md:grid-cols-2 xl:grid-cols-4">
            {TASK_STATUSES.map((status) => (
              <BoardColumn key={status} status={status} count={byStatus(status).length}>
                <TaskList tasks={byStatus(status)} roles={roles.data} inColumn {...actions} />
              </BoardColumn>
            ))}
          </div>
        </>
      )}
      <DirectTaskModal open={direct} scope={scope} onClose={() => setDirect(false)} />
      <AssignTaskModal task={assigning} scope={scope} onClose={() => setAssigning(null)} />
      <TaskFormModal target={form} onClose={() => setForm(null)} />
    </div>
  );
}

/** Each status's colour on the board: the column's top edge, icon and count. */
const COLUMN_TONE: Record<Tone, { edge: string; icon: string; count: string }> = {
  amber: {
    edge: 'border-t-amber-400',
    icon: 'text-amber-600',
    count: 'bg-amber-100 text-amber-900',
  },
  blue: { edge: 'border-t-blue-500', icon: 'text-blue-600', count: 'bg-blue-100 text-blue-900' },
  red: { edge: 'border-t-red-500', icon: 'text-red-600', count: 'bg-red-100 text-red-900' },
  green: {
    edge: 'border-t-green-500',
    icon: 'text-green-600',
    count: 'bg-green-100 text-green-900',
  },
  grey: { edge: 'border-t-gray-400', icon: 'text-gray-600', count: 'bg-gray-200 text-gray-800' },
};

function BoardColumn({
  status,
  count,
  children,
}: {
  status: TaskStatus;
  count: number;
  children: ReactNode;
}) {
  const { label, tone, icon } = TASK_STATUS[status];
  const style = COLUMN_TONE[tone];
  return (
    <section
      aria-label={label}
      className={`min-w-0 rounded-2xl border border-t-4 border-gray-200 bg-slate-50/80 p-3 ${style.edge}`}
    >
      <h2 className="mb-3 flex items-center gap-2 px-1 text-sm font-bold text-gray-900">
        <Icon name={icon} className={`h-5 w-5 ${style.icon}`} />
        <span className="flex-1">{label}</span>
        <span
          className={`min-w-7 rounded-full px-2 py-0.5 text-center text-xs font-bold ${style.count}`}
        >
          {count}
        </span>
      </h2>
      {children}
    </section>
  );
}

function TaskList({
  tasks,
  roles,
  scope,
  projectHref,
  onAssign,
  onEdit,
  inColumn = false,
}: {
  tasks: Task[];
  roles: JobRole[] | undefined;
  /** In a status column the status badge would repeat the column's heading. */
  inColumn?: boolean;
  scope: WorkScope;
  projectHref: (id: string) => string | null;
  onAssign: (task: Task) => void;
  onEdit: (task: Task) => void;
}) {
  if (tasks.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-gray-300 bg-white/60 px-3 py-6 text-center text-sm text-gray-500">
        No tasks
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {tasks.map((task) => {
        const href = task.project && projectHref(task.project.id);
        const sender = senderText(task.createdBy, scope);
        return (
          <li
            key={task.id}
            data-testid="board-task"
            className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md"
          >
            <p className="leading-snug font-semibold break-words text-gray-900">{task.title}</p>
            <div className="mt-2 flex flex-wrap gap-1 whitespace-nowrap">
              <PriorityBadge priority={task.priority} />
              {!inColumn && <TaskStatusBadge status={task.status} />}
            </div>
            <p className="mt-1 truncate text-xs text-gray-600">
              {task.project ? (
                href ? (
                  <Link to={href} className="text-blue-800 underline-offset-2 hover:underline">
                    {task.project.title}
                  </Link>
                ) : (
                  task.project.title
                )
              ) : (
                'Direct task'
              )}
              {' · '}
              {roleLabel(roles, task.jobRoleId)}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <span
                aria-hidden
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-800"
              >
                {task.assigneeName ? initials(task.assigneeName) : '?'}
              </span>
              <span className="min-w-0 truncate text-sm text-gray-800">
                {task.assigneeName ?? '—'}
              </span>
            </div>
            {/* The server sends no price to a sub-admin (Phase 15). */}
            <div className="mt-3 empty:hidden">
              <TaskPriceTime price={task.price} trackedMs={task.trackedMs} />
            </div>
            {task.status === 'BLOCKED' && task.blockedReason && (
              <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-800">
                Blocked: {task.blockedReason}
              </p>
            )}
            <div className="mt-3 border-t border-gray-100 pt-2">
              <p className="flex items-center gap-1.5 text-xs text-gray-500">
                <Icon name="clock" className="h-3.5 w-3.5" />
                {task.completedAt
                  ? `Completed ${formatDateTime(task.completedAt)}`
                  : task.assignedAt && `Sent ${formatDateTime(task.assignedAt)}`}
              </p>
              {sender && <p className="mt-0.5 text-xs text-gray-600">{sender}</p>}
            </div>
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-semibold text-blue-800 [&::-webkit-details-marker]:hidden">
                Details
                <Icon
                  name="chevronDown"
                  className="h-4 w-4 transition-transform group-open:rotate-180"
                />
              </summary>
              <PlainText text={task.descriptionTechnical} className="text-sm text-gray-800" />
              {task.descriptionOriginal && (
                <p className="mt-2 text-xs text-gray-600">
                  {originalLabel(task.createdBy, scope)}: {task.descriptionOriginal}
                </p>
              )}
              {scope === 'owner' && <SetPriceForm task={task} />}
              {task.status !== 'COMPLETED' && !task.canEdit && (
                <p className="mt-2 text-xs text-gray-600">Only the owner can edit this task.</p>
              )}
              {task.status !== 'COMPLETED' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {task.canEdit && (
                    <Button variant="secondary" onClick={() => onEdit(task)}>
                      Edit
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => onAssign(task)}>
                    Send to someone else
                  </Button>
                </div>
              )}
            </details>
          </li>
        );
      })}
    </ul>
  );
}
