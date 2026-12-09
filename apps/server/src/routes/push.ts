import { PushSubscribeBodySchema, PushUnsubscribeBodySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import { pushConfig, subscribePush, unsubscribePush } from '../services/push.service';

/**
 * Phone push notifications for the owner (PRD O-14) and, from Phase 13, sub-admins (alerts of
 * their departments). Endpoints and keys are never logged.
 */
export function registerPushRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const ownerOrSubAdmin = { config: { auth: ['OWNER', 'MANAGER'] as const } };
  // Any employee may remove their own subscription (a former sub-admin too).
  const anyone = { config: { auth: ['OWNER', 'EMPLOYEE'] as const } };

  app.get('/api/v1/push/config', ownerOrSubAdmin, async () => {
    return { data: pushConfig(ctx) };
  });

  app.post('/api/v1/push/subscribe', ownerOrSubAdmin, async (request) => {
    const body = PushSubscribeBodySchema.parse(request.body);
    return { data: await subscribePush(ctx, currentUser(request).id, body) };
  });

  app.delete('/api/v1/push/subscribe', anyone, async (request) => {
    const body = PushUnsubscribeBodySchema.parse(request.body);
    return { data: await unsubscribePush(ctx, currentUser(request).id, body) };
  });
}
