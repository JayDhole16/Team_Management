import { Link, useLocation } from 'react-router';

/**
 * The red bar under the top bar while alerts are open (red = needs you now). Hidden on the
 * alerts page itself, where every open alert is already shown in red.
 */
export function AttentionBar({
  count,
  to,
  what = 'alert',
}: {
  count: number | undefined;
  /** The alerts page this bar opens. */
  to: string;
  /** "alert" or "team alert". */
  what?: string;
}) {
  const { pathname } = useLocation();
  if (!count || pathname === to) return null;
  const text =
    count === 1 ? `1 ${what} needs your attention` : `${count} ${what}s need your attention`;
  return (
    <div
      role="status"
      data-testid="attention-bar"
      className="flex items-center justify-between gap-3 bg-gradient-to-r from-red-700 via-red-600 to-rose-600 px-4 py-1 text-sm text-white shadow-inner"
    >
      <span className="flex min-w-0 items-center gap-2 font-medium">
        <span
          aria-hidden
          className="inline-block h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-white"
        />
        <span className="truncate">{text}</span>
      </span>
      <Link
        to={to}
        className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 font-bold underline underline-offset-2 hover:bg-white/15"
      >
        Open alerts
      </Link>
    </div>
  );
}
