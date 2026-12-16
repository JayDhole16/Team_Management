import { useQuery } from '@tanstack/react-query';
import { PROJECT_REQUESTS_KEY, fetchPendingRequestCount } from '../api/clients';
import { useOpenAlertCount } from '../components/AlertViews';
import { useUnreadUpdates } from '../components/UpdateViews';
import { useChatUnread } from '../pages/ChatsPage';
import type { NavItem } from './AppShell';

export interface OwnerCounts {
  /** Open (unacknowledged) alerts. */
  openAlerts: number | undefined;
  unreadUpdates: number | undefined;
  unreadChats: number | undefined;
  /** Phase 19: client project requests waiting for an answer. */
  pendingRequests: number | undefined;
}

/** The counts behind the owner's badges. Live events refresh them; polling is a fallback. */
export function useOwnerCounts(): OwnerCounts {
  const openAlerts = useOpenAlertCount().data?.count;
  const unreadUpdates = useUnreadUpdates().data?.count;
  const unreadChats = useChatUnread().data?.count;
  const pendingRequests = useQuery({
    queryKey: [...PROJECT_REQUESTS_KEY, 'pending-count'],
    queryFn: fetchPendingRequestCount,
    refetchInterval: 60_000,
  }).data?.count;
  return { openAlerts, unreadUpdates, unreadChats, pendingRequests };
}

/**
 * The owner's whole menu in groups (docs/SCREENS.md). The side menu shows all of it; on a phone
 * the tab bar holds Overview, Live, Alerts and Chats and the More page lists the rest, in the
 * same groups. Badge colours: red alerts, green new updates and messages, amber requests waiting.
 */
export function ownerMenu(c: OwnerCounts): NavItem[] {
  return [
    { section: 'Today', to: '/owner', label: 'Overview', end: true },
    { section: 'Today', to: '/owner/live', label: 'Live status' },
    {
      section: 'Today',
      to: '/owner/alerts',
      label: 'Alerts',
      badge: c.openAlerts,
      badgeTone: 'red',
    },
    {
      section: 'Today',
      to: '/owner/chats',
      label: 'Chats',
      badge: c.unreadChats,
      badgeTone: 'green',
    },
    {
      section: 'Today',
      to: '/owner/updates',
      label: 'Updates',
      badge: c.unreadUpdates,
      badgeTone: 'green',
    },
    { section: 'Work', to: '/owner/projects', label: 'Projects' },
    { section: 'Work', to: '/owner/tasks', label: 'Tasks' },
    { section: 'Work', to: '/owner/completion', label: 'Completion' },
    {
      section: 'Work',
      to: '/owner/clients',
      label: 'Clients',
      badge: c.pendingRequests,
      badgeTone: 'amber',
    },
    { section: 'People', to: '/owner/employees', label: 'Employees' },
    { section: 'People', to: '/owner/departments', label: 'Departments' },
    { section: 'People', to: '/owner/field-visits', label: 'Field visits' },
    { section: 'People', to: '/owner/invites', label: 'Invites and codes' },
    { section: 'Pay and time off', to: '/owner/salary', label: 'Salary' },
    { section: 'Pay and time off', to: '/owner/holidays', label: 'Holidays' },
    { section: 'Setup', to: '/owner/access-rules', label: 'Access rules' },
    { section: 'Setup', to: '/downloads', label: 'Agent downloads' },
  ];
}

/** The phone tabs; everything else is on More. */
export const OWNER_TAB_PATHS = ['/owner', '/owner/live', '/owner/alerts', '/owner/chats'];
