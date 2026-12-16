import { clientRequestStatusText, type ClientRequest } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { CLIENT_REQUESTS_KEY, listMyRequests } from '../../api/clients';
import {
  Badge,
  Card,
  EmptyState,
  ErrorBox,
  PageHeader,
  Spinner,
  type Tone,
} from '../../components/ui';
import { formatDateTime } from '../../lib/time';

function tone(r: ClientRequest): Tone {
  if (r.status === 'PENDING') return 'blue';
  if (r.status === 'DECLINED') return 'grey';
  return r.progress?.stage === 'COMPLETED' ? 'green' : 'amber';
}

/**
 * Phase 19: the client's requests, newest first. An accepted one shows the project's stage and
 * how much is done; never task titles or the people working on it. Text is plain, never HTML.
 */
export function ClientProjectsPage() {
  const requests = useQuery({ queryKey: [...CLIENT_REQUESTS_KEY], queryFn: listMyRequests });
  const newButton = (
    <Link
      to="/client/new"
      className="inline-flex min-h-11 items-center rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 shadow-sm px-4 text-sm font-medium text-white"
    >
      New request
    </Link>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="My projects" actions={newButton} />
      {requests.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={requests.error} />
      {requests.data?.length === 0 && (
        <EmptyState title="No requests yet">
          Press New request to tell Leaders Key about a project. You can follow it here.
        </EmptyState>
      )}
      <ul className="space-y-3">
        {requests.data?.map((r) => (
          <li key={r.id}>
            <Card className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="font-semibold break-words">{r.title}</h2>
                <Badge tone={tone(r)}>{clientRequestStatusText(r)}</Badge>
              </div>
              <p className="text-xs text-gray-600">Sent {formatDateTime(r.createdAt)}</p>
              {r.progress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>Done</span>
                    <span className="font-medium">{r.progress.percent}%</span>
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full bg-gray-200"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={r.progress.percent}
                    aria-label={`${r.title}: ${r.progress.percent}% done`}
                  >
                    <div
                      className="h-full rounded-full bg-blue-700"
                      style={{ width: `${r.progress.percent}%` }}
                    />
                  </div>
                </div>
              )}
              {r.status === 'DECLINED' && r.declineReason && (
                <p className="rounded-lg bg-gray-50 p-2 text-sm whitespace-pre-wrap text-gray-800">
                  Reason: {r.declineReason}
                </p>
              )}
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2 text-blue-800">
                  What you asked for
                </summary>
                <p className="whitespace-pre-wrap break-words text-gray-800">{r.description}</p>
              </details>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-600">
        Questions? Use Chat to message the owner of Leaders Key.
      </p>
    </div>
  );
}
