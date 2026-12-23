import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { listAlerts } from '../../api/alerts';
import { AlertCard, SoundPanel, useLive, useOpenAlertCount } from '../../components/AlertViews';
import { LiveBoard } from '../../components/LiveBoard';
import { Card, EmptyState, ErrorBox, PageHeader } from '../../components/ui';
import { ALERTS_KEY } from '../../realtime/effects';

const OPEN_PANEL_LIMIT = 5;

/** O-6: one card per employee, newest status from Socket.IO; idle employees first. */
export function LivePage() {
  const live = useLive();
  const openCount = useOpenAlertCount();
  const openAlerts = useQuery({
    queryKey: [ALERTS_KEY[0], 'open-panel'],
    queryFn: () => listAlerts({ openOnly: true, limit: OPEN_PANEL_LIMIT }),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Live status"
        description="Who is working right now. Idle people are amber and listed first."
      />
      <LiveBoard
        live={live}
        cardHref={(userId) => `/owner/employees/${userId}`}
        empty={
          <EmptyState title="No active team members yet">
            Add a team member from the Team members page; they appear here once registered.
          </EmptyState>
        }
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <SoundPanel />
          <Card className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">
                Open alerts{openCount.data ? ` (${openCount.data.count})` : ''}
              </h2>
              <Link
                to="/owner/alerts"
                className="inline-flex min-h-11 items-center text-sm text-blue-800"
              >
                All alerts
              </Link>
            </div>
            {openAlerts.data?.items.length === 0 && (
              <p className="text-sm text-gray-600">No open alerts.</p>
            )}
            <ul className="space-y-2">
              {openAlerts.data?.items.map((a) => (
                <li key={a.id}>
                  <AlertCard alert={a} />
                </li>
              ))}
            </ul>
            <ErrorBox error={openAlerts.error ?? openCount.error} />
          </Card>
        </div>
      </LiveBoard>
    </div>
  );
}
