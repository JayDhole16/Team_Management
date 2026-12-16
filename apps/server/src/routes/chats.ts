import {
  ChatDirectBodySchema,
  ChatMessagesQuerySchema,
  ChatProjectBodySchema,
  ChatSendBodySchema,
  IdSchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import {
  chatContacts,
  chatMessages,
  chatUnreadCount,
  deleteChat,
  listAllChats,
  listChats,
  markChatRead,
  openDirectChat,
  openProjectChat,
  sendChatMessage,
} from '../services/chat.service';
import type { ServiceContext } from '../services/context';

const IdParams = z.object({ id: IdSchema });

/**
 * Phase 18: chat for the owner and employees (sub-admins are employees); Phase 19: clients. Who may chat with whom
 * is checked in services/chat.service.ts. Message text is never logged.
 */
export function registerChatRoutes(app: FastifyInstance, ctx: ServiceContext) {
  // Phase 19: clients too (the rules let them chat only with the owner).
  const anyone = { config: { auth: ['OWNER', 'EMPLOYEE', 'CLIENT'] as const } };
  const owner = { config: { auth: ['OWNER'] as const } };

  app.get('/api/v1/chats', anyone, async (request) => ({
    data: await listChats(ctx, currentUser(request)),
  }));

  app.get('/api/v1/chats/all', owner, async (request) => ({
    data: await listAllChats(ctx, currentUser(request)),
  }));

  // 2026-12-16: the owner deletes a chat and all its messages (kept until then).
  app.delete('/api/v1/chats/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await deleteChat(ctx, currentUser(request), id) };
  });

  app.get('/api/v1/chats/unread-count', anyone, async (request) => ({
    data: await chatUnreadCount(ctx, currentUser(request)),
  }));

  app.get('/api/v1/chats/contacts', anyone, async (request) => ({
    data: await chatContacts(ctx, currentUser(request)),
  }));

  app.post('/api/v1/chats/direct', anyone, async (request) => {
    const body = ChatDirectBodySchema.parse(request.body);
    return { data: await openDirectChat(ctx, currentUser(request), body.userId) };
  });

  app.post('/api/v1/chats/project', anyone, async (request) => {
    const body = ChatProjectBodySchema.parse(request.body);
    return { data: await openProjectChat(ctx, currentUser(request), body.projectId) };
  });

  app.get('/api/v1/chats/:id/messages', anyone, async (request) => {
    const { id } = IdParams.parse(request.params);
    const query = ChatMessagesQuerySchema.parse(request.query);
    return { data: await chatMessages(ctx, currentUser(request), id, query.before ?? null) };
  });

  app.post('/api/v1/chats/:id/messages', anyone, async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    const body = ChatSendBodySchema.parse(request.body);
    return reply
      .code(201)
      .send({ data: await sendChatMessage(ctx, currentUser(request), id, body.body) });
  });

  app.post('/api/v1/chats/:id/read', anyone, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await markChatRead(ctx, currentUser(request), id) };
  });
}
