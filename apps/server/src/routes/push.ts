import { PushSubscribeBodySchema, PushUnsubscribeBodySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import { pushConfig, subscribePush, unsubscribePush } from '../services/push.service';

/**
 * Phone push notifications for the owner (PRD O-14), sub-admins (alerts of their departments,
 * Phase 13), from Phase 18 every employee (new chat messages) and, from Phase 19, clients (chat
 * and answered requests). Endpoints and keys are never
 * logged.
 */
export function registerPushRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const anyone = { config: { auth: ['OWNER', 'EMPLOYEE', 'CLIENT'] as const } };

  app.get('/api/v1/push/config', anyone, async () => {
    return { data: pushConfig(ctx) };
  });

  app.post('/api/v1/push/subscribe', anyone, async (request) => {
    const body = PushSubscribeBodySchema.parse(request.body);
    return { data: await subscribePush(ctx, currentUser(request).id, body) };
  });

  app.delete('/api/v1/push/subscribe', anyone, async (request) => {
    const body = PushUnsubscribeBodySchema.parse(request.body);
    return { data: await unsubscribePush(ctx, currentUser(request).id, body) };
  });
}
