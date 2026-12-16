import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth, useUser } from '../auth/AuthProvider';
import { Button, CountBadge, ErrorBox, type Tone } from '../components/ui';

export interface NavItem {
  to: string;
  label: string;
  /** Match only this exact path (for the section home). */
  end?: boolean;
  /** A count shown next to the label (e.g. unread updates); hidden when 0 or missing. */
  badge?: number | undefined;
  /** The badge's colour by what it counts: red alerts, green new messages (see ui.tsx Tone). */
  badgeTone?: Tone;
  /** The menu group heading this item sits under (side menu and More page). */
  section?: string;
}

function NavBadge({ item }: { item: NavItem }) {
  return (
    <span className="ml-auto pl-2">
      <CountBadge count={item.badge} tone={item.badgeTone ?? 'blue'} testId="nav-badge" />
    </span>
  );
}

/** Consecutive items with the same `section` form one group (the heading shows once). */
export function groupBySection(
  items: NavItem[],
): { section: string | undefined; items: NavItem[] }[] {
  const groups: { section: string | undefined; items: NavItem[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.section === item.section) last.items.push(item);
    else groups.push({ section: item.section, items: [item] });
  }
  return groups;
}

const ROLE_LABEL: Record<string, string> = {
  OWNER: 'Owner',
  EMPLOYEE: 'Employee',
  CLIENT: 'Client',
};

/**
 * Left menu from 768 px up; a bottom tab bar on phones. Only pages that exist are listed.
 */
export function AppShell({
  nav,
  tabs,
  logoutWarning,
  headerExtra,
  banner,
}: {
  nav: NavItem[];
  tabs: NavItem[];
  logoutWarning?: LogoutWarning;
  /** Shown in the top bar on every page (the owner's alert sound button). */
  headerExtra?: ReactNode;
  /** A bar under the top bar on every page (open alerts that need attention). */
  banner?: ReactNode;
}) {
  const user = useUser();
  return (
    <div className="min-h-screen bg-gray-100 text-gray-900">
      <header className="sticky top-0 z-20 border-b border-gray-200 bg-white">
        <div className="flex h-14 items-center justify-between px-4">
          <span className="flex shrink-0 items-center gap-2 font-semibold">
            <span
              aria-hidden
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-sm font-bold text-white"
            >
              LK
            </span>
            <span className="hidden sm:inline">Leaders Key</span>
          </span>
          <span className="flex min-w-0 items-center gap-3 pl-4">
            {headerExtra}
            <span className={`min-w-0 text-right ${headerExtra ? 'hidden sm:block' : ''}`}>
              <span className="block truncate text-sm font-medium text-gray-900">{user.name}</span>
              <span className="block text-xs text-gray-600">{ROLE_LABEL[user.role] ?? ''}</span>
            </span>
          </span>
        </div>
        {banner}
      </header>
      <div className="mx-auto flex max-w-7xl">
        <nav
          aria-label="Main"
          className="sticky top-14 hidden max-h-[calc(100vh-3.5rem)] w-60 shrink-0 flex-col self-start overflow-y-auto border-r border-gray-200 bg-white p-3 md:flex md:min-h-[calc(100vh-3.5rem)]"
        >
          <div className="flex-1 space-y-4">
            {groupBySection(nav).map((group) => (
              <div key={group.section ?? group.items[0]?.to} className="space-y-1">
                {group.section && (
                  <p className="px-3 pt-1 text-xs font-semibold tracking-wide text-gray-500 uppercase">
                    {group.section}
                  </p>
                )}
                {group.items.map((item) => (
                  <SideLink key={item.to} item={item} />
                ))}
              </div>
            ))}
          </div>
          <div className="mt-4 border-t border-gray-200 pt-3">
            <LogoutButton warning={logoutWarning} />
          </div>
        </nav>
        <main className="min-w-0 flex-1 px-4 pt-4 pb-24 md:px-8 md:pt-6 md:pb-10">
          <Outlet />
        </main>
      </div>
      <nav
        aria-label="Tabs"
        className="fixed inset-x-0 bottom-0 z-10 grid border-t border-gray-200 bg-white md:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        data-testid="tab-bar"
      >
        {tabs.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `flex min-h-14 items-center justify-center gap-1 border-t-4 px-1 text-sm ${isActive ? 'border-blue-700 bg-blue-50 font-semibold text-blue-800' : 'border-transparent text-gray-600'}`
            }
          >
            {item.label}
            <CountBadge count={item.badge} tone={item.badgeTone ?? 'blue'} testId="nav-badge" />
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function SideLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.end ?? false}
      className={({ isActive }) =>
        `flex min-h-11 items-center rounded-lg border-l-4 px-3 text-sm ${isActive ? 'border-blue-700 bg-blue-50 font-semibold text-blue-800' : 'border-transparent text-gray-700 hover:bg-gray-50'}`
      }
    >
      {item.label}
      <NavBadge item={item} />
    </NavLink>
  );
}

/** The question before logging out: fixed, or read when the button is pressed. */
export type LogoutWarning = string | (() => Promise<string>);

export function LogoutButton({
  warning,
  children,
}: {
  warning?: LogoutWarning | undefined;
  children?: ReactNode;
}) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function onClick() {
    if (warning) {
      setBusy(true);
      const text = typeof warning === 'string' ? warning : await warning();
      setBusy(false);
      if (!window.confirm(text)) return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await logout();
      void navigate('/login', { replace: true });
    } catch {
      // Still signed in on the server: do not pretend otherwise on a shared laptop.
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      {failed && (
        <ErrorBox error="Could not log out: the server cannot be reached. Check your connection and press Log out again." />
      )}
      <Button variant="secondary" className="w-full" loading={busy} onClick={() => void onClick()}>
        {children ?? 'Log out'}
      </Button>
    </div>
  );
}
