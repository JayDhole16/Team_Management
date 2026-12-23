import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { listTeamMembers } from '../../../api/team';
import {
  TeamSubNav,
  useTeamDepartments,
  useTeamLive,
  useTeamOpenAlertCount,
} from '../../../components/TeamViews';
import { EmptyState, ErrorBox, PageHeader, SelectField, Spinner } from '../../../components/ui';
import { formatHours } from '../../../lib/time';
import { TEAM_MEMBERS_KEY } from '../../../realtime/effects';

/** Phase 13: hours of everyone in a sub-admin's departments; a name opens the month view. */
export function TeamHoursPage() {
  const departments = useTeamDepartments();
  const [departmentId, setDepartmentId] = useState('');
  const query = { departmentId: departmentId || undefined };
  const members = useQuery({
    queryKey: [TEAM_MEMBERS_KEY[0], 'list', query],
    queryFn: () => listTeamMembers(query),
  });
  const live = useTeamLive();
  const hours = new Map(live.data?.employees.map((e) => [e.userId, e]));
  const open = useTeamOpenAlertCount(true).data?.count;

  return (
    <div className="space-y-4">
      <PageHeader title="Team hours" />
      <TeamSubNav openAlerts={open} />
      {departments.length > 1 && (
        <div className="md:max-w-xs">
          <SelectField
            label="Department"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
          >
            <option value="">All your departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      {members.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={members.error ?? live.error} />
      {members.data?.length === 0 && (
        <EmptyState title="Nobody here yet">
          Team members appear here when their job role is in one of your departments.
        </EmptyState>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {members.data?.map((m) => {
          const h = hours.get(m.id);
          return (
            <li key={m.id}>
              <Link
                to={`/me/team/members/${m.id}`}
                className="block rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
                data-testid="team-member"
              >
                <p className="font-medium break-words text-gray-900">{m.name}</p>
                <p className="text-sm text-gray-600">
                  {m.jobRole ?? 'No role'} · {m.department ?? '—'}
                </p>
                <p className="mt-1 text-sm text-gray-800">
                  Today {h ? formatHours(h.todaySec) : '…'} · Month{' '}
                  {h ? formatHours(h.monthSec) : '…'}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
