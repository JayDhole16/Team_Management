import {
  ClientInviteBodySchema,
  AcceptRequestBodySchema,
  DeclineRequestBodySchema,
  EraseClientBodySchema,
  IdSchema,
  OwnerRequestsQuerySchema,
  ProjectRequestBodySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import { issueClientInvite } from '../services/access-code.service';
import {
  acceptRequest,
  createRequest,
  deactivateClient,
  eraseClient,
  declineRequest,
  listClients,
  listMyRequests,
  listOwnerRequests,
  pendingRequestCount,
  reactivateClient,
  requestLimit,
} from '../services/client.service';
import type { ServiceContext } from '../services/context';

const IdParams = z.object({ id: IdSchema });

/**
 * Phase 19: clients. Owner only (sub-admins and employees 403): the client code, the client list
 * and the project requests. Clients only: their own requests.
 */
export function registerClientRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const owner = { config: { auth: ['OWNER'] as const } };
  const client = { config: { auth: ['CLIENT'] as const } };

  app.post('/api/v1/codes/client-invite', owner, async (request, reply) => {
    const body = ClientInviteBodySchema.parse(request.body ?? {});
    return reply
      .code(201)
      .send({ data: await issueClientInvite(ctx, currentUser(request).id, body) });
  });

  app.get('/api/v1/clients', owner, async () => ({ data: await listClients(ctx) }));

  app.post('/api/v1/clients/:id/deactivate', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await deactivateClient(ctx, currentUser(request).id, id) };
  });

  app.post('/api/v1/clients/:id/reactivate', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await reactivateClient(ctx, currentUser(request).id, id) };
  });

  app.get('/api/v1/project-requests', owner, async (request) => {
    const query = OwnerRequestsQuerySchema.parse(request.query);
    return { data: await listOwnerRequests(ctx, query) };
  });

  app.get('/api/v1/project-requests/pending-count', owner, async () => ({
    data: await pendingRequestCount(ctx),
  }));

  // 2026-12-16: erase a removed client's personal data on request (cannot be undone).
  app.post('/api/v1/clients/:id/erase', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    EraseClientBodySchema.parse(request.body);
    return { data: await eraseClient(ctx, currentUser(request).id, id) };
  });

  app.post('/api/v1/project-requests/:id/accept', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = AcceptRequestBodySchema.parse(request.body);
    return { data: await acceptRequest(ctx, currentUser(request).id, id, body) };
  });

  app.post('/api/v1/project-requests/:id/decline', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = DeclineRequestBodySchema.parse(request.body ?? {});
    return { data: await declineRequest(ctx, currentUser(request).id, id, body) };
  });

  app.get('/api/v1/client/requests', client, async (request) => ({
    data: await listMyRequests(ctx, currentUser(request)),
  }));

  app.get('/api/v1/client/requests/limit', client, async (request) => ({
    data: await requestLimit(ctx, currentUser(request)),
  }));

  app.post('/api/v1/client/requests', client, async (request, reply) => {
    const body = ProjectRequestBodySchema.parse(request.body);
    return reply.code(201).send({ data: await createRequest(ctx, currentUser(request), body) });
  });
}
