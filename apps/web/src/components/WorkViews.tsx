import type { WorkScope } from '../lib/workScope';
import { TeamSubNav, useTeamOpenAlertCount } from './TeamViews';

/** The Live · Alerts · Hours · Projects · Tasks buttons on a sub-admin's work pages. */
export function ScopeNav({ scope }: { scope: WorkScope }) {
  return scope === 'team' ? <TeamNav /> : null;
}

function TeamNav() {
  const open = useTeamOpenAlertCount(true).data?.count;
  return (
    <div className="mb-4">
      <TeamSubNav openAlerts={open} />
    </div>
  );
}

/** "3 of 4 done (75%)" with a bar; the bar is decoration, the text says it all. */
export function ProgressBar({
  done,
  total,
  percent,
}: {
  done: number;
  total: number;
  percent: number;
}) {
  return (
    <div className="space-y-1">
      <div className="h-2 overflow-hidden rounded-full bg-gray-200" aria-hidden="true">
        <div className="h-full rounded-full bg-green-600" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-xs text-gray-700">
        {total === 0 ? 'No tasks' : `${done} of ${total} done (${percent}%)`}
      </p>
    </div>
  );
}
