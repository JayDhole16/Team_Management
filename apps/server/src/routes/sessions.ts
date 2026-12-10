import {
  EndDayBodySchema,
  HeartbeatBatchBodySchema,
  SessionStartBodySchema,
  StopSessionBodySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  currentSession,
  endDay,
  recordHeartbeats,
  startSession,
  stopSession,
} from '../services/session.service';

export function registerSessionRoutes(app: FastifyInstance, ctx: ServiceContext) {
  // Only employees track time; the owner gets 403. The web app uses its access token, the
  // desktop agent its device token (same session either way).
  const employee = { config: { auth: ['EMPLOYEE'] as const, device: true } };

  // A field worker's page sends the location with Start day and End day (Phase 15); the agent
  // and everyone else send no body.
  app.post('/api/v1/sessions/start', employee, async (request) => {
    const body = SessionStartBodySchema.parse(request.body ?? {});
    return {
      data: await startSession(ctx, currentUser(request), request.authDevice?.id ?? null, body),
    };
  });

  // Phase 16: the web and a new agent send the chosen break; an older agent sends no body.
  app.post('/api/v1/sessions/stop', employee, async (request) => {
    const body = StopSessionBodySchema.parse(request.body ?? {});
    return { data: await stopSession(ctx, currentUser(request), body) };
  });

  // "End day": stop work and mark today finished (the employee can start again later).
  app.post('/api/v1/sessions/end-day', employee, async (request) => {
    const body = EndDayBodySchema.parse(request.body ?? {});
    return { data: await endDay(ctx, currentUser(request), body) };
  });

  app.get('/api/v1/sessions/current', employee, async (request) => {
    return { data: await currentSession(ctx, currentUser(request).id) };
  });

  app.post('/api/v1/agent/heartbeat', employee, async (request) => {
    const body = HeartbeatBatchBodySchema.parse(request.body);
    return {
      data: await recordHeartbeats(ctx, currentUser(request), body, request.authDevice),
    };
  });
}
