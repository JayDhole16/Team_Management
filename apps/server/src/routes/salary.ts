import {
  EmployeeSalaryBodySchema,
  IdSchema,
  MonthSchema,
  PayLineBodySchema,
  PaySettingsBodySchema,
} from '@lk/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  addPayLine,
  deleteDraftSlip,
  getEmployeeSalary,
  getPaySettings,
  getSlip,
  listEmployeeSlips,
  makeDrafts,
  mySalary,
  mySalaryPdf,
  mySalarySlip,
  payMonthOverview,
  publishMonth,
  publishSlip,
  recalculateMonth,
  recalculateSlip,
  removePayLine,
  setEmployeeSalary,
  setPaySettings,
  slipPdf,
  unlockSlip,
} from '../services/salary.service';

const IdParams = z.object({ id: IdSchema });
const MonthParams = z.object({ month: MonthSchema });
const LineParams = z.object({ id: IdSchema, lineId: IdSchema });

/** The PDF download: never cached, always a file (not shown inline). */
function sendPdf(reply: FastifyReply, pdf: { bytes: Uint8Array; fileName: string }) {
  return reply
    .header('content-type', 'application/pdf')
    .header('content-disposition', `attachment; filename="${pdf.fileName}"`)
    .header('cache-control', 'no-store, private')
    .header('x-content-type-options', 'nosniff')
    .send(Buffer.from(pdf.bytes));
}

/**
 * Phase 17: salary slips and freelancer statements. Everything is owner only (sub-admins never
 * see salaries), except an employee's own published slips under /me.
 */
export function registerSalaryRoutes(app: FastifyInstance, ctx: ServiceContext) {
  // Salary answers (JSON too) are never kept in a browser or proxy cache.
  const onSend = async (_request: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    reply.header('cache-control', 'no-store, private');
    return payload;
  };
  const owner = { config: { auth: ['OWNER'] as const }, onSend };
  const employee = { config: { auth: ['EMPLOYEE'] as const }, onSend };

  app.get('/api/v1/salary/settings', owner, async () => ({ data: await getPaySettings(ctx) }));

  app.put('/api/v1/salary/settings', owner, async (request) => {
    const body = PaySettingsBodySchema.parse(request.body);
    return { data: await setPaySettings(ctx, currentUser(request).id, body) };
  });

  app.get('/api/v1/employees/:id/salary', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await getEmployeeSalary(ctx, id) };
  });

  app.put('/api/v1/employees/:id/salary', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = EmployeeSalaryBodySchema.parse(request.body);
    return { data: await setEmployeeSalary(ctx, currentUser(request).id, id, body) };
  });

  app.get('/api/v1/employees/:id/salary-slips', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await listEmployeeSlips(ctx, id) };
  });

  app.get('/api/v1/salary/months/:month', owner, async (request) => {
    const { month } = MonthParams.parse(request.params);
    return { data: await payMonthOverview(ctx, month) };
  });

  app.post('/api/v1/salary/months/:month/drafts', owner, async (request) => {
    const { month } = MonthParams.parse(request.params);
    return { data: await makeDrafts(ctx, currentUser(request).id, month) };
  });

  app.post('/api/v1/salary/months/:month/recalculate', owner, async (request) => {
    const { month } = MonthParams.parse(request.params);
    return { data: await recalculateMonth(ctx, currentUser(request).id, month) };
  });

  app.post('/api/v1/salary/months/:month/publish', owner, async (request) => {
    const { month } = MonthParams.parse(request.params);
    return { data: await publishMonth(ctx, currentUser(request).id, month) };
  });

  app.get('/api/v1/salary/slips/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await getSlip(ctx, id) };
  });

  app.delete('/api/v1/salary/slips/:id', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await deleteDraftSlip(ctx, currentUser(request).id, id) };
  });

  app.post('/api/v1/salary/slips/:id/recalculate', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await recalculateSlip(ctx, currentUser(request).id, id) };
  });

  app.post('/api/v1/salary/slips/:id/publish', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await publishSlip(ctx, currentUser(request).id, id) };
  });

  app.post('/api/v1/salary/slips/:id/unlock', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await unlockSlip(ctx, currentUser(request).id, id) };
  });

  app.post('/api/v1/salary/slips/:id/lines', owner, async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    const body = PayLineBodySchema.parse(request.body);
    return reply.code(201).send({ data: await addPayLine(ctx, currentUser(request).id, id, body) });
  });

  app.delete('/api/v1/salary/slips/:id/lines/:lineId', owner, async (request) => {
    const { id, lineId } = LineParams.parse(request.params);
    return { data: await removePayLine(ctx, currentUser(request).id, id, lineId) };
  });

  app.get('/api/v1/salary/slips/:id/pdf', owner, async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    return sendPdf(reply, await slipPdf(ctx, id));
  });

  app.get('/api/v1/me/salary-slips', employee, async (request) => ({
    data: await mySalary(ctx, currentUser(request)),
  }));

  app.get('/api/v1/me/salary-slips/:id', employee, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await mySalarySlip(ctx, currentUser(request), id) };
  });

  app.get('/api/v1/me/salary-slips/:id/pdf', employee, async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    return sendPdf(reply, await mySalaryPdf(ctx, currentUser(request), id));
  });
}
