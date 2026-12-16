import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { listProjects } from '../../../api/projects';
import { ProgressBar, ScopeNav } from '../../../components/WorkViews';
import { EmptyState, ErrorBox, PageHeader, Spinner } from '../../../components/ui';
import { countsText, percentOf } from '../../../lib/completion';
import { formatDateTime } from '../../../lib/time';
import { workBase, type WorkScope } from '../../../lib/workScope';

export const NEW_PROJECT_LINK_CLASS =
  'inline-flex min-h-11 items-center rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 shadow-sm px-4 text-sm font-medium text-white hover:from-blue-700 hover:to-violet-700';

/** The owner's projects, or (Phase 14) the projects a sub-admin runs. */
export function ProjectsPage({ scope = 'owner' }: { scope?: WorkScope }) {
  const base = workBase(scope);
  const projects = useQuery({ queryKey: ['projects'], queryFn: listProjects });

  return (
    <div>
      <PageHeader
        title={scope === 'team' ? 'Team projects' : 'Projects'}
        actions={
          <Link to={`${base}/projects/new`} className={NEW_PROJECT_LINK_CLASS}>
            New project
          </Link>
        }
      />
      <ScopeNav scope={scope} />
      {projects.isPending && <Spinner label="Loading projects…" />}
      <ErrorBox error={projects.error} />
      {projects.data?.length === 0 && (
        <EmptyState title="No projects yet">
          {scope === 'team'
            ? 'Press “New project” to describe one and let the AI suggest the tasks, or wait for the owner to give you a project.'
            : 'Press “New project”, describe what you want in your own words, and the AI suggests the tasks.'}
        </EmptyState>
      )}
      {projects.data && projects.data.length > 0 && (
        <ul className="space-y-2">
          {projects.data.map((p) => (
            <li key={p.id}>
              <Link
                to={`${base}/projects/${p.id}`}
                className="block space-y-1 rounded-xl border border-gray-200 bg-white p-3 shadow-sm hover:bg-gray-50"
              >
                <span className="block font-medium text-gray-900">{p.title}</span>
                <span className="block text-sm text-gray-600">{countsText(p.counts)}</span>
                <ProgressBar {...percentOf(p.counts)} />
                <span className="block text-xs text-gray-500">
                  Created {formatDateTime(p.createdAt)}
                  {scope === 'owner' && p.managerName && ` · Sub-admin: ${p.managerName}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
