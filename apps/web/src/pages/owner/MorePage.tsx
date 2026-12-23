import { useUser } from '../../auth/AuthProvider';
import { MenuList } from '../../components/MenuList';
import { Card, PageHeader } from '../../components/ui';
import { LogoutButton } from '../../layouts/AppShell';
import { OWNER_TAB_PATHS, ownerMenu, useOwnerCounts } from '../../layouts/ownerMenu';

/** The phone tab bar's "More": the rest of the owner's menu, in the same groups as the side menu. */
export function MorePage() {
  const user = useUser();
  const items = ownerMenu(useOwnerCounts()).filter((i) => !OWNER_TAB_PATHS.includes(i.to));
  return (
    <div className="space-y-4">
      <PageHeader title="More" />
      <Card>
        <p className="font-medium">{user.name}</p>
        <p className="text-sm text-gray-600 normal-case">{user.email}</p>
      </Card>
      <MenuList items={[...items, { section: 'Setup', to: '/status', label: 'System status' }]} />
      <div className="md:hidden">
        <LogoutButton />
      </div>
    </div>
  );
}
