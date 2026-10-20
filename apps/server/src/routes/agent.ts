import { AgentLoginBodySchema, IdleEventBodySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { currentDevice, currentUser } from '../plugins/auth';
import { agentLogin, agentLogout, getAgentConfig } from '../services/agent.service';
import { recordIdleEvent } from '../services/alert.service';
import type { ServiceContext } from '../services/context';

/**
 * Desktop agent endpoints (ARCHITECTURE section 13). The heartbeat lives with the sessions.
 * `device: true`: the agent's device token works here (as well as an access token, which the
 * dev simulator uses). config and logout need the device token itself.
 */
export function registerAgentRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const agent = { config: { auth: ['EMPLOYEE'] as const, device: true } };

  app.post('/api/v1/agent/login', { config: { auth: 'public' } }, async (request) => {
    const body = AgentLoginBodySchema.parse(request.body);
    return { data: await agentLogin(ctx, { ...body, ip: request.ip }) };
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
    return { data: await recordIdleEvent(ctx, currentUser(request).id, body) };
  });
}
