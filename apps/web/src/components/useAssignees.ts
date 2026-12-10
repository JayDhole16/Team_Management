import { useQuery } from '@tanstack/react-query';
import { listEmployees } from '../api/employees';
import { listTeamMembers } from '../api/team';
import { useUser } from '../auth/AuthProvider';
import { TEAM_MEMBERS_KEY } from '../realtime/effects';
import { withSelf, type Assignee, type WorkScope } from '../lib/workScope';

/**
 * Who can be sent a task (Phase 14): the owner picks among every active employee; a sub-admin
 * among the active employees of their departments and themselves. The server checks it again.
 */
export function useAssignees(scope: WorkScope) {
  const me = useUser();
  const owner = useQuery({
    queryKey: ['employees', { status: 'ACTIVE' }],
    queryFn: () => listEmployees({ status: 'ACTIVE' }),
    enabled: scope === 'owner',
  });
  const team = useQuery({
    queryKey: [...TEAM_MEMBERS_KEY, 'assignees'],
    queryFn: () => listTeamMembers(),
    enabled: scope === 'team',
  });
  const query = scope === 'owner' ? owner : team;
  const data: Assignee[] | undefined =
    scope === 'owner'
      ? owner.data
      : team.data &&
        withSelf(team.data, {
          id: me.id,
          name: `${me.name} (me)`,
          email: me.email,
          jobRoleId: me.jobRoleId,
        });
  return { data, isPending: query.isPending, error: query.error };
}
