import { Link } from 'react-router';
import { groupBySection, type NavItem } from '../layouts/AppShell';
import { Icon } from './icons';
import { CountBadge } from './ui';

/** The phone's More page: menu groups as tappable rows with their badges. */
export function MenuList({ items }: { items: NavItem[] }) {
  return (
    <div className="space-y-4">
      {groupBySection(items).map((group) => (
        <section key={group.section ?? group.items[0]?.to} className="space-y-1">
          {group.section && (
            <h2 className="flex items-center gap-2 px-1 text-xs font-extrabold tracking-wider text-blue-950 uppercase">
              <span
                aria-hidden
                className="h-3 w-1 rounded-full bg-gradient-to-b from-blue-600 to-sky-500"
              />
              {group.section}
            </h2>
          )}
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200/80 bg-white/95 shadow-sm">
            {group.items.map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="flex min-h-12 items-center gap-3 px-4 text-sm font-medium text-gray-900 hover:bg-blue-50/60"
                >
                  {item.icon && <Icon name={item.icon} className="h-5 w-5 text-blue-700" />}
                  <span className="flex-1">{item.label}</span>
                  <CountBadge count={item.badge} tone={item.badgeTone ?? 'blue'} />
                  <Icon name="chevronRight" className="h-4 w-4 text-blue-400" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
