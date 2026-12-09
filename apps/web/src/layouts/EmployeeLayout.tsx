import { useEffect } from 'react';
import { SoundButton } from '../components/AlertViews';
import { useTeamAccess, useTeamOpenAlertCount } from '../components/TeamViews';
import { ToastProvider } from '../components/Toasts';
import { registerServiceWorker } from '../lib/push';
import { AlertSoundProvider } from '../realtime/AlertSoundProvider';
import { RealtimeProvider } from '../realtime/RealtimeProvider';
import { AppShell, type NavItem } from './AppShell';

const ownNav: NavItem[] = [
  { to: '/me', label: 'My Day', end: true },
  { to: '/me/tasks', label: 'My tasks' },
  { to: '/me/updates', label: 'Updates' },
  { to: '/me/hours', label: 'My hours' },
  { to: '/me/profile', label: 'Profile' },
];

export const EMPLOYEE_LOGOUT_WARNING = 'Logging out ends your work session. Log out now?';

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
 * Phase 13: a sub-admin also gets Team live, Team alerts and Team hours. On a phone the five
 * tabs become My Day, My tasks, Updates, Team and More (My hours and Profile move to More).
 */
function EmployeeShell() {
  const team = useTeamAccess();
  const subAdmin = (team.data?.departments.length ?? 0) > 0;
  const open = useTeamOpenAlertCount(subAdmin).data?.count;
  // Phone notifications of team alerts need the service worker (owner pages register it too).
  useEffect(() => {
    if (subAdmin) registerServiceWorker();
  }, [subAdmin]);

  if (!subAdmin) {
    return <AppShell nav={ownNav} tabs={ownNav} logoutWarning={EMPLOYEE_LOGOUT_WARNING} />;
  }
  const nav: NavItem[] = [
    ...ownNav,
    { to: '/me/team', label: 'Team live', end: true },
    { to: '/me/team/alerts', label: 'Team alerts', badge: open },
    { to: '/me/team/hours', label: 'Team hours' },
  ];
  const tabs: NavItem[] = [
    { to: '/me', label: 'My Day', end: true },
    { to: '/me/tasks', label: 'My tasks' },
    { to: '/me/updates', label: 'Updates' },
    { to: '/me/team', label: 'Team', badge: open },
    { to: '/me/more', label: 'More' },
  ];
  return (
    <AppShell
      nav={nav}
      tabs={tabs}
      logoutWarning={EMPLOYEE_LOGOUT_WARNING}
      headerExtra={<SoundButton compact />}
    />
  );
}
