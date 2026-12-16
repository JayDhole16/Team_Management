import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { BrandMark } from '../../layouts/AppShell';

const links = [
  { to: '/login', label: 'Login' },
  // Phase 19: employees and clients register with the owner's code.
  { to: '/register', label: 'Register with a code' },
  { to: '/forgot-password', label: 'Forgot password' },
];

/** The login page's three links (docs/SCREENS.md §0) around one card. */
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen px-4 py-8 text-gray-900">
      <div className="mx-auto max-w-md space-y-4">
        <div className="flex flex-col items-center gap-2 pt-4">
          <BrandMark size="lg" />
          <h1 className="text-center text-2xl font-bold tracking-tight">
            Leaders{' '}
            <span className="bg-gradient-to-r from-blue-600 to-violet-600 bg-clip-text text-transparent">
              Key
            </span>
          </h1>
        </div>
        <nav
          aria-label="Account"
          className="grid grid-cols-3 gap-1 rounded-2xl border border-white/70 bg-white/80 p-1 shadow-sm backdrop-blur"
        >
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) =>
                `flex min-h-11 items-center justify-center rounded-xl px-2 text-center text-sm ${isActive ? 'bg-gradient-to-r from-blue-600 to-violet-600 font-semibold text-white shadow-sm' : 'text-gray-700 hover:bg-blue-50'}`
              }
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="rounded-2xl border border-gray-200/70 bg-white/95 p-5 shadow-[0_8px_30px_-12px_rgb(79_70_229/0.25)]">
          {children}
        </div>
      </div>
    </main>
  );
}
