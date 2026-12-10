import { BreakRequestBodySchema, IdSchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  cancelBreakRequest,
  decideBreakRequest,
  requestExtraBreak,
  workdayState,
} from '../services/workday.service';

const IdParams = z.object({ id: IdSchema });
/** Approve and reject take no input (the web sends `{}`). */
const NoBody = z.object({}).strict().optional();

/** Phase 16: the employee's working day, extra-break requests and the owner's answer. */
export function registerWorkdayRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const employee = { config: { auth: ['EMPLOYEE'] as const } };
  // The desktop agent asks for (and cancels) an extra break too, with its device token. It
  // reads the day itself from its config and heartbeat answers, not from GET /me/workday.
  const employeeOrAgent = { config: { auth: ['EMPLOYEE'] as const, device: true } };
  const owner = { config: { auth: ['OWNER'] as const } };

  app.get('/api/v1/me/workday', employee, async (request) => {
    return { data: await workdayState(ctx, currentUser(request)) };
  });

  app.post('/api/v1/me/break-requests', employeeOrAgent, async (request, reply) => {
    const body = BreakRequestBodySchema.parse(request.body);
    const data = await requestExtraBreak(ctx, currentUser(request), body);
    return reply.code(201).send({ data });
  });

  app.delete('/api/v1/me/break-requests/:id', employeeOrAgent, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await cancelBreakRequest(ctx, currentUser(request).id, id) };
  });

  // Only the owner answers (decided with the user 2026-12-10), never a sub-admin.
  app.post('/api/v1/break-requests/:id/approve', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    NoBody.parse(request.body);
    return { data: await decideBreakRequest(ctx, currentUser(request).id, id, true) };
  });

  app.post('/api/v1/break-requests/:id/reject', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    NoBody.parse(request.body);
    return { data: await decideBreakRequest(ctx, currentUser(request).id, id, false) };
  });
}
