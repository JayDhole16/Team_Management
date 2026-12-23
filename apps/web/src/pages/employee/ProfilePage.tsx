import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { listJobRoles } from '../../api/jobRoles';
import { useUser } from '../../auth/AuthProvider';
import { Card, Notice, PageHeader } from '../../components/ui';
import { employeeLogoutWarning } from '../../lib/logout-warning';
import { LogoutButton } from '../../layouts/AppShell';
import { DEVICE_MODE_LABEL, roleLabel } from '../../lib/labels';
import { FaceRescanCard } from './FaceRescanCard';

export function ProfilePage() {
  const user = useUser();
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles });
  const rows: [string, string][] = [
    ['Name', user.name],
    ['Email', user.email],
    ['Job role', roleLabel(roles.data, user.jobRoleId)],
    ['Device type', user.deviceMode ? DEVICE_MODE_LABEL[user.deviceMode] : '—'],
    ['Face scan', user.faceEnrolled ? 'Enrolled' : 'Not enrolled yet'],
    ['Idle check', `every ${user.idleIntervalMin} min`],
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Profile" />
      <Card>
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-gray-600">{label}</dt>
              <dd className={`break-words text-gray-900 ${label === 'Email' ? 'normal-case' : ''}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
      <FaceRescanCard />
      <Notice>
        To change your password, ask the owner for a reset code and use &ldquo;Forgot
        password&rdquo; on the login page.
      </Notice>
      {user.workType !== 'FIELD' && (
        <Card>
          <p className="text-sm text-gray-700">
            Need the desktop agent on another computer, or a newer version?
          </p>
          <Link
            className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-blue-800 underline"
            to="/downloads"
          >
            Download the desktop agent
          </Link>
        </Card>
      )}
      <div className="md:hidden">
        <LogoutButton warning={employeeLogoutWarning} />
      </div>
    </div>
  );
}
