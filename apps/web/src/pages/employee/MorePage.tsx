import { Link } from 'react-router';
import { useUser } from '../../auth/AuthProvider';
import { Card, PageHeader } from '../../components/ui';
import { employeeLogoutWarning } from '../../lib/logout-warning';
import { LogoutButton } from '../../layouts/AppShell';

/** A sub-admin's phone tab "More" (Phase 13): the pages the Team tab pushed out of the bar. */
export function EmployeeMorePage() {
  const user = useUser();
  return (
    <div className="space-y-4">
      <PageHeader title="More" />
      <Card>
        <p className="font-medium">{user.name}</p>
        <p className="text-sm text-gray-600">{user.email}</p>
      </Card>
      {[
        { to: '/me/hours', label: 'My hours' },
        { to: '/me/salary', label: 'My salary' },
        ...(user.workType === 'FIELD' ? [{ to: '/me/travel', label: 'My travel' }] : []),
        { to: '/me/profile', label: 'Profile' },
        { to: '/me/completion', label: 'Completion' },
        { to: '/me/team/alerts', label: 'Team alerts' },
        { to: '/me/team/hours', label: 'Team hours' },
        { to: '/me/team/projects', label: 'Team projects' },
        { to: '/me/team/tasks', label: 'Team tasks' },
        { to: '/me/team/field-visits', label: 'Team field visits' },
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
