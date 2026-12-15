import { Link } from 'react-router';
import { useUser } from '../../auth/AuthProvider';
import { useTeamAccess } from '../../components/TeamViews';
import { Card, PageHeader } from '../../components/ui';
import { employeeLogoutWarning } from '../../lib/logout-warning';
import { LogoutButton } from '../../layouts/AppShell';

/**
 * The phone tab "More": the pages pushed out of the bar by Team (sub-admins, Phase 13) and Chats
 * (everyone, Phase 18).
 */
export function EmployeeMorePage() {
  const user = useUser();
  const subAdmin = (useTeamAccess().data?.departments.length ?? 0) > 0;
  return (
    <div className="space-y-4">
      <PageHeader title="More" />
      <Card>
        <p className="font-medium">{user.name}</p>
        <p className="text-sm text-gray-600">{user.email}</p>
      </Card>
      {[
        ...(subAdmin ? [{ to: '/me/updates', label: 'Updates' }] : []),
        { to: '/me/hours', label: 'My hours' },
        { to: '/me/salary', label: 'My salary' },
        ...(user.workType === 'FIELD' ? [{ to: '/me/travel', label: 'My travel' }] : []),
        { to: '/me/profile', label: 'Profile' },
        { to: '/me/completion', label: 'Completion' },
        ...(subAdmin
          ? [
              { to: '/me/team/alerts', label: 'Team alerts' },
              { to: '/me/team/hours', label: 'Team hours' },
              { to: '/me/team/projects', label: 'Team projects' },
              { to: '/me/team/tasks', label: 'Team tasks' },
              { to: '/me/team/field-visits', label: 'Team field visits' },
            ]
          : []),
      ].map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm"
        >
          {item.label}
        </Link>
      ))}
      <div className="md:hidden">
        <LogoutButton warning={employeeLogoutWarning} />
      </div>
    </div>
  );
}
