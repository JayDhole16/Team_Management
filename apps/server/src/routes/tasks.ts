import {
  AssignBodySchema,
  DirectTaskBodySchema,
  IdSchema,
  TaskListQuerySchema,
  TaskPatchBodySchema,
  TaskPriceBodySchema,
  TaskStatusBodySchema,
  WorkingOnBodySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser, currentWorkViewer } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  assignTask,
  createDirectTask,
  deleteTask,
  listMyTasks,
  listTasks,
  setTaskPrice,
  setTaskStatus,
  updateTask,
} from '../services/task.service';
import { getWorkingOn, setWorkingOn } from '../services/task-time.service';

const IdParams = z.object({ id: IdSchema });

/**
 * The owner manages every task; a sub-admin (Phase 14) the tasks in their scope, sending only
 * to themselves and employees of their departments (checked in the service). Only the
 * assignee changes a task's status.
 */
export function registerTaskRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const ownerOrSubAdmin = { config: { auth: ['OWNER', 'MANAGER'] as const } };
  const employee = { config: { auth: ['EMPLOYEE'] as const } };
  const owner = { config: { auth: ['OWNER'] as const } };
  // Phase 15: "Working on" from the website and from the desktop agent (device token).
  const employeeOrAgent = { config: { auth: ['EMPLOYEE'] as const, device: true } };

  // Task board (O-4); `assigneeId` gives one employee's tasks.
  app.get('/api/v1/tasks', ownerOrSubAdmin, async (request) => {
    const query = TaskListQuerySchema.parse(request.query);
    return { data: await listTasks(ctx, currentWorkViewer(request), query) };
  });

  app.get('/api/v1/tasks/mine', employee, async (request) => {
    return { data: await listMyTasks(ctx, currentUser(request).id) };
  });

  app.post('/api/v1/tasks/direct', ownerOrSubAdmin, async (request, reply) => {
    const body = DirectTaskBodySchema.parse(request.body);
    return reply
      .code(201)
      .send({ data: await createDirectTask(ctx, currentWorkViewer(request), body) });
  });

  app.patch('/api/v1/tasks/:id', ownerOrSubAdmin, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = TaskPatchBodySchema.parse(request.body);
    return { data: await updateTask(ctx, currentWorkViewer(request), id, body) };
  });

  app.delete('/api/v1/tasks/:id', ownerOrSubAdmin, async (request) => {
    const { id } = IdParams.parse(request.params);
    await deleteTask(ctx, currentWorkViewer(request), id);
    return { data: { ok: true } };
  });

  app.post('/api/v1/tasks/:id/assign', ownerOrSubAdmin, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = AssignBodySchema.parse(request.body);
    return { data: await assignTask(ctx, currentWorkViewer(request), id, body) };
  });

  app.post('/api/v1/tasks/:id/status', employee, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = TaskStatusBodySchema.parse(request.body);
    return { data: await setTaskStatus(ctx, currentUser(request).id, id, body) };
  });

  // Phase 15: a task's price for a freelancer. Owner only: a sub-admin never sees prices.
  app.put('/api/v1/tasks/:id/price', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = TaskPriceBodySchema.parse(request.body);
    return { data: await setTaskPrice(ctx, currentWorkViewer(request), id, body) };
  });

  // Phase 15: freelancers only (checked in the service).
  app.get('/api/v1/me/working-on', employeeOrAgent, async (request) => {
    return { data: await getWorkingOn(ctx, currentUser(request)) };
  });

  app.put('/api/v1/me/working-on', employeeOrAgent, async (request) => {
    const body = WorkingOnBodySchema.parse(request.body);
    return { data: await setWorkingOn(ctx, currentUser(request), body) };
  });
}
