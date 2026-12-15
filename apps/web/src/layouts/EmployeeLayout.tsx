import { useEffect } from 'react';
import { useUser } from '../auth/AuthProvider';
import { SoundButton } from '../components/AlertViews';
import { useTeamAccess, useTeamOpenAlertCount } from '../components/TeamViews';
import { useChatUnread } from '../pages/ChatsPage';
import { ToastProvider } from '../components/Toasts';
import { employeeLogoutWarning } from '../lib/logout-warning';
import { registerServiceWorker } from '../lib/push';
import { AlertSoundProvider } from '../realtime/AlertSoundProvider';
import { RealtimeProvider } from '../realtime/RealtimeProvider';
import { AppShell, type NavItem } from './AppShell';

/**
 * The left menu adds Completion (Phase 14) and My salary (Phase 17); on a phone they are links on
 * My tasks and My hours.
 */
const ownNav: NavItem[] = [
  { to: '/me', label: 'My Day', end: true },
  { to: '/me/tasks', label: 'My tasks' },
  { to: '/me/completion', label: 'Completion' },
  { to: '/me/updates', label: 'Updates' },
  { to: '/me/chats', label: 'Chats' },
  { to: '/me/hours', label: 'My hours' },
  { to: '/me/salary', label: 'My salary' },
  { to: '/me/profile', label: 'Profile' },
];

export function EmployeeLayout() {
  return (
    <ToastProvider>
      {/* The beep is only for sub-admins (team alerts); other employees never get one. */}
      <AlertSoundProvider>
        <RealtimeProvider role="EMPLOYEE">
          <EmployeeShell />
        </RealtimeProvider>
      </AlertSoundProvider>
    </ToastProvider>
  );
}

/**
 * Phase 13: a sub-admin also gets Team live, Team alerts and Team hours, and (Phase 14) Team
 * projects and Team tasks. On a phone the five tabs become My Day, My tasks, Updates, Team and
 * More (My hours, Profile and Completion move to More).
 */
function EmployeeShell() {
  const user = useUser();
  const team = useTeamAccess();
  const subAdmin = (team.data?.departments.length ?? 0) > 0;
  const open = useTeamOpenAlertCount(subAdmin).data?.count;
  const chatUnread = useChatUnread().data?.count;
  // Phone notifications (team alerts, Phase 18: chat messages) need the service worker.
  useEffect(() => registerServiceWorker(), []);
  const chats: NavItem = { to: '/me/chats', label: 'Chats', badge: chatUnread };

  // 2026-12-11: a field worker's own travel (on a phone: the link on My Day).
  const own: NavItem[] = (
    user.workType === 'FIELD'
      ? ownNav.flatMap((item) =>
          item.to === '/me/hours' ? [item, { to: '/me/travel', label: 'My travel' }] : [item],
        )
      : ownNav
  ).map((item) => (item.to === '/me/chats' ? chats : item));
  // Phase 18: the phone tabs of an employee who is not a sub-admin: My hours, My salary, Profile
  // and Completion are under More (Chats took a tab).
  const ownTabs: NavItem[] = [
    { to: '/me', label: 'My Day', end: true },
    { to: '/me/tasks', label: 'My tasks' },
    { to: '/me/updates', label: 'Updates' },
    chats,
    { to: '/me/more', label: 'More' },
  ];
  if (!subAdmin) {
    return <AppShell nav={own} tabs={ownTabs} logoutWarning={employeeLogoutWarning} />;
  }
  const nav: NavItem[] = [
    ...own,
    { to: '/me/team', label: 'Team live', end: true },
    { to: '/me/team/alerts', label: 'Team alerts', badge: open },
    { to: '/me/team/hours', label: 'Team hours' },
    { to: '/me/team/projects', label: 'Team projects' },
    { to: '/me/team/tasks', label: 'Team tasks' },
    { to: '/me/team/field-visits', label: 'Team field visits' },
  ];
  // Phase 18: Chats took the Updates tab (Updates is under More).
  const tabs: NavItem[] = [
    { to: '/me', label: 'My Day', end: true },
    { to: '/me/tasks', label: 'My tasks' },
    chats,
    { to: '/me/team', label: 'Team', badge: open },
    { to: '/me/more', label: 'More' },
  ];
  return (
    <AppShell
      nav={nav}
      tabs={tabs}
      logoutWarning={employeeLogoutWarning}
      headerExtra={<SoundButton compact />}
    />
  );
}
