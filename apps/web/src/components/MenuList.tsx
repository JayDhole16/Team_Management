import { Link } from 'react-router';
import { groupBySection, type NavItem } from '../layouts/AppShell';
import { CountBadge } from './ui';

/** The phone's More page: menu groups as tappable rows with their badges. */
export function MenuList({ items }: { items: NavItem[] }) {
  return (
    <div className="space-y-4">
      {groupBySection(items).map((group) => (
        <section key={group.section ?? group.items[0]?.to} className="space-y-1">
          {group.section && (
            <h2 className="px-1 text-xs font-semibold tracking-wide text-gray-500 uppercase">
              {group.section}
            </h2>
          )}
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
            {group.items.map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="flex min-h-12 items-center gap-2 px-4 text-sm text-gray-900 hover:bg-gray-50"
                >
                  <span className="flex-1">{item.label}</span>
                  <CountBadge count={item.badge} tone={item.badgeTone ?? 'blue'} />
                  <span aria-hidden className="text-gray-400">
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
