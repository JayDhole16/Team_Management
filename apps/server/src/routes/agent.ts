import {
  AgentLoginBodySchema,
  EmployeeIdleAckBodySchema,
  IdleEventBodySchema,
  IdSchema,
  RestrictionReportBodySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { clientIp } from '../lib/client-ip';
import { z } from 'zod';
import { currentDevice, currentUser } from '../plugins/auth';
import { agentLogin, agentLogout, getAgentConfig } from '../services/agent.service';
import { employeeAckIdleAlert, recordIdleEvent } from '../services/alert.service';
import type { ServiceContext } from '../services/context';
import { getOwnFaceTemplate } from '../services/face-template.service';
import { recordRestrictionReport } from '../services/restriction.service';

/**
 * Desktop agent endpoints (ARCHITECTURE section 13). The heartbeat lives with the sessions.
 * `device: true`: the agent's device token works here (as well as an access token, which the
 * dev simulator uses). config and logout need the device token itself.
 */
export function registerAgentRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const agent = { config: { auth: ['EMPLOYEE'] as const, device: true } };

  app.post('/api/v1/agent/login', { config: { auth: 'public' } }, async (request) => {
    const body = AgentLoginBodySchema.parse(request.body);
    return {
      data: await agentLogin(ctx, { ...body, ip: clientIp(request, ctx.env.CLIENT_IP_HEADER) }),
    };
  });

  app.get('/api/v1/agent/config', agent, async (request) => {
    return { data: await getAgentConfig(ctx, currentUser(request), currentDevice(request)) };
  });

  app.post('/api/v1/agent/logout', agent, async (request) => {
    await agentLogout(ctx, currentUser(request), currentDevice(request));
    return { data: { ok: true } };
  });

  app.post('/api/v1/agent/idle-event', agent, async (request) => {
    const body = IdleEventBodySchema.parse(request.body);
    return { data: await recordIdleEvent(ctx, currentUser(request), body) };
  });

  app.post('/api/v1/agent/idle-events/:id/ack', agent, async (request) => {
    const { id } = z.object({ id: IdSchema }).parse(request.params);
    const body = EmployeeIdleAckBodySchema.parse(request.body);
    return { data: await employeeAckIdleAlert(ctx, currentUser(request).id, id, body.at) };
  });

  /**
   * The employee's own template, so the agent can match on the laptop (ARCHITECTURE §6). The
   * agent's device token only: a browser never needs it (security review L2).
   */
  app.get('/api/v1/agent/face-template', agent, async (request) => {
    currentDevice(request);
    return { data: await getOwnFaceTemplate(ctx, currentUser(request)) };
  });

  /**
   * Restricted mode (Phase 10): the agent's status, tamper events and blocked attempts. The
   * device token only (the report belongs to one computer).
   */
  app.post('/api/v1/agent/restriction-report', agent, async (request) => {
    const device = currentDevice(request);
    const body = RestrictionReportBodySchema.parse(request.body);
    return { data: await recordRestrictionReport(ctx, currentUser(request), device, body) };
  });
}
