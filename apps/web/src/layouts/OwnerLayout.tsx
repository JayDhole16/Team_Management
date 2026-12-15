import { useEffect } from 'react';
import { SoundButton, useOpenAlertCount } from '../components/AlertViews';
import { ToastProvider } from '../components/Toasts';
import { useUnreadUpdates } from '../components/UpdateViews';
import { useChatUnread } from '../pages/ChatsPage';
import { registerServiceWorker } from '../lib/push';
import { AlertSoundProvider } from '../realtime/AlertSoundProvider';
import { RealtimeProvider } from '../realtime/RealtimeProvider';
import { AppShell, type NavItem } from './AppShell';

export function OwnerLayout() {
  useEffect(() => registerServiceWorker(), []);
  return (
    <ToastProvider>
      <AlertSoundProvider>
        <RealtimeProvider role="OWNER">
          <OwnerShell />
        </RealtimeProvider>
      </AlertSoundProvider>
    </ToastProvider>
  );
}

function OwnerShell() {
  const unread = useUnreadUpdates().data?.count;
  const open = useOpenAlertCount().data?.count;
  const chatUnread = useChatUnread().data?.count;
  const alerts: NavItem = { to: '/owner/alerts', label: 'Alerts', badge: open };
  const chats: NavItem = { to: '/owner/chats', label: 'Chats', badge: chatUnread };
  const nav: NavItem[] = [
    { to: '/owner', label: 'Overview', end: true },
    { to: '/owner/live', label: 'Live status' },
    alerts,
    chats,
    { to: '/owner/projects', label: 'Projects' },
    { to: '/owner/tasks', label: 'Tasks' },
    { to: '/owner/completion', label: 'Completion' },
    { to: '/owner/updates', label: 'Updates', badge: unread },
    { to: '/owner/employees', label: 'Employees' },
    { to: '/owner/field-visits', label: 'Field visits' },
    { to: '/owner/departments', label: 'Departments' },
    { to: '/owner/holidays', label: 'Holidays' },
    { to: '/owner/salary', label: 'Salary' },
    { to: '/owner/invites', label: 'Invites' },
    { to: '/owner/access-rules', label: 'Access rules' },
    { to: '/downloads', label: 'Agent downloads' },
  ];
  // Phone tab bar (docs/SCREENS.md): Tasks (Phase 18: Chats took its tab), Updates, Employees,
  // Field visits, Departments, Holidays, Salary, Projects, Completion, Invites and Access rules
  // are under More, whose badge counts unread updates.
  const tabs: NavItem[] = [
    { to: '/owner', label: 'Overview', end: true },
    { to: '/owner/live', label: 'Live' },
    alerts,
    chats,
    { to: '/owner/more', label: 'More', badge: unread },
  ];
  return <AppShell nav={nav} tabs={tabs} headerExtra={<SoundButton compact />} />;
}
