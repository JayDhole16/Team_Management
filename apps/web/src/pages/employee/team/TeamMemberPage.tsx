import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { getTeamMember } from '../../../api/team';
import { UserHoursCard } from '../../../components/HoursViews';
import { Card, ErrorBox, PageHeader, Spinner } from '../../../components/ui';
import { TEAM_MEMBERS_KEY } from '../../../realtime/effects';

/**
 * Phase 13: one employee of a sub-admin's departments: who they are and their hours. No
 * photo, phone numbers or settings (those stay with the owner). Another department: "not
 * found", the same as an id that does not exist.
 */
export function TeamMemberPage() {
  const { id = '' } = useParams();
  const member = useQuery({
    queryKey: [TEAM_MEMBERS_KEY[0], 'one', id],
    queryFn: () => getTeamMember(id),
    retry: false,
  });

  return (
    <div className="space-y-4">
      <Link to="/me/team/hours" className="inline-flex min-h-11 items-center text-sm text-blue-800">
        ‹ Team hours
      </Link>
      {member.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={member.error} />
      {member.data && (
        <>
          <PageHeader title={member.data.name} />
          <Card>
            <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
              {(
                [
                  ['Email', member.data.email],
                  ['Job role', member.data.jobRole ?? '—'],
                  ['Department', member.data.department ?? '—'],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-gray-600">{label}</dt>
                  <dd
                    className={`break-words text-gray-900 ${label === 'Email' ? 'normal-case' : ''}`}
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
          <UserHoursCard userId={member.data.id} />
        </>
      )}
    </div>
  );
}
