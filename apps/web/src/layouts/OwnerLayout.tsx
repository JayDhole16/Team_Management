import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { PROJECT_REQUESTS_KEY, fetchPendingRequestCount } from '../api/clients';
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
  // Phase 19: client project requests waiting for an answer (the socket refreshes it too).
  const pendingRequests = useQuery({
    queryKey: [...PROJECT_REQUESTS_KEY, 'pending-count'],
    queryFn: fetchPendingRequestCount,
    refetchInterval: 60_000,
  }).data?.count;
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
    { to: '/owner/clients', label: 'Clients', badge: pendingRequests },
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
  // (Phase 19: and Clients) are under More, whose badge counts unread updates and waiting client
  // requests.
  const tabs: NavItem[] = [
    { to: '/owner', label: 'Overview', end: true },
    { to: '/owner/live', label: 'Live' },
    alerts,
    chats,
    { to: '/owner/more', label: 'More', badge: (unread ?? 0) + (pendingRequests ?? 0) },
  ];
  return <AppShell nav={nav} tabs={tabs} headerExtra={<SoundButton compact />} />;
}
