import { SearchQuerySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import type { ServiceContext } from '../services/context';
import { search } from '../services/search.service';

/** The owner's search box in the top bar (2026-12-23). Owner only. */
export function registerSearchRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const owner = { config: { auth: ['OWNER'] as const } };

  app.get('/api/v1/search', owner, async (request) => {
    const { q } = SearchQuerySchema.parse(request.query);
    return { data: await search(ctx, q) };
  });
}
