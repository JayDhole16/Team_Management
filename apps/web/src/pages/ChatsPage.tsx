import { CHAT_MESSAGE_MAX, IdSchema, type ChatMessage, type ChatSummary } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  CHATS_KEY,
  deleteChat,
  fetchChatContacts,
  fetchChatMessages,
  fetchChatUnread,
  listAllChats,
  listChats,
  markChatRead,
  openDirectChat,
  openProjectChat,
  sendChatMessage,
} from '../api/chats';
import { serverNow } from '../api/clock';
import { ApiError } from '../api/errors';
import { FieldConsentCard } from '../components/FieldDayCard';
import { PushControls } from '../components/PushControls';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  Notice,
  PageHeader,
  Spinner,
} from '../components/ui';
import { chatTime, chatTitle, filterContacts, unreadText } from '../lib/chat';

type Base = '/owner' | '/me' | '/client';

const UNREAD_KEY = [...CHATS_KEY, 'unread'] as const;

/** The unread badge in the menu (0 for an employee who has not accepted the chat terms yet). */
export function useChatUnread() {
  return useQuery({ queryKey: UNREAD_KEY, queryFn: fetchChatUnread });
}

const needsConsent = (error: unknown) =>
  error instanceof ApiError && error.code === 'CHAT_CONSENT_NEEDED';

/**
 * Phase 18: Chats for the owner and employees. One-to-one chats and project groups; the owner also
 * has "All chats" (read only for chats between others). On a phone the list and the open chat are
 * separate screens; from md up they sit side by side. Messages are plain text, never HTML.
 */
export function ChatsPage({ base }: { base: Base }) {
  const params = useParams();
  // Only a real chat id from the address reaches the API (a crafted link cannot change the path).
  const id = IdSchema.safeParse(params.id).success ? params.id : undefined;
  const owner = base === '/owner';
  const queryClient = useQueryClient();
  const [view, setView] = useState<'mine' | 'all'>('mine');
  const [picking, setPicking] = useState(false);
  const chats = useQuery({
    queryKey: [...CHATS_KEY, 'list', view],
    queryFn: view === 'all' ? listAllChats : listChats,
  });

  if (needsConsent(chats.error)) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Chats"
          description="Chats with new messages are green until you open them."
        />
        <FieldConsentCard
          title="Chat: please accept the updated terms"
          intro="The terms now cover chat: the people in a chat see its messages, and the owner can read every chat. Please read them and agree to use chat."
          onAccepted={() => void queryClient.invalidateQueries({ queryKey: CHATS_KEY })}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className={id ? 'hidden md:block' : ''}>
        <PageHeader
          title="Chats"
          actions={<Button onClick={() => setPicking(true)}>New chat</Button>}
        />
      </div>
      <div className="md:grid md:grid-cols-[20rem_1fr] md:gap-4">
        <section className={`space-y-3 ${id ? 'hidden md:block' : ''}`} aria-label="Chat list">
          {owner && (
            <div className="flex gap-2" role="tablist">
              {(['mine', 'all'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  className={`min-h-11 flex-1 rounded-lg border px-3 text-sm ${view === v ? 'border-blue-600 bg-blue-50 font-medium' : 'border-gray-300 bg-white'}`}
                  onClick={() => setView(v)}
                >
                  {v === 'mine' ? 'My chats' : 'All chats'}
                </button>
              ))}
            </div>
          )}
          {owner && view === 'all' && (
            <p className="text-xs text-gray-600">
              Every chat with a message. You can read chats between team members but not write in
              them.
            </p>
          )}
          <ErrorBox error={chats.error} />
          {chats.isPending && <Spinner label="Loading chats…" />}
          {chats.data?.length === 0 && (
            <EmptyState title="No chats yet">Press New chat to start one.</EmptyState>
          )}
          <ul className="space-y-2">
            {chats.data?.map((chat) => (
              <li key={chat.id}>
                <ChatListItem chat={chat} active={chat.id === id} to={`${base}/chats/${chat.id}`} />
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <PushControls chat />
          </div>
        </section>
        <section className={id ? '' : 'hidden md:block'}>
          {id ? (
            <Conversation key={id} chatId={id} base={base} />
          ) : (
            <Card>
              <p className="text-sm text-gray-600">Choose a chat, or press New chat.</p>
            </Card>
          )}
        </section>
      </div>
      {!id && (
        <div className="md:hidden">
          <PushControls chat />
        </div>
      )}
      <NewChatModal open={picking} onClose={() => setPicking(false)} base={base} />
    </div>
  );
}

function ChatListItem({ chat, active, to }: { chat: ChatSummary; active: boolean; to: string }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`block min-h-11 rounded-lg border px-3 py-2 ${active ? 'border-blue-600 bg-blue-50' : chat.unread > 0 ? 'border-green-300 border-l-4 border-l-green-600 bg-green-50' : 'border-gray-200 bg-white'}`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate font-medium">{chatTitle(chat)}</span>
        {chat.unread > 0 && (
          <span
            className="rounded-full bg-green-700 px-2 text-xs font-semibold text-white"
            aria-label={unreadText(chat.unread)}
          >
            {chat.unread}
          </span>
        )}
      </span>
      <span className="flex items-center justify-between gap-2 text-xs text-gray-600">
        <span className="truncate">{chat.lastMessagePreview ?? 'No messages yet'}</span>
        {chat.lastMessageAt && (
          <span className="shrink-0">{chatTime(chat.lastMessageAt, serverNow())}</span>
        )}
      </span>
    </Link>
  );
}

function Conversation({ chatId, base }: { chatId: string; base: Base }) {
  const queryClient = useQueryClient();
  const latest = useQuery({
    queryKey: [...CHATS_KEY, 'messages', chatId],
    queryFn: () => fetchChatMessages(chatId),
  });
  // Older pages loaded with "Show older messages" (newest page refetches on each new message).
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [olderBefore, setOlderBefore] = useState<string | null | undefined>(undefined);
  const loadOlder = useMutation({
    mutationFn: (before: string) => fetchChatMessages(chatId, before),
    onSuccess: (page) => {
      setOlder((prev) => [...page.messages, ...prev]);
      setOlderBefore(page.nextBefore);
    },
  });
  const nextBefore = olderBefore === undefined ? latest.data?.nextBefore : olderBefore;
  const messages = useMemo(() => {
    const seen = new Set<string>();
    return [...older, ...(latest.data?.messages ?? [])].filter((m) =>
      seen.has(m.id) ? false : (seen.add(m.id), true),
    );
  }, [older, latest.data]);

  const lastId = messages.at(-1)?.id;
  const read = useMutation({
    mutationFn: () => markChatRead(chatId),
    onSuccess: (unread) => {
      queryClient.setQueryData(UNREAD_KEY, unread);
      void queryClient.invalidateQueries({ queryKey: [...CHATS_KEY, 'list'] });
    },
  });
  const readMutate = read.mutate;
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!lastId) return;
    readMutate();
    bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [lastId, readMutate]);

  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: (body: string) => sendChatMessage(chatId, body),
    onSuccess: () => {
      setText('');
      void queryClient.invalidateQueries({ queryKey: [...CHATS_KEY, 'messages', chatId] });
      void queryClient.invalidateQueries({ queryKey: [...CHATS_KEY, 'list'] });
    },
  });
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteChat(chatId),
    onSuccess: async () => {
      setDeleting(false);
      queryClient.removeQueries({ queryKey: [...CHATS_KEY, 'messages', chatId] });
      await queryClient.invalidateQueries({ queryKey: [...CHATS_KEY] });
      await navigate(`${base}/chats`);
    },
  });
  const trimmed = text.trim();
  const tooLong = trimmed.length > CHAT_MESSAGE_MAX;
  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!trimmed || tooLong || send.isPending) return;
    send.mutate(trimmed);
  }
  // Ctrl+Enter (Cmd+Enter on a Mac) sends; Enter alone is a new line (also on phones).
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
  }

  if (latest.isPending) return <Spinner label="Loading messages…" />;
  if (!latest.data) {
    if (latest.error instanceof ApiError && latest.error.status === 404) {
      return (
        <Notice tone="grey">
          This chat is not there any more: the owner may have deleted it.{' '}
          <Link to={`${base}/chats`} className="font-medium text-blue-700 underline">
            Back to chats
          </Link>
        </Notice>
      );
    }
    return <ErrorBox error={latest.error} />;
  }
  const chat = latest.data.chat;

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Link
          to={`${base}/chats`}
          className="flex min-h-11 items-center rounded-lg px-2 text-sm text-blue-700 md:hidden"
        >
          ‹ Chats
        </Link>
        <h2 className="truncate font-semibold">{chatTitle(chat)}</h2>
        {chat.kind === 'PROJECT' && <Badge tone="blue">Group</Badge>}
        {base === '/owner' && (
          <Button
            variant="ghost"
            className="ml-auto text-red-700"
            onClick={() => setDeleting(true)}
          >
            Delete chat
          </Button>
        )}
      </div>
      <div
        className="max-h-[60vh] min-h-48 space-y-2 overflow-y-auto rounded-lg bg-gray-50 p-3"
        aria-live="polite"
      >
        {nextBefore && (
          <div className="text-center">
            <Button
              variant="ghost"
              loading={loadOlder.isPending}
              onClick={() => loadOlder.mutate(nextBefore)}
            >
              Show older messages
            </Button>
          </div>
        )}
        <ErrorBox error={loadOlder.error} />
        {messages.length === 0 && (
          <p className="text-sm text-gray-600">No messages yet. Say hello.</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-lg px-3 py-2 ${m.mine ? 'bg-blue-600 text-white' : 'border border-gray-200 bg-white'}`}
            >
              {!m.mine && <p className="text-xs font-medium text-gray-700">{m.senderName}</p>}
              {/* Plain text: React escapes it; never HTML. */}
              <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
              <p className={`text-right text-[11px] ${m.mine ? 'text-blue-100' : 'text-gray-500'}`}>
                {chatTime(m.createdAt, serverNow())}
              </p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {chat.canSend ? (
        <form onSubmit={submit} className="space-y-2">
          <label htmlFor={`chat-${chatId}`} className="sr-only">
            Message
          </label>
          <textarea
            id={`chat-${chatId}`}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            placeholder="Write a message"
            className={`block w-full rounded-lg border px-3 py-2 text-base text-gray-900 ${tooLong ? 'border-red-500' : 'border-gray-300'}`}
          />
          {tooLong && (
            <p className="text-sm text-red-700">
              Too long: at most {CHAT_MESSAGE_MAX.toLocaleString('en-IN')} characters.
            </p>
          )}
          <ErrorBox error={send.error} />
          <div className="flex items-center justify-between gap-2">
            <span className="hidden text-xs text-gray-500 md:inline">Ctrl+Enter sends</span>
            <Button type="submit" loading={send.isPending} disabled={!trimmed || tooLong}>
              Send
            </Button>
          </div>
        </form>
      ) : (
        <Notice tone="grey">{chat.readOnlyReason ?? 'You cannot write in this chat.'}</Notice>
      )}
      {base === '/owner' && (
        <Modal open={deleting} title="Delete this chat?" onClose={() => setDeleting(false)}>
          <div className="space-y-3 text-sm text-gray-800">
            <p>
              <strong>{chatTitle(chat)}</strong> and every message in it are deleted for everyone in
              the chat. This <strong>cannot be undone</strong>.
            </p>
            <p>Chats are kept until you delete them, so do this when you or they ask for it.</p>
            <ErrorBox error={remove.error} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleting(false)}>
                Cancel
              </Button>
              <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
                Delete for good
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Card>
  );
}

function NewChatModal({ open, onClose, base }: { open: boolean; onClose: () => void; base: Base }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const contacts = useQuery({
    queryKey: [...CHATS_KEY, 'contacts'],
    queryFn: fetchChatContacts,
    enabled: open,
  });
  const openChat = useMutation({
    mutationFn: (target: { userId: string } | { projectId: string }) =>
      'userId' in target ? openDirectChat(target.userId) : openProjectChat(target.projectId),
    onSuccess: (chat) => {
      void queryClient.invalidateQueries({ queryKey: [...CHATS_KEY, 'list'] });
      setSearch('');
      onClose();
      void navigate(`${base}/chats/${chat.id}`);
    },
  });
  const people = filterContacts(contacts.data?.people ?? [], search);
  const q = search.trim().toLowerCase();
  const projects = (contacts.data?.projects ?? []).filter(
    (p) => !q || p.title.toLowerCase().includes(q),
  );

  return (
    <Modal open={open} title="New chat" onClose={onClose}>
      <div className="space-y-3">
        <Field
          label="Search"
          value={search}
          placeholder="Name, role or project"
          onChange={(e) => setSearch(e.target.value)}
        />
        <ErrorBox error={contacts.error ?? openChat.error} />
        {contacts.isPending && <Spinner label="Loading…" />}
        {projects.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-gray-800">Project groups</h3>
            {projects.map((p) => (
              <button
                key={p.projectId}
                type="button"
                className="flex min-h-11 w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 text-left text-sm"
                disabled={openChat.isPending}
                onClick={() => openChat.mutate({ projectId: p.projectId })}
              >
                <span className="truncate">{p.title}</span>
                <Badge tone="blue">Group</Badge>
              </button>
            ))}
          </div>
        )}
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-gray-800">People</h3>
          {contacts.data && people.length === 0 && (
            <p className="text-sm text-gray-600">Nobody found.</p>
          )}
          {people.map((p) => (
            <button
              key={p.userId}
              type="button"
              className="flex min-h-11 w-full items-center justify-between rounded-lg border border-gray-300 bg-white px-3 text-left text-sm"
              disabled={openChat.isPending}
              onClick={() => openChat.mutate({ userId: p.userId })}
            >
              <span className="truncate">{p.name}</span>
              {p.label && <span className="text-xs text-gray-600">{p.label}</span>}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-600">
          {base === '/owner'
            ? 'You can message every team member and client, and every project group.'
            : base === '/client'
              ? 'You can message the owner of Leaders Key.'
              : 'You can message people in your department, people who work on a project with you, your sub-admin and the owner.'}
        </p>
      </div>
    </Modal>
  );
}
