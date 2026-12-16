import { Link } from 'react-router';
import { useUser } from '../../auth/AuthProvider';
import { useUnreadUpdates } from '../../components/UpdateViews';
import { Card, PageHeader } from '../../components/ui';
import { LogoutButton } from '../../layouts/AppShell';

/** The phone tab bar's "More": account and links that do not fit in the tab bar. */
export function MorePage() {
  const user = useUser();
  const unread = useUnreadUpdates().data?.count ?? 0;
  return (
    <div className="space-y-4">
      <PageHeader title="More" />
      <Card>
        <p className="font-medium">{user.name}</p>
        <p className="text-sm text-gray-600">{user.email}</p>
      </Card>
      {[
        { to: '/owner/tasks', label: 'Tasks' },
        { to: '/owner/updates', label: unread > 0 ? `Updates (${unread} unread)` : 'Updates' },
        { to: '/owner/employees', label: 'Employees' },
        { to: '/owner/clients', label: 'Clients and project requests' },
        { to: '/owner/field-visits', label: 'Field visits' },
        { to: '/owner/departments', label: 'Departments' },
        { to: '/owner/holidays', label: 'Holidays' },
        { to: '/owner/salary', label: 'Salary' },
        { to: '/owner/projects', label: 'Projects' },
        { to: '/owner/completion', label: 'Completion' },
        { to: '/owner/invites', label: 'Invites and codes' },
        { to: '/owner/access-rules', label: 'Access rules (restricted mode)' },
      ].map((item) => (
        <Link
          key={item.to}
          to={item.to}
          className="flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm"
        >
          {item.label}
        </Link>
      ))}
      <Link
        to="/downloads"
        className="flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm"
      >
        Desktop agent downloads
      </Link>
      <Link
        to="/status"
        className="flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm"
      >
        System status
      </Link>
      <div className="md:hidden">
        <LogoutButton />
      </div>
    </div>
  );
}
