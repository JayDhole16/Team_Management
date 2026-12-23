import type { DepartmentRef } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet, useOutletContext } from 'react-router';
import { fetchTeamAccess, fetchTeamLive, fetchTeamOpenAlertCount } from '../api/team';
import { listNames } from '../lib/departments';
import { TEAM_ACCESS_KEY, TEAM_LIVE_KEY, TEAM_OPEN_ALERTS_KEY } from '../realtime/effects';
import { EmptyState, ErrorBox, Spinner } from './ui';

/**
 * Phase 13: the departments the signed-in employee is a sub-admin of. Most employees have
 * none; the owner's grant or revoke refreshes it at once ('team:access-changed').
 */
export function useTeamAccess() {
  return useQuery({ queryKey: TEAM_ACCESS_KEY, queryFn: fetchTeamAccess, staleTime: 60_000 });
}

/** Open alerts of the sub-admin's departments (only asked for when they are one). */
export function useTeamOpenAlertCount(enabled: boolean) {
  return useQuery({
    queryKey: TEAM_OPEN_ALERTS_KEY,
    queryFn: fetchTeamOpenAlertCount,
    refetchInterval: 60_000,
    enabled,
  });
}

/** The live board of the sub-admin's departments; events refresh it, polling catches the rest. */
export function useTeamLive() {
  return useQuery({ queryKey: TEAM_LIVE_KEY, queryFn: fetchTeamLive, refetchInterval: 30_000 });
}

/** What team pages get from the guard. */
export interface TeamOutletContext {
  departments: DepartmentRef[];
}

export function useTeamDepartments(): DepartmentRef[] {
  return useOutletContext<TeamOutletContext>().departments;
}

/**
 * Team pages are only for sub-admins. The server refuses everyone else anyway (403); this
 * shows a plain message instead of an error, and the moment access is removed the pages go.
 */
export function TeamGuard() {
  const access = useTeamAccess();
  if (access.isPending) return <Spinner label="Loading…" />;
  if (!access.data) return <ErrorBox error={access.error} />;
  if (access.data.departments.length === 0) {
    return (
      <EmptyState title="No team access">
        Team pages are for sub-admins. The owner gives this access on your team member page.
      </EmptyState>
    );
  }
  return <Outlet context={{ departments: access.data.departments } satisfies TeamOutletContext} />;
}

/**
 * Live · Alerts · Hours · Projects · Tasks, on every team page (the phone tab bar has a single
 * Team tab). Projects and Tasks arrived in Phase 14.
 */
export function TeamSubNav({ openAlerts }: { openAlerts?: number | undefined }) {
  const departments = useTeamDepartments();
  const links = [
    { to: '/me/team', label: 'Live', end: true },
    { to: '/me/team/alerts', label: openAlerts ? `Alerts (${openAlerts})` : 'Alerts', end: false },
    { to: '/me/team/hours', label: 'Hours', end: false },
    { to: '/me/team/projects', label: 'Projects', end: false },
    { to: '/me/team/tasks', label: 'Tasks', end: false },
  ];
  return (
    <div className="space-y-2">
      <p className="text-sm text-gray-700" data-testid="team-departments">
        Your departments: {listNames(departments.map((d) => d.name))}
      </p>
      <nav aria-label="Team" className="flex gap-2 overflow-x-auto">
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) =>
              `inline-flex min-h-11 shrink-0 items-center rounded-lg border px-4 text-sm font-medium ${isActive ? 'border-blue-700 bg-blue-700 text-white' : 'border-gray-300 bg-white text-gray-900'}`
            }
          >
            {link.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
