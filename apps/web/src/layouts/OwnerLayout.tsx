import { useEffect } from 'react';
import { AttentionBar } from '../components/AttentionBar';
import { SoundButton } from '../components/AlertViews';
import { ToastProvider } from '../components/Toasts';
import { registerServiceWorker } from '../lib/push';
import { AlertSoundProvider } from '../realtime/AlertSoundProvider';
import { RealtimeProvider } from '../realtime/RealtimeProvider';
import { AppShell, type NavItem } from './AppShell';
import { OWNER_TAB_PATHS, ownerMenu, useOwnerCounts } from './ownerMenu';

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
  const counts = useOwnerCounts();
  const nav = ownerMenu(counts);
  const tab = (to: string, label: string): NavItem => {
    const item = nav.find((i) => i.to === to);
    return { ...(item ?? { to }), label };
  };
  // Phone tab bar (docs/SCREENS.md): Overview, Live, Alerts, Chats and More. More's badge counts
  // what is under it that waits for the owner (unread updates and client requests), in green
  // when it is only new reading, amber when a request waits.
  const moreCount = nav
    .filter((i) => !OWNER_TAB_PATHS.includes(i.to))
    .reduce((sum, i) => sum + (i.badge ?? 0), 0);
  const tabs: NavItem[] = [
    tab('/owner', 'Overview'),
    tab('/owner/live', 'Live'),
    tab('/owner/alerts', 'Alerts'),
    tab('/owner/chats', 'Chats'),
    {
      to: '/owner/more',
      label: 'More',
      badge: moreCount,
      badgeTone: counts.pendingRequests ? 'amber' : 'green',
    },
  ];
  return (
    <AppShell
      nav={nav}
      tabs={tabs}
      headerExtra={<SoundButton compact />}
      banner={<AttentionBar count={counts.openAlerts} to="/owner/alerts" />}
    />
  );
}
