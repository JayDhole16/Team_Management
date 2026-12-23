import type { CompletionResult, CompletionStatus, CompletionTask } from '@lk/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { serverNow } from '../api/clock';
import { fetchCompletion } from '../api/completion';
import { MonthPicker, Stat } from '../components/HoursViews';
import { ProgressBar } from '../components/WorkViews';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  PageHeader,
  SelectField,
  Spinner,
} from '../components/ui';
import {
  ALL_TIME,
  COMPLETION_STATUS,
  COMPLETION_STATUS_ORDER,
  countsText,
  hasNarrowingFilters,
  readCompletionFilters,
  toCompletionQuery,
  writeCompletionFilters,
  type CompletionFilters,
} from '../lib/completion';
import { formatDateTime, formatDuration, formatHours, formatMonth, istMonth } from '../lib/time';

export const COMPLETION_KEY = ['completion'] as const;

const INTRO: Record<CompletionResult['viewer'], string> = {
  OWNER: 'Every project and task: how much is done and how long it took.',
  MANAGER:
    'Your departments, the projects you run and your own tasks: how much is done and how long it took.',
  EMPLOYEE: 'Your own tasks: how much is done and how long it took.',
};

/**
 * Phase 14: task and project completion. The owner sees everything, a sub-admin their scope,
 * an employee their own tasks; the server decides which. A month shows the tasks completed in
 * it plus the work still open by its end; "All time" shows everything.
 */
export function CompletionPage() {
  const [params, setParams] = useSearchParams();
  const thisMonth = istMonth(serverNow());
  const filters = readCompletionFilters(params, thisMonth);
  const query = toCompletionQuery(filters);
  const result = useQuery({
    queryKey: [...COMPLETION_KEY, query],
    queryFn: () => fetchCompletion(query),
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
  const set = (patch: Partial<CompletionFilters>) =>
    setParams(writeCompletionFilters({ ...filters, ...patch }, thisMonth), { replace: true });
  const data = result.data;
  const team = data?.viewer === 'OWNER' || data?.viewer === 'MANAGER';
  const options = data?.options;

  return (
    <div className="space-y-4">
      <PageHeader title="Completion" />
      {data && <p className="text-sm text-gray-700">{INTRO[data.viewer]}</p>}

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {filters.month === ALL_TIME ? (
            <span className="min-w-36 font-medium">All time</span>
          ) : (
            <MonthPicker
              month={filters.month}
              maxMonth={thisMonth}
              onChange={(month) => set({ month })}
            />
          )}
          <Button
            variant="secondary"
            onClick={() => set({ month: filters.month === ALL_TIME ? thisMonth : ALL_TIME })}
          >
            {filters.month === ALL_TIME ? 'By month' : 'All time'}
          </Button>
        </div>
        {filters.month !== ALL_TIME && (
          <p className="text-xs text-gray-600">
            Tasks completed in {formatMonth(filters.month)}, plus the tasks still open by its end.
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {team && options && options.departments.length > 0 && (
            <SelectField
              label="Department"
              value={filters.departmentId}
              onChange={(e) => set({ departmentId: e.target.value })}
            >
              <option value="">All departments</option>
              {options.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </SelectField>
          )}
          {team && options && (
            <SelectField
              label="Team member"
              value={filters.employeeId}
              onChange={(e) => set({ employeeId: e.target.value })}
            >
              <option value="">Everyone</option>
              {options.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField
            label="Project"
            value={filters.projectId}
            onChange={(e) => set({ projectId: e.target.value })}
          >
            <option value="">All projects</option>
            {options?.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Status"
            value={filters.status}
            onChange={(e) => set({ status: e.target.value as CompletionStatus | '' })}
          >
            <option value="">Any status</option>
            {COMPLETION_STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {COMPLETION_STATUS[s].label}
              </option>
            ))}
          </SelectField>
        </div>
        {hasNarrowingFilters(filters) && (
          <Button
            variant="ghost"
            onClick={() => set({ departmentId: '', employeeId: '', projectId: '', status: '' })}
          >
            Clear filters
          </Button>
        )}
      </Card>

      {result.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={result.error} />
      {/* Never the previous answer under an error (e.g. after losing sub-admin access). */}
      {data && !result.isError && <CompletionBody data={data} team={team} />}
    </div>
  );
}

function CompletionBody({ data, team }: { data: CompletionResult; team: boolean }) {
  const { summary } = data;
  return (
    <>
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="completion-summary">
        <Stat label="Tasks" value={String(summary.total)} />
        <Stat label="Completed" value={String(summary.counts.COMPLETED)} />
        <Stat label="Done" value={`${summary.percentDone}%`} />
        <Stat
          label="Average time to done"
          value={summary.avgDoneSec === null ? '—' : formatDuration(summary.avgDoneSec)}
        />
      </dl>
      {summary.total > 0 && <p className="text-sm text-gray-700">{countsText(summary.counts)}</p>}

      {summary.total === 0 ? (
        <EmptyState title="No tasks here">
          Try another month, “All time”, or fewer filters.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Projects" className="space-y-2">
            <div>
              <h2 className="font-semibold">Projects (tasks in this view)</h2>
              {data.month && (
                <p className="text-sm text-gray-600">
                  Only this month’s tasks count here. Choose “All time” for whole projects.
                </p>
              )}
            </div>
            {data.projects.length === 0 ? (
              <p className="text-sm text-gray-600">Only direct tasks here.</p>
            ) : (
              <ul className="grid gap-2 md:grid-cols-2">
                {data.projects.map((p) => (
                  <li
                    key={p.id}
                    data-testid="completion-project"
                    className="space-y-1 rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
                  >
                    <p className="font-medium break-words text-gray-900">{p.title}</p>
                    {p.managerName && (
                      <p className="text-xs text-gray-600">Sub-admin: {p.managerName}</p>
                    )}
                    <ProgressBar
                      done={p.counts.COMPLETED}
                      total={p.total}
                      percent={p.percentDone}
                    />
                    <p className="text-xs text-gray-600">{countsText(p.counts)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Completion tasks" className="space-y-2">
            <h2 className="font-semibold">Tasks</h2>
            {data.truncated && (
              <p className="text-sm text-gray-600">
                Showing the newest {data.tasks.length} tasks; the numbers above count them all.
              </p>
            )}
            <ul className="space-y-2 md:hidden">
              {data.tasks.map((t) => (
                <li
                  key={t.id}
                  data-testid="completion-task"
                  className="space-y-1 rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-medium break-words text-gray-900">{t.title}</p>
                    <StatusBadge status={t.status} />
                  </div>
                  <p className="text-sm text-gray-700">
                    {[
                      t.projectTitle ?? 'Direct task',
                      team ? t.assigneeName : null,
                      team ? t.department : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="text-xs text-gray-600">{timesText(t)}</p>
                  <TrackedTime trackedMs={t.trackedMs} />
                </li>
              ))}
            </ul>
            <table className="hidden w-full overflow-hidden rounded-xl border border-gray-200 bg-white text-left text-sm md:table">
              <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
                <tr>
                  <th className="px-3 py-2">Task</th>
                  <th className="px-3 py-2">Project</th>
                  {team && <th className="px-3 py-2">Team member</th>}
                  {team && <th className="px-3 py-2">Department</th>}
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Sent</th>
                  <th className="px-3 py-2">Completed</th>
                  <th className="px-3 py-2">Time to done</th>
                </tr>
              </thead>
              <tbody>
                {data.tasks.map((t) => (
                  <tr key={t.id} data-testid="completion-row" className="border-t border-gray-100">
                    <td className="px-3 py-2 break-words">
                      <span className="font-medium text-gray-900">{t.title}</span>
                      <TrackedTime trackedMs={t.trackedMs} />
                    </td>
                    <td className="px-3 py-2">{t.projectTitle ?? 'Direct task'}</td>
                    {team && <td className="px-3 py-2">{t.assigneeName ?? '—'}</td>}
                    {team && <td className="px-3 py-2">{t.department ?? '—'}</td>}
                    <td className="px-3 py-2">
                      <StatusBadge status={t.status} />
                    </td>
                    <td className="px-3 py-2">
                      {t.assignedAt ? formatDateTime(t.assignedAt) : '—'}
                    </td>
                    <td className="px-3 py-2">
                      {t.completedAt ? formatDateTime(t.completedAt) : '—'}
                    </td>
                    <td className="px-3 py-2">
                      {t.doneSec === null ? '—' : formatDuration(t.doneSec)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </>
  );
}

function StatusBadge({ status }: { status: CompletionStatus }) {
  const { label, tone } = COMPLETION_STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}

/** Phase 15: a freelancer's "Working on" time on the task; nothing when there is none. */
function TrackedTime({ trackedMs }: { trackedMs: number }) {
  if (trackedMs <= 0) return null;
  return (
    <span className="block text-xs text-gray-600">
      Time on this task: {formatHours(trackedMs / 1000)}
    </span>
  );
}

/** The phone card's time line: sent, completed and how long it took. */
export function timesText(
  t: Pick<CompletionTask, 'assignedAt' | 'completedAt' | 'doneSec'>,
): string {
  if (t.completedAt) {
    const took = t.doneSec === null ? '' : ` · took ${formatDuration(t.doneSec)}`;
    return `Completed ${formatDateTime(t.completedAt)}${took}`;
  }
  return t.assignedAt ? `Sent ${formatDateTime(t.assignedAt)}` : 'Not sent yet';
}
