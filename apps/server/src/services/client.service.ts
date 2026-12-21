import {
  clientProgress,
  requestLimitText,
  type Client,
  type ClientRequest,
  type ClientRequestLimit,
  type AcceptRequestBody,
  type DeclineRequestBody,
  type OwnerRequest,
  type OwnerRequestsQuery,
  type ProjectRequestBody,
} from '@lk/shared';
import { randomBytes } from 'node:crypto';
import type { User } from '../generated/prisma/client';
import { dbDateToString } from '../lib/clock';
import { hashPassword } from '../lib/passwords';
import { AppError, forbidden, notFound, rateLimited } from '../lib/errors';
import type { ClientRow, ProjectRequestRow } from '../repositories/client.repository';
import { signOutEverywhere } from './auth.service';
import type { ServiceContext } from './context';

// Phase 19: clients (decided with the user 2026-12-16). Only the owner handles clients and their
// requests; a client sees their own requests and, once accepted, the project's stage and
// percentage, never task titles or the people working on it. Request text is never logged.

const tooManyPending = (max: number) =>
  new AppError(409, 'TOO_MANY_PENDING_REQUESTS', requestLimitText(max));
const alreadyDecided = () =>
  new AppError(409, 'REQUEST_ALREADY_DECIDED', 'This request was already answered.');

const clientErased = () =>
  new AppError(
    409,
    'CLIENT_ERASED',
    "This client's data was erased. The account cannot come back.",
  );

function toClient(row: ClientRow): Client {
  return {
    id: row.id,
    name: row.name,
    companyName: row.companyName,
    // An erased account's placeholder address is not shown.
    email: row.erasedAt ? '' : row.email,
    phone: row.phone,
    status: row.status,
    erasedAt: row.erasedAt?.toISOString() ?? null,
    joinedAt: dbDateToString(row.joiningDate),
    pendingRequests: row.projectRequests.filter((r) => r.status === 'PENDING').length,
    requests: row.projectRequests.length,
  };
}

function toOwnerRequest(row: ProjectRequestRow): OwnerRequest {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    declineReason: row.declineReason,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    client: { id: row.client.id, name: row.client.name, companyName: row.client.companyName },
    projectId: row.projectId,
  };
}

function requireClient(user: User): void {
  if (user.role !== 'CLIENT') throw forbidden();
}

/** Owner: every client account. */
export async function listClients(ctx: ServiceContext): Promise<Client[]> {
  return (await ctx.data.repos.clients.listClients()).map(toClient);
}

/**
 * Owner: closes a client account. The client is signed out everywhere and their phone stops
 * getting notifications; their requests and chats stay (the owner can still read them).
 */
export async function deactivateClient(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<Client> {
  const now = ctx.clock();
  const changed = await ctx.data.transaction(async (repos) => {
    await repos.users.lockRow(id);
    const before = await repos.clients.findClient(id);
    if (!before) throw notFound('Client');
    if (before.status === 'DEACTIVATED') return false;
    await repos.users.update(id, { status: 'DEACTIVATED', deactivatedAt: now });
    await signOutEverywhere(repos, id, now);
    await repos.accessCodes.revokeOpenForUser(id);
    const pushSubscriptionsRemoved = await repos.pushSubscriptions.deleteAllForUser(id);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'client.deactivated',
      entity: 'user',
      entityId: id,
      meta: { pushSubscriptionsRemoved },
      at: now,
    });
    return true;
  });
  // After the commit: close their sockets.
  if (changed) ctx.bus.emit('user:signed-out', { userId: id });
  const after = await ctx.data.repos.clients.findClient(id);
  if (!after) throw notFound('Client');
  return toClient(after);
}

/**
 * Owner (2026-12-16, the user's decision): erases a removed client's personal data on the
 * client's request: name, email, phone, company and password are overwritten, and their project
 * requests and one-to-one chats (with every message) are deleted. Projects made from accepted
 * requests stay. Cannot be undone; an erased account cannot be brought back. Repeating it is a
 * no-op. Only ids go to the audit row.
 */
export async function eraseClient(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<Client> {
  const now = ctx.clock();
  // An unusable password (nobody knows it), hashed before the transaction (it is slow).
  const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
  const erased = await ctx.data.transaction(async (repos) => {
    await repos.users.lockRow(id);
    const before = await repos.clients.findClient(id);
    if (!before) throw notFound('Client');
    if (before.erasedAt) return null;
    if (before.status !== 'DEACTIVATED') {
      throw new AppError(
        409,
        'CLIENT_NOT_REMOVED',
        'Remove the client first: their data can be erased only after the account is closed.',
      );
    }
    const chatIds = await repos.chats.directChatIdsOf(id);
    let messagesDeleted = 0;
    for (const chatId of chatIds) messagesDeleted += await repos.chats.deleteChat(chatId);
    const { requestsDeleted } = await repos.clients.erasePersonalData(id, {
      passwordHash,
      at: now,
    });
    // Nothing stays signed in or subscribed (Remove did this already; repeated to be sure).
    await signOutEverywhere(repos, id, now);
    await repos.accessCodes.revokeOpenForUser(id);
    await repos.pushSubscriptions.deleteAllForUser(id);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'client.erased',
      entity: 'user',
      entityId: id,
      meta: { requestsDeleted, chatsDeleted: chatIds.length, messagesDeleted },
      at: now,
    });
    return { chatIds };
  });
  if (erased) {
    for (const chatId of erased.chatIds) {
      ctx.bus.emit('chat:deleted', { chatId, memberIds: [id], at: now.toISOString() });
    }
    ctx.bus.emit('user:signed-out', { userId: id });
  }
  const after = await ctx.data.repos.clients.findClient(id);
  if (!after) throw notFound('Client');
  return toClient(after);
}

/** Owner: the client can log in again. */
export async function reactivateClient(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<Client> {
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    await repos.users.lockRow(id);
    const before = await repos.clients.findClient(id);
    if (!before) throw notFound('Client');
    if (before.status === 'ACTIVE') return;
    if (before.erasedAt) throw clientErased();
    await repos.users.update(id, { status: 'ACTIVE', deactivatedAt: null });
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'client.reactivated',
      entity: 'user',
      entityId: id,
      at: now,
    });
  });
  const after = await ctx.data.repos.clients.findClient(id);
  if (!after) throw notFound('Client');
  return toClient(after);
}

/** Client: sends a project request to the owner. Rate-limited, with a limit on how many wait. */
export async function createRequest(
  ctx: ServiceContext,
  client: User,
  body: ProjectRequestBody,
): Promise<ClientRequest> {
  requireClient(client);
  if (ctx.limiters.projectRequests.isBlocked(client.id)) throw rateLimited();
  const max = ctx.env.CLIENT_PENDING_REQUESTS_MAX;
  const now = ctx.clock();
  const row = await ctx.data.transaction(async (repos) => {
    // Two requests at the same moment cannot both pass the limit.
    await repos.clients.lockClient(client.id);
    if ((await repos.clients.countPending(client.id)) >= max) {
      throw tooManyPending(max);
    }
    const created = await repos.clients.createRequest({
      clientId: client.id,
      title: body.title,
      description: body.description,
      createdAt: now,
    });
    await repos.audit.record({
      actorUserId: client.id,
      action: 'project_request.created',
      entity: 'project_request',
      entityId: created.id,
      at: now,
    });
    return created;
  });
  ctx.limiters.projectRequests.recordFailure(client.id);
  ctx.bus.emit('request:new', {
    requestId: row.id,
    clientName: client.name,
    at: now.toISOString(),
  });
  return (await withProgress(ctx, [row]))[0] as ClientRequest;
}

/** The client's view of requests: accepted ones carry the project's stage and percentage. */
async function withProgress(
  ctx: ServiceContext,
  rows: ProjectRequestRow[],
): Promise<ClientRequest[]> {
  const projectIds = rows.flatMap((r) => (r.projectId ? [r.projectId] : []));
  const tasks = projectIds.length ? await ctx.data.repos.tasks.statusesForProjects(projectIds) : [];
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    status: r.status,
    declineReason: r.declineReason,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    progress: r.projectId
      ? clientProgress(tasks.filter((t) => t.projectId === r.projectId).map((t) => t.status))
      : null,
  }));
}

/** Client: their own requests, newest first. */
export async function listMyRequests(ctx: ServiceContext, client: User): Promise<ClientRequest[]> {
  requireClient(client);
  return withProgress(ctx, await ctx.data.repos.clients.listForClient(client.id));
}

/** Client: how many of their requests wait and how many may, so the page says it up front. */
export async function requestLimit(ctx: ServiceContext, client: User): Promise<ClientRequestLimit> {
  requireClient(client);
  return {
    waiting: await ctx.data.repos.clients.countPending(client.id),
    max: ctx.env.CLIENT_PENDING_REQUESTS_MAX,
  };
}

/** Owner: requests, waiting ones first. */
export async function listOwnerRequests(
  ctx: ServiceContext,
  query: OwnerRequestsQuery,
): Promise<OwnerRequest[]> {
  return (await ctx.data.repos.clients.listForOwner(query)).map(toOwnerRequest);
}

/** Owner: requests waiting for an answer (the menu badge). */
export async function pendingRequestCount(ctx: ServiceContext): Promise<{ count: number }> {
  return { count: await ctx.data.repos.clients.countPending() };
}

async function pendingRequestOf(ctx: ServiceContext, id: string): Promise<ProjectRequestRow> {
  const row = await ctx.data.repos.clients.findRequest(id);
  if (!row) throw notFound('Request');
  if (row.status !== 'PENDING') throw alreadyDecided();
  return row;
}

/**
 * Owner: accepts a request. A project is made from it in the same transaction with the name and
 * summary the owner wrote for the team (no tasks yet; the owner adds them). The client's own text
 * is never copied into the project: employees on the project would see it, and the client terms
 * say only the owner reads it (Phase 19 review).
 */
export async function acceptRequest(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: AcceptRequestBody,
): Promise<OwnerRequest> {
  const request = await pendingRequestOf(ctx, id);
  const now = ctx.clock();
  const projectId = await ctx.data.transaction(async (repos) => {
    const project = await repos.projects.create({
      title: body.title,
      briefOriginal: null,
      summaryTechnical: body.summary,
      createdById: ownerId,
      managerId: null,
      createdAt: now,
    });
    const won = await repos.clients.decide(id, {
      status: 'ACCEPTED',
      projectId: project.id,
      decidedById: ownerId,
      decidedAt: now,
    });
    // Answered meanwhile (another tab): the project made above is rolled back with this throw.
    if (won !== 1) throw alreadyDecided();
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'project_request.accepted',
      entity: 'project_request',
      entityId: id,
      meta: { projectId: project.id },
      at: now,
    });
    return project.id;
  });
  ctx.bus.emit('work:changed', { taskId: null, projectId, userIds: [], at: now.toISOString() });
  ctx.bus.emit('request:changed', {
    requestId: id,
    clientId: request.clientId,
    status: 'ACCEPTED',
    at: now.toISOString(),
  });
  const after = await ctx.data.repos.clients.findRequest(id);
  if (!after) throw notFound('Request');
  return toOwnerRequest(after);
}

/** Owner: declines a request, with an optional reason the client sees. */
export async function declineRequest(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: DeclineRequestBody,
): Promise<OwnerRequest> {
  const request = await pendingRequestOf(ctx, id);
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    const won = await repos.clients.decide(id, {
      status: 'DECLINED',
      declineReason: body.reason ?? null,
      decidedById: ownerId,
      decidedAt: now,
    });
    if (won !== 1) throw alreadyDecided();
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'project_request.declined',
      entity: 'project_request',
      entityId: id,
      meta: { withReason: body.reason !== undefined },
      at: now,
    });
  });
  ctx.bus.emit('request:changed', {
    requestId: id,
    clientId: request.clientId,
    status: 'DECLINED',
    at: now.toISOString(),
  });
  const after = await ctx.data.repos.clients.findRequest(id);
  if (!after) throw notFound('Request');
  return toOwnerRequest(after);
}
