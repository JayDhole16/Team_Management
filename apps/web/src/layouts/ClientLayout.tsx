import { useEffect } from 'react';
import { ToastProvider } from '../components/Toasts';
import { registerServiceWorker } from '../lib/push';
import { useChatUnread } from '../pages/ChatsPage';
import { RealtimeProvider } from '../realtime/RealtimeProvider';
import { AppShell, type NavItem } from './AppShell';

/**
 * Phase 19: a client's pages. My projects (their requests, status and % done), New request and
 * Chat with the owner. The same three on a phone's tab bar.
 */
export function ClientLayout() {
  return (
    <ToastProvider>
      <RealtimeProvider role="CLIENT">
        <ClientShell />
      </RealtimeProvider>
    </ToastProvider>
  );
}

function ClientShell() {
  const chatUnread = useChatUnread().data?.count;
  // Phone notifications for chat messages and answered requests need the service worker.
  useEffect(() => registerServiceWorker(), []);
  const nav: NavItem[] = [
    { to: '/client', icon: 'folder', label: 'My projects', end: true },
    { to: '/client/new', icon: 'plusCircle', label: 'New request' },
    { to: '/client/chats', icon: 'chat', label: 'Chat', badge: chatUnread, badgeTone: 'green' },
  ];
  return <AppShell nav={nav} tabs={nav} />;
}
