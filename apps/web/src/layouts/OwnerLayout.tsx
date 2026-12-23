import { useEffect } from 'react';
import { Link } from 'react-router';
import { AttentionBar } from '../components/AttentionBar';
import { SoundButton } from '../components/AlertViews';
import { GlobalSearch } from '../components/GlobalSearch';
import { Icon } from '../components/icons';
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
      icon: 'more',
      badge: moreCount,
      badgeTone: counts.pendingRequests ? 'amber' : 'green',
    },
  ];
  return (
    <AppShell
      nav={nav}
      tabs={tabs}
      search={<GlobalSearch />}
      headerExtra={
        <>
          <SoundButton compact />
          <AlertsBell count={counts.openAlerts} />
        </>
      }
      banner={<AttentionBar count={counts.openAlerts} to="/owner/alerts" />}
    />
  );
}

/** The bell in the top bar: opens Alerts; a red dot while any alert is open. */
function AlertsBell({ count }: { count: number | undefined }) {
  const open = (count ?? 0) > 0;
  return (
    <Link
      to="/owner/alerts"
      className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/10"
      aria-label={open ? `Alerts: ${count} open` : 'Alerts: none open'}
    >
      <Icon name="bell" className="h-6 w-6" />
      {open && (
        <span
          aria-hidden
          className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-[#0b2556]"
        />
      )}
    </Link>
  );
}
