import {
  CHAT_MIN_CONSENT,
  CHAT_PAGE_SIZE,
  CLIENT_TERMS_HISTORY,
  CONSENT_HISTORY,
  chatPreview,
  consentAtLeast,
  type ChatContacts,
  type ChatMessagePage,
  type ChatSummary,
  type ChatUnread,
} from '@lk/shared';
import type { User } from '../generated/prisma/client';
import { istDateString } from '../lib/clock';
import { AppError, forbidden, notFound, rateLimited } from '../lib/errors';
import { isUniqueViolation, type Repos } from '../repositories';
import type { ChatPersonRow, ChatRow } from '../repositories/chat.repository';
import { directPair, directReadOnlyReason, mayDirect, type ChatPerson } from './chat-rules';
import type { ServiceContext } from './context';

// Phase 18: chat (decided with the user 2026-12-16). Message text is never logged, never on the
// event bus or a socket (ids only), never in a push (only the sender's name).

const chatNotAllowed = () =>
  new AppError(403, 'CHAT_NOT_ALLOWED', 'You cannot message this person.');
const consentNeeded = () =>
  new AppError(
    403,
    'CHAT_CONSENT_NEEDED',
    'Please read and accept the updated terms (they now cover chat) to use chat.',
  );

function toPerson(row: ChatPersonRow): ChatPerson {
  const dept = row.jobRole?.department && !row.jobRole.department.archivedAt;
  return {
    id: row.id,
    role: row.role,
    status: row.status,
    departmentId: dept ? (row.jobRole?.departmentId ?? null) : null,
    managedDepartmentIds: row.managedDepartments.map((m) => m.departmentId),
  };
}

function personLabel(row: ChatPersonRow): string | null {
  if (row.role === 'OWNER') return 'Owner';
  if (row.role === 'CLIENT') return row.companyName ? `Client · ${row.companyName}` : 'Client';
  if (row.managedDepartments.length > 0) return 'Sub-admin';
  return row.jobRole?.label ?? null;
}

/**
 * Employees may use chat only after accepting the terms that say the owner can read it; clients
 * after accepting the client terms (Phase 19, at registration).
 */
export async function chatConsentOk(repos: Repos, user: User): Promise<boolean> {
  if (user.role === 'OWNER') return true;
  const versions = await repos.consent.versionsOf(user.id);
  if (user.role === 'CLIENT') return versions.some((v) => CLIENT_CONSENT_VERSIONS.includes(v));
  return versions.some((v) => consentAtLeast(v, CHAT_MIN_CONSENT));
}

/** The consent versions that cover chat (v8 and later). */
const CHAT_CONSENT_VERSIONS: readonly string[] = (CONSENT_HISTORY as readonly string[]).slice(
  (CONSENT_HISTORY as readonly string[]).indexOf(CHAT_MIN_CONSENT),
);

const CLIENT_CONSENT_VERSIONS: readonly string[] = CLIENT_TERMS_HISTORY;

/** Of these people, those who may hear of chat messages: the owner, employees with v8, clients. */
async function withChatConsent(repos: Repos, ids: string[]): Promise<string[]> {
  const ok = await repos.consent.usersWithAnyOf(ids, [
    ...CHAT_CONSENT_VERSIONS,
    ...CLIENT_CONSENT_VERSIONS,
  ]);
  const owners = await Promise.all(ids.map((id) => repos.users.findById(id)));
  return ids.filter((id, i) => ok.has(id) || owners[i]?.role === 'OWNER');
}

async function requireConsent(repos: Repos, user: User): Promise<void> {
  if (!(await chatConsentOk(repos, user))) throw consentNeeded();
}

/** The projects whose group the user is in (the owner: all of them). */
async function memberProjectIds(repos: Repos, user: User): Promise<string[]> {
  if (user.role === 'OWNER') return (await repos.chats.allProjectTitles()).map((p) => p.id);
  return repos.chats.projectIdsOf(user.id);
}

/** The viewer's own projects, loaded once per request. */
type MyProjects = () => Promise<string[]>;
function myProjectsOf(repos: Repos, viewer: User): MyProjects {
  let cached: Promise<string[]> | null = null;
  return () => (cached ??= repos.chats.projectIdsOf(viewer.id));
}

async function shareProject(repos: Repos, mine: MyProjects, other: string): Promise<boolean> {
  const [pa, pb] = await Promise.all([mine(), repos.chats.projectIdsOf(other)]);
  const set = new Set(pa);
  return pb.some((id) => set.has(id));
}

interface Access {
  member: boolean;
  canRead: boolean;
  canSend: boolean;
  readOnlyReason: string | null;
}

/** What `viewer` may do in `chat`. */
async function accessTo(
  repos: Repos,
  viewer: User,
  chat: ChatRow,
  mine: MyProjects = myProjectsOf(repos, viewer),
): Promise<Access> {
  if (chat.kind === 'PROJECT') {
    const member =
      viewer.role === 'OWNER' ||
      (chat.projectId !== null && (await mine()).includes(chat.projectId));
    return { member, canRead: member, canSend: member, readOnlyReason: null };
  }
  const member = chat.userAId === viewer.id || chat.userBId === viewer.id;
  if (!member) {
    // The owner reads every chat (consent v8) but writes only in their own.
    const owner = viewer.role === 'OWNER';
    return {
      member: false,
      canRead: owner,
      canSend: false,
      readOnlyReason: owner ? 'Only the two people in this chat can write in it.' : null,
    };
  }
  const otherId = chat.userAId === viewer.id ? chat.userBId : chat.userAId;
  const people = await repos.chats.peopleByIds(otherId ? [viewer.id, otherId] : [viewer.id]);
  const byId = new Map(people.map((p) => [p.id, toPerson(p)]));
  const me = byId.get(viewer.id);
  const other = otherId ? (byId.get(otherId) ?? null) : null;
  const shared = other && me ? await shareProject(repos, mine, other.id) : false;
  const reason = me ? directReadOnlyReason(me, other, shared) : 'Not available.';
  return { member: true, canRead: true, canSend: reason === null, readOnlyReason: reason };
}

function summarize(
  chat: ChatRow,
  viewer: User,
  unread: number,
  access: Pick<Access, 'canSend' | 'readOnlyReason'>,
): ChatSummary {
  const last = chat.messages[0] ?? null;
  const base = {
    id: chat.id,
    kind: chat.kind,
    projectId: chat.projectId,
    lastMessageAt: chat.lastMessageAt?.toISOString() ?? null,
    lastMessagePreview: last ? chatPreview(last.body) : null,
    unread,
    canSend: access.canSend,
    readOnlyReason: access.readOnlyReason,
  };
  if (chat.kind === 'PROJECT') {
    return {
      ...base,
      title: chat.project?.title ?? 'Project',
      otherUserId: null,
      subtitle: 'Project group',
    };
  }
  const iAmA = chat.userAId === viewer.id;
  const iAmB = chat.userBId === viewer.id;
  if (iAmA || iAmB) {
    const other = iAmA ? chat.userB : chat.userA;
    return {
      ...base,
      title: other?.name ?? 'Someone',
      otherUserId: other?.id ?? null,
      subtitle: null,
    };
  }
  // The owner reading a chat between two others.
  return {
    ...base,
    title: chat.userB?.name ?? 'Someone',
    otherUserId: chat.userB?.id ?? null,
    subtitle: `with ${chat.userA?.name ?? 'someone'}`,
  };
}

/** GET /chats: the user's own chats (one-to-one and their projects' groups), newest first. */
export async function listChats(ctx: ServiceContext, viewer: User): Promise<ChatSummary[]> {
  const { repos } = ctx.data;
  await requireConsent(repos, viewer);
  const projectIds = await memberProjectIds(repos, viewer);
  const chats = await repos.chats.listFor(viewer.id, projectIds);
  const unread = await repos.chats.unreadCounts(
    viewer.id,
    chats.map((c) => c.id),
  );
  const mine = myProjectsOf(repos, viewer);
  return Promise.all(
    chats.map(async (chat) =>
      summarize(chat, viewer, unread.get(chat.id) ?? 0, await accessTo(repos, viewer, chat, mine)),
    ),
  );
}

/** GET /chats/all (owner only): every chat with a message, also those between employees. */
export async function listAllChats(ctx: ServiceContext, owner: User): Promise<ChatSummary[]> {
  if (owner.role !== 'OWNER') throw forbidden();
  const { repos } = ctx.data;
  const chats = await repos.chats.listAllWithMessages();
  const unread = await repos.chats.unreadCounts(
    owner.id,
    chats.map((c) => c.id),
  );
  return chats.map((chat) => {
    const own = chat.kind === 'PROJECT' || chat.userAId === owner.id || chat.userBId === owner.id;
    return summarize(
      chat,
      owner,
      own ? (unread.get(chat.id) ?? 0) : 0,
      own
        ? { canSend: true, readOnlyReason: null }
        : { canSend: false, readOnlyReason: 'Only the two people in this chat can write in it.' },
    );
  });
}

/** GET /chats/unread-count: messages from others in the user's own chats they have not read. */
export async function chatUnreadCount(ctx: ServiceContext, viewer: User): Promise<ChatUnread> {
  const { repos } = ctx.data;
  if (!(await chatConsentOk(repos, viewer))) return { count: 0 };
  const projectIds = await memberProjectIds(repos, viewer);
  const chats = await repos.chats.listFor(viewer.id, projectIds);
  const unread = await repos.chats.unreadCounts(
    viewer.id,
    chats.map((c) => c.id),
  );
  let count = 0;
  for (const n of unread.values()) count += n;
  return { count };
}

/** GET /chats/contacts: who the user may start a one-to-one chat with, and their project groups. */
export async function chatContacts(ctx: ServiceContext, viewer: User): Promise<ChatContacts> {
  const { repos } = ctx.data;
  await requireConsent(repos, viewer);
  const [rows, myProjects] = await Promise.all([
    repos.chats.people(),
    memberProjectIds(repos, viewer),
  ]);
  const me = rows.find((r) => r.id === viewer.id);
  if (!me) throw forbidden();
  const mates = new Set(
    viewer.role === 'OWNER' ? [] : await repos.chats.projectMemberIds(myProjects),
  );
  const mePerson = toPerson(me);
  const people = rows
    .filter((r) => mayDirect(mePerson, toPerson(r), mates.has(r.id)))
    .map((r) => ({ userId: r.id, name: r.name, label: personLabel(r) }));
  const projects = (await repos.chats.projectTitles(myProjects)).map((p) => ({
    projectId: p.id,
    title: p.title,
  }));
  return { people, projects };
}

/** POST /chats/direct: the one chat with this person (made the first time). */
export async function openDirectChat(
  ctx: ServiceContext,
  viewer: User,
  otherId: string,
): Promise<ChatSummary> {
  const { repos } = ctx.data;
  await requireConsent(repos, viewer);
  const [a, b] = directPair(viewer.id, otherId);
  let chat = await repos.chats.findDirect(a, b);
  if (!chat) {
    const people = await repos.chats.people([viewer.id, otherId]);
    const me = people.find((p) => p.id === viewer.id);
    const other = people.find((p) => p.id === otherId);
    // The same answer for an unknown person and one the rules do not allow.
    if (!me || !other) throw chatNotAllowed();
    const shared = await shareProject(repos, myProjectsOf(repos, viewer), otherId);
    if (!mayDirect(toPerson(me), toPerson(other), shared)) throw chatNotAllowed();
    try {
      chat = await repos.chats.createDirect(a, b, ctx.clock());
    } catch (err) {
      // Both opened it at the same moment.
      if (!isUniqueViolation(err)) throw err;
      chat = await repos.chats.findDirect(a, b);
      if (!chat) throw err;
    }
  }
  const access = await accessTo(repos, viewer, chat);
  if (!access.member) throw chatNotAllowed();
  const unread = await repos.chats.unreadCounts(viewer.id, [chat.id]);
  return summarize(chat, viewer, unread.get(chat.id) ?? 0, access);
}

/** POST /chats/project: the group chat of a project the user is in (made the first time). */
export async function openProjectChat(
  ctx: ServiceContext,
  viewer: User,
  projectId: string,
): Promise<ChatSummary> {
  const { repos } = ctx.data;
  await requireConsent(repos, viewer);
  const projects = await memberProjectIds(repos, viewer);
  if (!projects.includes(projectId)) throw notFound('Project');
  let chat = await repos.chats.findForProject(projectId);
  if (!chat) {
    try {
      chat = await repos.chats.createForProject(projectId, ctx.clock());
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      chat = await repos.chats.findForProject(projectId);
      if (!chat) throw err;
    }
  }
  const unread = await repos.chats.unreadCounts(viewer.id, [chat.id]);
  return summarize(chat, viewer, unread.get(chat.id) ?? 0, {
    canSend: true,
    readOnlyReason: null,
  });
}

/** A chat the viewer may read; the same 404 for one that does not exist and one they may not. */
async function readableChat(repos: Repos, viewer: User, chatId: string) {
  const chat = await repos.chats.findById(chatId);
  if (!chat) throw notFound('Chat');
  const access = await accessTo(repos, viewer, chat);
  if (!access.canRead) throw notFound('Chat');
  return { chat, access };
}

/** GET /chats/:id/messages: a page of messages, oldest first, and the chat itself. */
export async function chatMessages(
  ctx: ServiceContext,
  viewer: User,
  chatId: string,
  beforeId: string | null,
): Promise<ChatMessagePage> {
  const { repos } = ctx.data;
  await requireConsent(repos, viewer);
  const { chat, access } = await readableChat(repos, viewer, chatId);
  const before = beforeId ? await repos.chats.messageCursor(chat.id, beforeId) : null;
  if (beforeId && !before) throw notFound('Message');
  if (!access.member && chat.kind === 'DIRECT') await auditOwnerRead(ctx, viewer, chat.id);
  const rows = await repos.chats.listMessages(chat.id, before, CHAT_PAGE_SIZE + 1);
  const more = rows.length > CHAT_PAGE_SIZE;
  const page = rows.slice(0, CHAT_PAGE_SIZE);
  const unread = access.member ? await repos.chats.unreadCounts(viewer.id, [chat.id]) : new Map();
  return {
    chat: summarize(chat, viewer, unread.get(chat.id) ?? 0, access),
    messages: page
      .map((m) => ({
        id: m.id,
        senderId: m.senderId,
        senderName: m.sender.name,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
        mine: m.senderId === viewer.id,
      }))
      .reverse(),
    nextBefore: more ? (page.at(-1)?.id ?? null) : null,
  };
}

/** chatId -> the IST day of the last audit row, so one row per chat and day is enough. */
const ownerReads = new Map<string, string>();

/**
 * The owner opened a chat between two other people: an audit row (ids only, never text), at most
 * once per chat a day (India time). Consent v8 says the owner can read every chat; this is the
 * record that they did.
 */
async function auditOwnerRead(ctx: ServiceContext, owner: User, chatId: string): Promise<void> {
  const now = ctx.clock();
  const day = istDateString(now);
  const key = `${owner.id}:${chatId}`;
  if (ownerReads.get(key) === day) return;
  ownerReads.set(key, day);
  await ctx.data.repos.audit.record({
    actorUserId: owner.id,
    action: 'chat.read_by_owner',
    entity: 'chat',
    entityId: chatId,
    meta: { day },
    at: now,
  });
}

/** Who hears of a new message besides the owner (who hears of every chat): ids of the members. */
async function memberIdsOf(repos: Repos, chat: ChatRow): Promise<string[]> {
  if (chat.kind === 'DIRECT') {
    return [chat.userAId, chat.userBId].filter((id): id is string => id !== null);
  }
  return chat.projectId ? repos.chats.projectMemberIds([chat.projectId]) : [];
}

/** POST /chats/:id/messages. Rate-limited per person; the text is never logged. */
export async function sendChatMessage(
  ctx: ServiceContext,
  viewer: User,
  chatId: string,
  body: string,
): Promise<{ id: string; createdAt: string }> {
  const { repos } = ctx.data;
  await requireConsent(repos, viewer);
  const { chat, access } = await readableChat(repos, viewer, chatId);
  if (!access.canSend) {
    throw new AppError(
      403,
      'CHAT_READ_ONLY',
      access.readOnlyReason ?? 'You cannot write in this chat.',
    );
  }
  if (ctx.limiters.chat.isBlocked(viewer.id)) throw rateLimited();
  ctx.limiters.chat.recordFailure(viewer.id);
  const now = ctx.clock();
  const message = await ctx.data.transaction(async (tx) => {
    const created = await tx.chats.createMessage({
      chatId: chat.id,
      senderId: viewer.id,
      body,
      createdAt: now,
    });
    await tx.chats.touch(chat.id, now);
    // Writing means the sender has read the chat up to here.
    await tx.chats.markRead(chat.id, viewer.id, now);
    return created;
  });
  const allMembers = await memberIdsOf(repos, chat);
  // Nobody hears of a chat (socket or push) before accepting the terms that cover it.
  const memberIds = await withChatConsent(repos, allMembers);
  ctx.bus.emit('chat:message', {
    chatId: chat.id,
    senderId: viewer.id,
    senderName: viewer.name,
    projectTitle: chat.kind === 'PROJECT' ? (chat.project?.title ?? null) : null,
    memberIds,
    ownerIsMember:
      chat.kind === 'PROJECT' || viewer.role === 'OWNER' || (await anyOwner(repos, allMembers)),
    at: now.toISOString(),
  });
  return { id: message.id, createdAt: message.createdAt.toISOString() };
}

async function anyOwner(repos: Repos, ids: string[]): Promise<boolean> {
  for (const id of ids) {
    const u = await repos.users.findById(id);
    if (u?.role === 'OWNER') return true;
  }
  return false;
}

/** POST /chats/:id/read: the viewer has read the chat up to now (no-op for the owner reading others'). */
export async function markChatRead(
  ctx: ServiceContext,
  viewer: User,
  chatId: string,
): Promise<ChatUnread> {
  const { repos } = ctx.data;
  await requireConsent(repos, viewer);
  const { chat, access } = await readableChat(repos, viewer, chatId);
  if (access.member) await repos.chats.markRead(chat.id, viewer.id, ctx.clock());
  return chatUnreadCount(ctx, viewer);
}

/**
 * DELETE /chats/:id, owner only (2026-12-16, the user's decision: chats are kept until the owner
 * deletes them, e.g. when a client or an employee asks). Deletes the chat with every message and
 * read mark; cannot be undone. A project group is made again (empty) when someone opens it.
 * Only ids and the number of messages go to the audit row.
 */
export async function deleteChat(
  ctx: ServiceContext,
  owner: User,
  chatId: string,
): Promise<{ messagesDeleted: number }> {
  const chat = await ctx.data.repos.chats.findById(chatId);
  if (!chat) throw notFound('Chat');
  const memberIds = await memberIdsOf(ctx.data.repos, chat);
  const now = ctx.clock();
  const messagesDeleted = await ctx.data.transaction(async (tx) => {
    const count = await tx.chats.deleteChat(chat.id);
    await tx.audit.record({
      actorUserId: owner.id,
      action: 'chat.deleted',
      entity: 'chat',
      entityId: chat.id,
      meta: { kind: chat.kind, messagesDeleted: count },
      at: now,
    });
    return count;
  });
  ctx.bus.emit('chat:deleted', { chatId: chat.id, memberIds, at: now.toISOString() });
  return { messagesDeleted };
}
