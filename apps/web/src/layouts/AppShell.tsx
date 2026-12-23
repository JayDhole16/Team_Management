import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth, useUser } from '../auth/AuthProvider';
import { Icon, type IconName } from '../components/icons';
import { Button, CountBadge, ErrorBox, type Tone } from '../components/ui';

export interface NavItem {
  to: string;
  label: string;
  /** The line icon in front of the label (side menu, tab bar, More page). */
  icon?: IconName;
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
  EMPLOYEE: 'Team member',
  CLIENT: 'Client',
};

/** "Umesh Wakchaure" -> "UW" (the round badge in the top bar). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/**
 * Navy top bar with the logo, then a navy menu on the left from 768 px up, or a tab bar at the
 * bottom on phones. Only pages that exist are listed.
 */
export function AppShell({
  nav,
  tabs,
  logoutWarning,
  headerExtra,
  search,
  banner,
}: {
  nav: NavItem[];
  tabs: NavItem[];
  logoutWarning?: LogoutWarning;
  /** Shown in the top bar on every page (the owner's alerts bell and sound button). */
  headerExtra?: ReactNode;
  /** The search box in the middle of the top bar (owner). */
  search?: ReactNode;
  /** A bar under the top bar on every page (open alerts that need attention). */
  banner?: ReactNode;
}) {
  const user = useUser();
  return (
    <div className="min-h-screen text-gray-900">
      <header className="sticky top-0 z-20 bg-gradient-to-r from-[#081a3d] via-[#0b2556] to-[#123a86] text-white shadow-md">
        <div className="flex h-16 items-center gap-3 px-4">
          <BrandLockup />
          <div className="hidden min-w-0 flex-1 justify-center px-2 md:flex">{search}</div>
          <span className="ml-auto flex min-w-0 items-center gap-2 pl-2 sm:gap-3">
            {headerExtra}
            <span
              aria-hidden
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white ring-2 ring-white/20 sm:inline-flex"
            >
              {initials(user.name)}
            </span>
            <span className={`min-w-0 text-left ${headerExtra ? 'hidden sm:block' : ''}`}>
              <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
              <span className="block text-xs text-blue-100">{ROLE_LABEL[user.role] ?? ''}</span>
            </span>
          </span>
        </div>
        {search && <div className="px-4 pb-3 md:hidden">{search}</div>}
        {banner}
      </header>
      <div className="flex">
        <nav
          aria-label="Main"
          className="sticky top-16 hidden max-h-[calc(100vh-4rem)] w-64 shrink-0 flex-col self-start overflow-y-auto bg-[#081a3d] p-3 text-white md:flex md:min-h-[calc(100vh-4rem)]"
        >
          <div className="flex-1 space-y-4">
            {groupBySection(nav).map((group, i) => (
              <div
                key={group.section ?? group.items[0]?.to}
                className={`space-y-1 ${i > 0 ? 'border-t border-white/10 pt-4' : ''}`}
              >
                {group.section && <SectionHeading>{group.section}</SectionHeading>}
                {group.items.map((item) => (
                  <SideLink key={item.to} item={item} />
                ))}
              </div>
            ))}
          </div>
          <div className="mt-4 border-t border-white/10 pt-3">
            <LogoutButton warning={logoutWarning} dark />
          </div>
        </nav>
        <main className="min-w-0 flex-1 px-4 pt-4 pb-24 md:px-8 md:pt-6 md:pb-10">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
      <nav
        aria-label="Tabs"
        className="fixed inset-x-0 bottom-0 z-10 grid border-t border-white/10 bg-[#081a3d] text-white shadow-[0_-4px_16px_-6px_rgb(8_26_61/0.4)] md:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        data-testid="tab-bar"
      >
        {tabs.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `relative flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-4 px-1 text-xs transition-colors ${isActive ? 'border-blue-500 bg-white/10 font-bold text-white' : 'border-transparent text-blue-100/80'}`
            }
          >
            {item.icon && <Icon name={item.icon} />}
            <span className="flex items-center gap-1">
              {item.label}
              <CountBadge count={item.badge} tone={item.badgeTone ?? 'blue'} testId="nav-badge" />
            </span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** The logo in the top bar: the king, "Leaders Key" and the company's line under it. */
function BrandLockup() {
  return (
    <span className="flex shrink-0 items-center gap-2.5">
      <BrandMark />
      <span className="leading-tight">
        <span className="block text-lg font-extrabold tracking-tight">
          Leaders<span className="text-sky-400">Key</span>
        </span>
        <span className="hidden text-[11px] font-medium text-blue-100 sm:block">
          A Perfect Media Solution
        </span>
      </span>
    </span>
  );
}

/** The Leaders Key chess king (from the company logo); also on the login pages. */
export function BrandMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <img
      src="/brand/king.png"
      alt=""
      aria-hidden
      className={`shrink-0 object-contain ${size === 'lg' ? 'h-14 w-10' : 'h-10 w-7'}`}
    />
  );
}

/** The full company logo (login, registration and public pages). */
export function BrandLogo({ className = 'h-16' }: { className?: string }) {
  return <img src="/brand/logo.png" alt="Leaders Key" className={`w-auto ${className}`} />;
}

/** A menu group's heading ("PEOPLE", "SETUP"): small capitals in the brand's light blue. */
function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <p className="px-3 pt-1 pb-1 text-xs font-extrabold tracking-wider text-sky-400 uppercase">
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
        `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors ${isActive ? 'bg-blue-600 font-semibold text-white shadow-md shadow-blue-950/40' : 'text-blue-50/90 hover:bg-white/10 hover:text-white'}`
      }
    >
      {item.icon && <Icon name={item.icon} />}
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
  dark = false,
}: {
  warning?: LogoutWarning | undefined;
  children?: ReactNode;
  /** On the navy side menu: a light outline instead of the white button. */
  dark?: boolean;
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
      {dark ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void onClick()}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/25 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-60"
        >
          <Icon name="logout" />
          {busy ? 'Logging out…' : (children ?? 'Log out')}
        </button>
      ) : (
        <Button
          variant="secondary"
          className="w-full"
          loading={busy}
          onClick={() => void onClick()}
        >
          {children ?? 'Log out'}
        </Button>
      )}
    </div>
  );
}
