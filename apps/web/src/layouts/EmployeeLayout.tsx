import { useEffect } from 'react';
import { useUser } from '../auth/AuthProvider';
import { SoundButton } from '../components/AlertViews';
import { AttentionBar } from '../components/AttentionBar';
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
  { section: 'My work', to: '/me', icon: 'home', label: 'My Day', end: true },
  { section: 'My work', to: '/me/tasks', icon: 'tasks', label: 'My tasks' },
  { section: 'My work', to: '/me/completion', icon: 'completion', label: 'Completion' },
  { section: 'My work', to: '/me/updates', icon: 'update', label: 'Updates' },
  { section: 'My work', to: '/me/chats', icon: 'chat', label: 'Chats' },
  { section: 'Me', to: '/me/hours', icon: 'clock', label: 'My hours' },
  { section: 'Me', to: '/me/salary', icon: 'salary', label: 'My salary' },
  { section: 'Me', to: '/me/profile', icon: 'user', label: 'Profile' },
];

/** Phase 13/14: a sub-admin's team pages; red badge for open team alerts. */
export function teamNav(openAlerts: number | undefined): NavItem[] {
  return [
    { section: 'My team', to: '/me/team', icon: 'activity', label: 'Team live', end: true },
    {
      section: 'My team',
      to: '/me/team/alerts',
      icon: 'bell',
      label: 'Team alerts',
      badge: openAlerts,
      badgeTone: 'red',
    },
    { section: 'My team', to: '/me/team/hours', icon: 'clock', label: 'Team hours' },
    { section: 'My team', to: '/me/team/projects', icon: 'folder', label: 'Team projects' },
    { section: 'My team', to: '/me/team/tasks', icon: 'tasks', label: 'Team tasks' },
    { section: 'My team', to: '/me/team/field-visits', icon: 'mapPin', label: 'Team field visits' },
  ];
}

export function EmployeeLayout() {
  return (
    <ToastProvider>
      {/* The beep is only for sub-admins (team alerts); other team members never get one. */}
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
  // Green: new messages to read.
  const chats: NavItem = {
    section: 'My work',
    to: '/me/chats',
    icon: 'chat',
    label: 'Chats',
    badge: chatUnread,
    badgeTone: 'green',
  };

  // 2026-12-11: a field worker's own travel (on a phone: the link on My Day).
  const own: NavItem[] = (
    user.workType === 'FIELD'
      ? ownNav.flatMap((item) =>
          item.to === '/me/hours'
            ? [
                item,
                { section: 'Me', to: '/me/travel', icon: 'travel' as const, label: 'My travel' },
              ]
            : [item],
        )
      : ownNav
  ).map((item) => (item.to === '/me/chats' ? chats : item));
  // Phase 18: the phone tabs of an employee who is not a sub-admin: My hours, My salary, Profile
  // and Completion are under More (Chats took a tab).
  const ownTabs: NavItem[] = [
    { to: '/me', icon: 'home', label: 'My Day', end: true },
    { to: '/me/tasks', icon: 'tasks', label: 'My tasks' },
    { to: '/me/updates', icon: 'update', label: 'Updates' },
    chats,
    { to: '/me/more', icon: 'more', label: 'More' },
  ];
  if (!subAdmin) {
    return <AppShell nav={own} tabs={ownTabs} logoutWarning={employeeLogoutWarning} />;
  }
  const nav: NavItem[] = [...own, ...teamNav(open)];
  // Phase 18: Chats took the Updates tab (Updates is under More).
  const tabs: NavItem[] = [
    { to: '/me', icon: 'home', label: 'My Day', end: true },
    { to: '/me/tasks', icon: 'tasks', label: 'My tasks' },
    chats,
    { to: '/me/team', icon: 'activity', label: 'Team', badge: open, badgeTone: 'red' },
    { to: '/me/more', icon: 'more', label: 'More' },
  ];
  return (
    <AppShell
      nav={nav}
      tabs={tabs}
      logoutWarning={employeeLogoutWarning}
      headerExtra={<SoundButton compact />}
      banner={<AttentionBar count={open} to="/me/team/alerts" what="team alert" />}
    />
  );
}
