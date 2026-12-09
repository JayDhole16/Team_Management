import { CreateDepartmentBodySchema, IdSchema, PatchDepartmentBodySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  createDepartment,
  listDepartments,
  updateDepartment,
} from '../services/department.service';

const IdParams = z.object({ id: IdSchema });

/** Phase 13: the owner's Departments page. */
export function registerDepartmentRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const owner = { config: { auth: ['OWNER'] as const } };

  app.get('/api/v1/departments', owner, async () => {
    return { data: await listDepartments(ctx) };
  });

  app.post('/api/v1/departments', owner, async (request, reply) => {
    const body = CreateDepartmentBodySchema.parse(request.body);
    return reply
      .code(201)
      .send({ data: await createDepartment(ctx, currentUser(request).id, body) });
  });

  app.patch('/api/v1/departments/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = PatchDepartmentBodySchema.parse(request.body);
    return { data: await updateDepartment(ctx, currentUser(request).id, id, body) };
  });
}
