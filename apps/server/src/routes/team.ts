import {
  AckAllBodySchema,
  AlertListQuerySchema,
  IdSchema,
  TeamMemberListQuerySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentTeamDepartments, currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import { teamAccess } from '../services/department.service';
import {
  ackAllTeamAlerts,
  ackTeamAlert,
  getTeamMember,
  listTeamMembers,
  teamAlerts,
  teamLive,
  teamOpenAlertCount,
} from '../services/team.service';

const IdParams = z.object({ id: IdSchema });

/**
 * Phase 13: a sub-admin's view of their departments. `'MANAGER'` routes are for employees the
 * owner made sub-admins; the departments are read from the database on every request. Hours
 * use the normal /reports/hours routes with a `userId` (report.service checks the scope).
 */
export function registerTeamRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const manager = { config: { auth: ['MANAGER'] as const } };

  // Any employee: which departments they are a sub-admin of (empty for most).
  app.get('/api/v1/me/team', { config: { auth: ['EMPLOYEE'] as const } }, async (request) => {
    return { data: await teamAccess(ctx, currentUser(request).id) };
  });

  app.get('/api/v1/team/members', manager, async (request) => {
    const query = TeamMemberListQuerySchema.parse(request.query);
    return { data: await listTeamMembers(ctx, currentTeamDepartments(request), query) };
  });

  app.get('/api/v1/team/members/:id', manager, async (request) => {
    const { id } = IdParams.parse(request.params);
    return { data: await getTeamMember(ctx, currentTeamDepartments(request), id) };
  });

  app.get('/api/v1/team/live', manager, async (request) => {
    return { data: await teamLive(ctx, currentTeamDepartments(request)) };
  });

  app.get('/api/v1/team/alerts', manager, async (request) => {
    const query = AlertListQuerySchema.parse(request.query);
    return {
      data: await teamAlerts(ctx, currentUser(request).id, currentTeamDepartments(request), query),
    };
  });

  app.get('/api/v1/team/alerts/open-count', manager, async (request) => {
    return {
      data: await teamOpenAlertCount(ctx, currentUser(request).id, currentTeamDepartments(request)),
    };
  });

  app.patch('/api/v1/team/alerts/:id/ack', manager, async (request) => {
    const { id } = IdParams.parse(request.params);
    return {
      data: await ackTeamAlert(ctx, currentUser(request).id, currentTeamDepartments(request), id),
    };
  });

  app.post('/api/v1/team/alerts/ack-all', manager, async (request) => {
    const body = AckAllBodySchema.parse(request.body);
    return {
      data: await ackAllTeamAlerts(
        ctx,
        currentUser(request).id,
        currentTeamDepartments(request),
        body,
      ),
    };
  });
}
