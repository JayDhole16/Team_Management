import { CompletionQuerySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { currentUser } from '../plugins/auth';
import { getCompletion } from '../services/completion.service';
import type { ServiceContext } from '../services/context';

/**
 * Phase 14, the Completion page. Every signed-in user; the service decides the scope (owner:
 * everything, sub-admin: their departments and projects, employee: their own tasks), like the
 * hours report does. Not a `'MANAGER'` route, because a plain employee may call it too.
 */
export function registerCompletionRoutes(app: FastifyInstance, ctx: ServiceContext) {
  app.get('/api/v1/completion', { config: { auth: ['OWNER', 'EMPLOYEE'] } }, async (request) => {
    const query = CompletionQuerySchema.parse(request.query);
    return { data: await getCompletion(ctx, currentUser(request), query) };
  });
}
