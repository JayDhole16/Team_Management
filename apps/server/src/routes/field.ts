import { CheckInBodySchema, ConsentAcceptBodySchema, FieldVisitsQuerySchema } from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { currentUser } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  acceptConsent,
  checkIn,
  fieldVisits,
  myConsent,
  myFieldDay,
} from '../services/field.service';

/** Phase 15: field workers' check-ins and the owner's visits view; consent on the website. */
export function registerFieldRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const employee = { config: { auth: ['EMPLOYEE'] as const } };
  const owner = { config: { auth: ['OWNER'] as const } };

  // Field workers only (checked in the service); the website, never the desktop agent.
  app.post('/api/v1/field/check-in', employee, async (request, reply) => {
    const body = CheckInBodySchema.parse(request.body);
    reply.code(201);
    return { data: await checkIn(ctx, currentUser(request), body) };
  });

  // The field worker's own points today: times and place names, never coordinates.
  app.get('/api/v1/field/today', employee, async (request) => {
    return { data: await myFieldDay(ctx, currentUser(request)) };
  });

  // Coordinates: owner only.
  app.get('/api/v1/field/visits', owner, async (request) => {
    const query = FieldVisitsQuerySchema.parse(request.query);
    return { data: await fieldVisits(ctx, query) };
  });

  // Accepting the current consent on the website (field workers have no desktop agent).
  app.get('/api/v1/me/consent', employee, async (request) => {
    return { data: await myConsent(ctx, currentUser(request)) };
  });

  app.post('/api/v1/me/consent', employee, async (request) => {
    const body = ConsentAcceptBodySchema.parse(request.body);
    return { data: await acceptConsent(ctx, currentUser(request), body) };
  });
}
