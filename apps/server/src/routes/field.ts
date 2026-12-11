import {
  CheckInBodySchema,
  ConsentAcceptBodySchema,
  FieldVisitsQuerySchema,
  MyTravelQuerySchema,
  TrackBodySchema,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { currentTeamDepartments, currentUser, currentWorkViewer } from '../plugins/auth';
import type { ServiceContext } from '../services/context';
import {
  acceptConsent,
  checkIn,
  fieldVisits,
  myConsent,
  myFieldDay,
  myTravel,
  recordTrack,
  teamFieldWorkers,
} from '../services/field.service';

/**
 * Phase 15: field workers' check-ins and the visits view; consent on the website. 2026-12-11:
 * route tracking while working, the worker's own travel, and visits for sub-admins.
 */
export function registerFieldRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const employee = { config: { auth: ['EMPLOYEE'] as const } };
  const ownerOrManager = { config: { auth: ['OWNER', 'MANAGER'] as const } };
  const manager = { config: { auth: ['MANAGER'] as const } };

  // Field workers only (checked in the service); the website, never the desktop agent.
  app.post('/api/v1/field/check-in', employee, async (request, reply) => {
    const body = CheckInBodySchema.parse(request.body);
    reply.code(201);
    return { data: await checkIn(ctx, currentUser(request), body) };
  });

  // Points measured while working (field workers with consent v7; checked in the service).
  app.post('/api/v1/field/track', employee, async (request) => {
    const body = TrackBodySchema.parse(request.body);
    return { data: await recordTrack(ctx, currentUser(request), body) };
  });

  // The field worker's own points today (times and place names) and today's km.
  app.get('/api/v1/field/today', employee, async (request) => {
    return { data: await myFieldDay(ctx, currentUser(request)) };
  });

  // The field worker's own km per day of a month, check-ins and route links.
  app.get('/api/v1/me/field/travel', employee, async (request) => {
    const query = MyTravelQuerySchema.parse(request.query);
    return { data: await myTravel(ctx, currentUser(request), query.month) };
  });

  // Coordinates: the owner, or the sub-admin of the worker's department (checked in the service).
  app.get('/api/v1/field/visits', ownerOrManager, async (request) => {
    const query = FieldVisitsQuerySchema.parse(request.query);
    return { data: await fieldVisits(ctx, currentWorkViewer(request), query) };
  });

  // A sub-admin's field workers, for the Field visits picker.
  app.get('/api/v1/team/field-workers', manager, async (request) => {
    return { data: await teamFieldWorkers(ctx, currentTeamDepartments(request)) };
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
