import type { Client, CodeCreated, OwnerRequest, ProjectRequestStatus } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { openDirectChat } from '../../api/chats';
import {
  CLIENTS_KEY,
  PROJECT_REQUESTS_KEY,
  acceptProjectRequest,
  deactivateClient,
  declineProjectRequest,
  eraseClient,
  listClients,
  listProjectRequests,
  reactivateClient,
} from '../../api/clients';
import { createPasswordResetCode, revokeCode } from '../../api/codes';
import { CodePanel } from '../../components/CodePanel';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  PageHeader,
  SelectField,
  Spinner,
  TextAreaField,
  type Tone,
} from '../../components/ui';
import { formatDateTime, formatDay } from '../../lib/time';
import { AddEmployeeModal } from './AddEmployeeModal';

const STATUS: Record<ProjectRequestStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for you', tone: 'blue' },
  ACCEPTED: { label: 'Accepted', tone: 'green' },
  DECLINED: { label: 'Declined', tone: 'grey' },
};

/**
 * Phase 19 (owner only): client project requests (Accept makes a project from one; Decline with
 * an optional reason the client sees) and the client accounts. Request text is plain text.
 */
export function ClientsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'clients' ? 'clients' : 'requests';
  const [adding, setAdding] = useState(false);
  const tabButton = (value: 'requests' | 'clients', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => setParams(value === 'requests' ? {} : { tab: value }, { replace: true })}
      className={`min-h-11 rounded-lg px-4 text-sm font-medium ${tab === value ? 'bg-blue-700 text-white' : 'bg-white text-gray-800 ring-1 ring-gray-300'}`}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Clients"
        description="Project requests from clients (amber while they wait for your answer) and client accounts."
        actions={<Button onClick={() => setAdding(true)}>Add new client</Button>}
      />
      <div role="tablist" aria-label="Clients" className="flex gap-2">
        {tabButton('requests', 'Requests')}
        {tabButton('clients', 'Clients')}
      </div>
      {tab === 'requests' ? <RequestsTab /> : <ClientsTab />}
      <AddEmployeeModal open={adding} initialWho="CLIENT" onClose={() => setAdding(false)} />
    </div>
  );
}

function RequestsTab() {
  const [filter, setFilter] = useState<ProjectRequestStatus | ''>('PENDING');
  const requests = useQuery({
    queryKey: [...PROJECT_REQUESTS_KEY, filter],
    queryFn: () => listProjectRequests(filter || undefined),
  });
  return (
    <div className="space-y-3">
      <SelectField
        label="Show"
        value={filter}
        onChange={(e) => setFilter(e.target.value as ProjectRequestStatus | '')}
        className="max-w-xs"
      >
        <option value="PENDING">Waiting for you</option>
        <option value="ACCEPTED">Accepted</option>
        <option value="DECLINED">Declined</option>
        <option value="">All</option>
      </SelectField>
      {requests.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={requests.error} />
      {requests.data?.length === 0 && (
        <EmptyState title={filter === 'PENDING' ? 'No requests waiting' : 'No requests'}>
          When a client sends a project request it appears here.
        </EmptyState>
      )}
      <ul className="space-y-3">
        {requests.data?.map((r) => (
          <li key={r.id}>
            <RequestCard request={r} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function RequestCard({ request: r }: { request: OwnerRequest }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [accepting, setAccepting] = useState(false);
  const [projectTitle, setProjectTitle] = useState(r.title);
  const [summary, setSummary] = useState('');
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: [...PROJECT_REQUESTS_KEY] });
    void queryClient.invalidateQueries({ queryKey: [...CLIENTS_KEY] });
  };
  const accept = useMutation({
    mutationFn: () =>
      acceptProjectRequest(r.id, { title: projectTitle.trim(), summary: summary.trim() }),
    onSuccess: (done) => {
      setAccepting(false);
      refresh();
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      if (done.projectId) void navigate(`/owner/projects/${done.projectId}`);
    },
  });
  const decline = useMutation({
    mutationFn: () => declineProjectRequest(r.id, reason.trim() ? { reason: reason.trim() } : {}),
    onSuccess: () => {
      setDeclining(false);
      refresh();
    },
  });
  const status = STATUS[r.status];
  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-semibold break-words">{r.title}</h2>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <p className="text-sm text-gray-700">
        {r.client.name}
        {r.client.companyName ? ` · ${r.client.companyName}` : ''} · {formatDateTime(r.createdAt)}
      </p>
      <p className="text-sm whitespace-pre-wrap break-words text-gray-800">{r.description}</p>
      {r.status === 'DECLINED' && r.declineReason && (
        <p className="text-sm text-gray-600">Your reason: {r.declineReason}</p>
      )}
      <ErrorBox error={decline.error} />
      {r.status === 'PENDING' && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAccepting(true)}>Accept</Button>
          <Button variant="secondary" onClick={() => setDeclining(true)}>
            Decline
          </Button>
        </div>
      )}
      {r.projectId && (
        <Link
          to={`/owner/projects/${r.projectId}`}
          className="inline-flex min-h-11 items-center text-sm font-medium text-blue-800"
        >
          Open project
        </Link>
      )}
      <Modal open={accepting} title="Accept request" onClose={() => setAccepting(false)}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            accept.mutate();
          }}
        >
          <p className="text-sm text-gray-700">
            A project is made for your team. Next you add its tasks, by hand or with the AI&apos;s
            help. {r.client.name} sees its progress as a percentage. Your team sees the name and
            summary below, never the client&apos;s own text.
          </p>
          <Field
            label="Project name"
            required
            minLength={2}
            maxLength={200}
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
          />
          <TextAreaField
            label="Summary for your team"
            hint="What the team needs to know. Leave out the client's private details."
            required
            maxLength={4000}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <ErrorBox error={accept.error} />
          <Button type="submit" className="w-full" loading={accept.isPending}>
            Accept and make the project
          </Button>
        </form>
      </Modal>
      <Modal open={declining} title="Decline request" onClose={() => setDeclining(false)}>
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            {r.client.name} sees that the request was declined, and the reason if you write one.
          </p>
          <TextAreaField
            label="Reason (optional)"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <ErrorBox error={decline.error} />
          <Button
            variant="danger"
            className="w-full"
            loading={decline.isPending}
            onClick={() => decline.mutate()}
          >
            Decline request
          </Button>
        </div>
      </Modal>
    </Card>
  );
}

function ClientsTab() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const clients = useQuery({ queryKey: [...CLIENTS_KEY], queryFn: listClients });
  const [code, setCode] = useState<CodeCreated | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [erasing, setErasing] = useState<Client | null>(null);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: [...CLIENTS_KEY] });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {clients.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={clients.error ?? error} />
      {clients.data?.length === 0 && (
        <EmptyState title="No clients yet">
          Press Add new client to give a client a code. They register with it on this website.
        </EmptyState>
      )}
      <ul className="space-y-3">
        {clients.data?.map((c) => (
          <li key={c.id}>
            <Card className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{c.name}</h2>
                  {c.companyName && <p className="text-sm text-gray-700">{c.companyName}</p>}
                </div>
                <Badge tone={c.status === 'ACTIVE' ? 'green' : 'grey'}>
                  {c.erasedAt ? 'Erased' : c.status === 'ACTIVE' ? 'Active' : 'Removed'}
                </Badge>
              </div>
              {c.erasedAt ? (
                <p className="text-sm text-gray-700">
                  Data erased on {formatDay(c.erasedAt)}. Their details, requests and chat are gone;
                  projects made from their requests stay.
                </p>
              ) : (
                <p className="text-sm break-all text-gray-700 normal-case">
                  {c.email}
                  {c.phone ? ` · ${c.phone}` : ''}
                </p>
              )}
              <p className="text-xs text-gray-600">
                Joined {formatDay(c.joinedAt)} · {c.requests} request{c.requests === 1 ? '' : 's'}
                {c.pendingRequests > 0 ? ` (${c.pendingRequests} waiting)` : ''}
              </p>
              {c.status === 'ACTIVE' ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    loading={busy === `chat:${c.id}`}
                    onClick={() =>
                      void run(`chat:${c.id}`, async () => {
                        const chat = await openDirectChat(c.id);
                        await navigate(`/owner/chats/${chat.id}`);
                      })
                    }
                  >
                    Message
                  </Button>
                  <Button
                    variant="secondary"
                    loading={busy === `reset:${c.id}`}
                    onClick={() =>
                      void run(`reset:${c.id}`, async () =>
                        setCode(await createPasswordResetCode(c.id)),
                      )
                    }
                  >
                    Password-reset code
                  </Button>
                  <Button
                    variant="danger"
                    loading={busy === `remove:${c.id}`}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Remove ${c.name}? They are signed out and cannot log in. Their requests and chat stay.`,
                        )
                      ) {
                        void run(`remove:${c.id}`, () => deactivateClient(c.id));
                      }
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ) : c.erasedAt ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    loading={busy === `back:${c.id}`}
                    onClick={() => void run(`back:${c.id}`, () => reactivateClient(c.id))}
                  >
                    Bring back
                  </Button>
                  <Button variant="danger" onClick={() => setErasing(c)}>
                    Erase data
                  </Button>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
      <Modal
        open={erasing !== null}
        title="Erase this client's data?"
        onClose={() => setErasing(null)}
      >
        {erasing && (
          <div className="space-y-3 text-sm text-gray-800">
            <p>
              Do this when <strong>{erasing.name}</strong> asks for their data to be erased. It
              deletes for good:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>their name, email, phone number, company and password</li>
              <li>all their project requests</li>
              <li>your chat with them and every message in it</li>
            </ul>
            <p>
              Projects you made from their requests stay, without their details. This{' '}
              <strong>cannot be undone</strong>: they can only come back with a new code.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setErasing(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={busy === `erase:${erasing.id}`}
                onClick={() => {
                  const id = erasing.id;
                  void run(`erase:${id}`, async () => {
                    await eraseClient(id);
                    setErasing(null);
                  });
                }}
              >
                Erase for good
              </Button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={code !== null} title="Password-reset code" onClose={() => setCode(null)}>
        {code && (
          <CodePanel
            created={code}
            onRevoke={() => revokeCode(code.id)}
            onDone={() => setCode(null)}
          />
        )}
      </Modal>
    </div>
  );
}
