import { CreateJobRoleBodySchema, IdSchema, PatchJobRoleBodySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import { updateJobRole } from '../services/department.service';
import { createJobRole, listJobRoles } from '../services/job-role.service';

const IdParams = z.object({ id: IdSchema });

export function registerJobRoleRoutes(app: FastifyInstance, ctx: ServiceContext) {
  app.get('/api/v1/job-roles', { config: { auth: ['OWNER', 'EMPLOYEE'] } }, async () => {
    return { data: await listJobRoles(ctx) };
  });

  app.post('/api/v1/job-roles', { config: { auth: ['OWNER'] } }, async (request, reply) => {
    const body = CreateJobRoleBodySchema.parse(request.body);
    return reply.code(201).send({ data: await createJobRole(ctx, currentUser(request).id, body) });
  });

  // Phase 13: rename a role or move it to another department.
  app.patch('/api/v1/job-roles/:id', { config: { auth: ['OWNER'] } }, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = PatchJobRoleBodySchema.parse(request.body);
    return { data: await updateJobRole(ctx, currentUser(request).id, id, body) };
  });
}
