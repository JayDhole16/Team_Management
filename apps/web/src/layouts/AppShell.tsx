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
    <div className="min-h-screen text-gray-900">
      <header className="sticky top-0 z-20 border-b border-white/60 bg-white/75 shadow-[0_1px_0_rgb(79_70_229/0.08)] backdrop-blur-md">
        {/* A thin brand stripe along the very top. */}
        <div
          aria-hidden
          className="h-1 bg-gradient-to-r from-blue-600 via-violet-500 to-fuchsia-500"
        />
        <div className="flex h-13 items-center justify-between px-4">
          <span className="flex shrink-0 items-center gap-2.5">
            <BrandMark />
            <span className="hidden text-base font-bold tracking-tight sm:inline">
              Leaders{' '}
              <span className="bg-gradient-to-r from-blue-600 to-violet-600 bg-clip-text text-transparent">
                Key
              </span>
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-3 pl-4">
            {headerExtra}
            <span className={`min-w-0 text-right ${headerExtra ? 'hidden sm:block' : ''}`}>
              <span className="block truncate text-sm font-medium text-gray-900">{user.name}</span>
              <span className="block text-xs font-medium text-blue-700">
                {ROLE_LABEL[user.role] ?? ''}
              </span>
            </span>
          </span>
        </div>
        {banner}
      </header>
      <div className="mx-auto flex max-w-7xl">
        <nav
          aria-label="Main"
          className="sticky top-14 hidden max-h-[calc(100vh-3.5rem)] w-60 shrink-0 flex-col self-start overflow-y-auto border-r border-white/70 bg-white/70 p-3 backdrop-blur-md md:flex md:min-h-[calc(100vh-3.5rem)]"
        >
          <div className="flex-1 space-y-5">
            {groupBySection(nav).map((group) => (
              <div key={group.section ?? group.items[0]?.to} className="space-y-1">
                {group.section && <SectionHeading>{group.section}</SectionHeading>}
                {group.items.map((item) => (
                  <SideLink key={item.to} item={item} />
                ))}
              </div>
            ))}
          </div>
          <div className="mt-4 border-t border-blue-100 pt-3">
            <LogoutButton warning={logoutWarning} />
          </div>
        </nav>
        <main className="min-w-0 flex-1 px-4 pt-4 pb-24 md:px-8 md:pt-6 md:pb-10">
          <Outlet />
        </main>
      </div>
      <nav
        aria-label="Tabs"
        className="fixed inset-x-0 bottom-0 z-10 grid border-t border-white/70 bg-white/85 shadow-[0_-4px_16px_-6px_rgb(79_70_229/0.15)] backdrop-blur-md md:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        data-testid="tab-bar"
      >
        {tabs.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `flex min-h-14 items-center justify-center gap-1 border-t-4 px-1 text-sm transition-colors ${isActive ? 'border-blue-600 bg-gradient-to-b from-blue-50 to-violet-50/60 font-bold text-blue-800' : 'border-transparent text-gray-600'}`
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

/** The LK mark: brand gradient square (also on the login pages and the salary slip PDF). */
export function BrandMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-violet-600 to-fuchsia-500 font-extrabold text-white shadow-md shadow-violet-500/30 ${size === 'lg' ? 'h-12 w-12 text-lg' : 'h-9 w-9 text-sm'}`}
    >
      LK
    </span>
  );
}

/** A menu group's heading ("TODAY", "PEOPLE"): bold, with a brand-coloured bar. */
function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 px-3 pt-1 text-xs font-extrabold tracking-wider text-blue-950 uppercase">
      <span
        aria-hidden
        className="h-3 w-1 rounded-full bg-gradient-to-b from-blue-600 to-violet-500"
      />
      {children}
    </p>
  );
}

function SideLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.end ?? false}
      className={({ isActive }) =>
        `flex min-h-11 items-center rounded-xl border-l-4 px-3 text-sm transition-colors ${isActive ? 'border-blue-600 bg-gradient-to-r from-blue-100/80 to-violet-50 font-semibold text-blue-900 shadow-sm' : 'border-transparent text-gray-700 hover:bg-blue-50/60 hover:text-blue-900'}`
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
