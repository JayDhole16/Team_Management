import { useUser } from '../../auth/AuthProvider';
import { MenuList } from '../../components/MenuList';
import { useTeamAccess, useTeamOpenAlertCount } from '../../components/TeamViews';
import { Card, PageHeader } from '../../components/ui';
import { employeeLogoutWarning } from '../../lib/logout-warning';
import { LogoutButton, type NavItem } from '../../layouts/AppShell';
import { teamNav } from '../../layouts/EmployeeLayout';

/**
 * The phone tab "More": the pages pushed out of the bar by Team (sub-admins, Phase 13) and Chats
 * (everyone, Phase 18), in the same groups as the side menu.
 */
export function EmployeeMorePage() {
  const user = useUser();
  const subAdmin = (useTeamAccess().data?.departments.length ?? 0) > 0;
  const open = useTeamOpenAlertCount(subAdmin).data?.count;
  const items: NavItem[] = [
    ...(subAdmin ? [{ section: 'My work', to: '/me/updates', label: 'Updates' }] : []),
    { section: 'My work', to: '/me/completion', label: 'Completion' },
    { section: 'Me', to: '/me/hours', label: 'My hours' },
    { section: 'Me', to: '/me/salary', label: 'My salary' },
    ...(user.workType === 'FIELD' ? [{ section: 'Me', to: '/me/travel', label: 'My travel' }] : []),
    { section: 'Me', to: '/me/profile', label: 'Profile' },
    // Team live is the Team tab itself.
    ...(subAdmin ? teamNav(open).filter((i) => i.to !== '/me/team') : []),
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="More" />
      <Card>
        <p className="font-medium">{user.name}</p>
        <p className="text-sm text-gray-600 normal-case">{user.email}</p>
      </Card>
      <MenuList items={items} />
      <div className="md:hidden">
        <LogoutButton warning={employeeLogoutWarning} />
      </div>
    </div>
  );
}
