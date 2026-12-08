import {
  BlockedAttemptQuerySchema,
  CreateAllowlistEntryBodySchema,
  IdSchema,
  PatchAllowlistEntryBodySchema,
  RestrictionPatchBodySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  createAllowlistEntry,
  deleteAllowlistEntry,
  getRestrictionSettings,
  listBlockedAttempts,
  setRestrictionMode,
  updateAllowlistEntry,
} from '../services/restriction.service';

const IdParams = z.object({ id: IdSchema });

/** Owner: restricted mode for company MacBooks and own laptops ("Access rules" page, PRD O-9). */
export function registerRestrictionRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const owner = { config: { auth: ['OWNER'] as const } };

  app.get('/api/v1/restriction', owner, async () => {
    return { data: await getRestrictionSettings(ctx) };
  });

  app.patch('/api/v1/restriction', owner, async (request) => {
    const body = RestrictionPatchBodySchema.parse(request.body);
    return { data: await setRestrictionMode(ctx, currentUser(request).id, body) };
  });

  app.post('/api/v1/allowlist', owner, async (request, reply) => {
    const body = CreateAllowlistEntryBodySchema.parse(request.body);
    return reply
      .code(201)
      .send({ data: await createAllowlistEntry(ctx, currentUser(request).id, body) });
  });

  app.patch('/api/v1/allowlist/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = PatchAllowlistEntryBodySchema.parse(request.body);
    return { data: await updateAllowlistEntry(ctx, currentUser(request).id, id, body) };
  });

  app.delete('/api/v1/allowlist/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await deleteAllowlistEntry(ctx, currentUser(request).id, id) };
  });

  app.get('/api/v1/blocked-attempts', owner, async (request) => {
    const query = BlockedAttemptQuerySchema.parse(request.query);
    return { data: await listBlockedAttempts(ctx, query) };
  });
}
