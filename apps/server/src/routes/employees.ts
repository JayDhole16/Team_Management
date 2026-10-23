import { EmployeeListQuerySchema, EmployeePatchBodySchema, IdSchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../lib/errors';
import { currentUser } from '../plugins/auth';
import { listEmployeeDevices } from '../services/agent.service';
import type { ServiceContext } from '../services/context';
import { getProfilePhoto } from '../services/face-template.service';
import {
  deactivateEmployee,
  getEmployee,
  listEmployees,
  reactivateEmployee,
  updateEmployee,
} from '../services/employee.service';

const IdParams = z.object({ id: IdSchema });

export function registerEmployeeRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const owner = { config: { auth: ['OWNER'] as const } };

  app.get('/api/v1/employees', owner, async (request) => {
    const query = EmployeeListQuerySchema.parse(request.query);
    return { data: await listEmployees(ctx, query) };
  });

  app.get('/api/v1/employees/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await getEmployee(ctx, id) };
  });

  app.get('/api/v1/employees/:id/devices', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await listEmployeeDevices(ctx, id) };
  });

  /**
   * The one stored image (PRD Q13). Owner only, never cached by the browser, never logged
   * (the request log has no response bodies).
   */
  app.get('/api/v1/employees/:id/photo', owner, async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    const photo = await getProfilePhoto(ctx, id);
    if (!photo) throw notFound('No profile photo');
    return reply
      .header('content-type', 'image/jpeg')
      .header('cache-control', 'no-store, private')
      .header('x-content-type-options', 'nosniff')
      .send(photo);
  });

  app.patch('/api/v1/employees/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = EmployeePatchBodySchema.parse(request.body);
    return { data: await updateEmployee(ctx, currentUser(request).id, id, body) };
  });

  app.post('/api/v1/employees/:id/deactivate', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await deactivateEmployee(ctx, currentUser(request).id, id) };
  });

  app.post('/api/v1/employees/:id/reactivate', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await reactivateEmployee(ctx, currentUser(request).id, id) };
  });
}
