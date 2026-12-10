import {
  DateOnlySchema,
  HolidayBodySchema,
  HolidayRenameBodySchema,
  IdSchema,
  PaidLeaveRangeBodySchema,
  YearQuerySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import {
  addHoliday,
  addPaidLeave,
  listHolidays,
  listPaidLeave,
  removeHoliday,
  removePaidLeave,
  renameHoliday,
} from '../services/calendar.service';
import type { ServiceContext } from '../services/context';

const IdParams = z.object({ id: IdSchema });
const LeaveDayParams = z.object({ id: IdSchema, day: DateOnlySchema });

/** Phase 16: company holidays and paid leave per employee. Owner only. */
export function registerHolidayRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const owner = { config: { auth: ['OWNER'] as const } };

  app.get('/api/v1/holidays', owner, async (request) => {
    const { year } = YearQuerySchema.parse(request.query);
    return { data: await listHolidays(ctx, year) };
  });

  app.post('/api/v1/holidays', owner, async (request, reply) => {
    const body = HolidayBodySchema.parse(request.body);
    const data = await addHoliday(ctx, currentUser(request).id, body);
    return reply.code(201).send({ data });
  });

  app.patch('/api/v1/holidays/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = HolidayRenameBodySchema.parse(request.body);
    return { data: await renameHoliday(ctx, currentUser(request).id, id, body) };
  });

  app.delete('/api/v1/holidays/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await removeHoliday(ctx, currentUser(request).id, id) };
  });

  app.get('/api/v1/employees/:id/paid-leave', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const { year } = YearQuerySchema.parse(request.query);
    return { data: await listPaidLeave(ctx, id, year) };
  });

  app.post('/api/v1/employees/:id/paid-leave', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = PaidLeaveRangeBodySchema.parse(request.body);
    return { data: await addPaidLeave(ctx, currentUser(request).id, id, body) };
  });

  app.delete('/api/v1/employees/:id/paid-leave/:day', owner, async (request) => {
    const { id, day } = LeaveDayParams.parse(request.params);
    return { data: await removePaidLeave(ctx, currentUser(request).id, id, day) };
  });
}
