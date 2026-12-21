import {
  IdSchema,
  ProjectCreateBodySchema,
  ProjectManagerBodySchema,
  ProjectPatchBodySchema,
  ProjectTasksBodySchema,
  TaskCreateBodySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentUser, currentWorkViewer } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  addProjectTask,
  addProjectTasks,
  createProject,
  getProject,
  listProjects,
  setProjectManager,
  updateProject,
} from '../services/project.service';

const IdParams = z.object({ id: IdSchema });

/**
 * The owner sees every project; a sub-admin (Phase 14) the projects they run, and outside
 * them every project answers 404. Who runs a project is the owner's decision only.
 */
export function registerProjectRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const owner = { config: { auth: ['OWNER'] as const } };
  const ownerOrSubAdmin = { config: { auth: ['OWNER', 'MANAGER'] as const } };

  app.get('/api/v1/projects', ownerOrSubAdmin, async (request) => {
    return { data: await listProjects(ctx, currentWorkViewer(request)) };
  });

  app.post('/api/v1/projects', ownerOrSubAdmin, async (request, reply) => {
    const body = ProjectCreateBodySchema.parse(request.body);
    return reply
      .code(201)
      .send({ data: await createProject(ctx, currentWorkViewer(request), body) });
  });

  app.get('/api/v1/projects/:id', ownerOrSubAdmin, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await getProject(ctx, currentWorkViewer(request), id) };
  });

  app.patch('/api/v1/projects/:id', ownerOrSubAdmin, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = ProjectPatchBodySchema.parse(request.body);
    return { data: await updateProject(ctx, currentWorkViewer(request), id, body) };
  });

  app.put('/api/v1/projects/:id/manager', owner, async (request) => {
    const { id } = IdParams.parse(request.params);
    const body = ProjectManagerBodySchema.parse(request.body);
    return { data: await setProjectManager(ctx, currentUser(request).id, id, body) };
  });

  app.post('/api/v1/projects/:id/tasks', ownerOrSubAdmin, async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    const body = TaskCreateBodySchema.parse(request.body);
    return reply
      .code(201)
      .send({ data: await addProjectTask(ctx, currentWorkViewer(request), id, body) });
  });

  app.post('/api/v1/projects/:id/tasks/bulk', ownerOrSubAdmin, async (request, reply) => {
    const { id } = IdParams.parse(request.params);
    const body = ProjectTasksBodySchema.parse(request.body);
    return reply
      .code(201)
      .send({ data: await addProjectTasks(ctx, currentWorkViewer(request), id, body) });
  });
}
