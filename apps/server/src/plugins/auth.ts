import { AGENT_VERSION_HEADER, DEVICE_TOKEN_PREFIX, type UserRole } from '@lk/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Device, User } from '../generated/prisma/client';
import { verifyAccessToken } from '../lib/access-token';
import { forbidden, unauthorized } from '../lib/errors';
import { authenticateDevice } from '../services/agent.service';
import type { ServiceContext } from '../services/context';
import type { WorkViewer } from '../lib/viewer';

/**
 * `'MANAGER'` (Phase 13): an employee who is a sub-admin of at least one (not archived)
 * department. Read from the database on every request, so the owner's revoke works at once.
 */
export type RouteRole = UserRole | 'MANAGER';

/** Every route must say who may call it: `'public'` or a list of roles. */
export type RouteAuth = 'public' | readonly RouteRole[];

export interface RouteAuthEntry {
  method: string;
  url: string;
  auth: RouteAuth;
  /** Also accepts a desktop agent device token. */
  device: boolean;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    auth?: RouteAuth;
    /** The desktop agent's device token (`lkd_...`) is accepted here, besides the access token. */
    device?: boolean;
  }
  interface FastifyRequest {
    authUser: User | null;
    /** Set when the request came from the desktop agent with its device token. */
    authDevice: Device | null;
    /** On a `'MANAGER'` route called by a sub-admin: the departments they may see. */
    teamDepartmentIds: string[] | null;
  }
  interface FastifyInstance {
    /** Every registered route and its auth rule (used by the RBAC tests). */
    routeAuthTable: RouteAuthEntry[];
  }
}

/**
 * Server-side RBAC. Must be registered before any route.
 * - Startup fails if a route forgets `config.auth`.
 * - The user is re-read from the database on every request, so deactivation and role
 *   changes take effect immediately, not when the access token expires.
 * - Access tokens from before the user's last sign-out everywhere are refused (token version).
 * - Device tokens work only on routes marked `config.device` (the agent's routes).
 */
export function registerAuth(app: FastifyInstance, ctx: ServiceContext) {
  app.decorate('routeAuthTable', [] as RouteAuthEntry[]);
  app.decorateRequest('authUser', null);
  app.decorateRequest('authDevice', null);
  app.decorateRequest('teamDepartmentIds', null);

  app.addHook('onRoute', (route) => {
    const auth = route.config?.auth;
    if (auth === undefined) {
      throw new Error(`Route ${String(route.method)} ${route.url} must declare config.auth`);
    }
    const device = route.config?.device === true;
    if (device && (auth === 'public' || auth.includes('OWNER') || auth.includes('MANAGER'))) {
      throw new Error(`Route ${route.url}: device tokens are for employee routes only`);
    }
    for (const method of [route.method].flat()) {
      app.routeAuthTable.push({ method, url: route.url, auth, device });
    }
  });

  app.addHook('onRequest', async (request) => {
    const { auth, device } = request.routeOptions.config;
    // `undefined` only for Fastify's own 404 handler.
    if (auth === undefined || auth === 'public') return;

    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized();
    const token = header.slice(7);

    if (token.startsWith(DEVICE_TOKEN_PREFIX)) {
      if (!device) throw unauthorized();
      const version = request.headers[AGENT_VERSION_HEADER];
      const found = await authenticateDevice(
        ctx,
        token,
        typeof version === 'string' ? version : undefined,
      );
      if (!found) throw unauthorized();
      if (!auth.includes(found.user.role)) throw forbidden();
      request.authUser = found.user;
      request.authDevice = found.device;
      return;
    }

    const claims = await verifyAccessToken(token, ctx.env.JWT_SECRET, ctx.clock());
    if (!claims) throw unauthorized();

    const user = await ctx.data.repos.users.findById(claims.sub);
    if (!user || user.status !== 'ACTIVE') throw unauthorized();
    // Signed out everywhere since this token was issued (password reset, token reuse).
    if (claims.tokenVersion !== user.tokenVersion) throw unauthorized();
    if (auth.includes(user.role)) {
      request.authUser = user;
      return;
    }
    if (user.role === 'EMPLOYEE' && auth.includes('MANAGER')) {
      const managed = await ctx.data.repos.departments.managedBy(user.id);
      if (managed.length === 0) throw forbidden();
      request.authUser = user;
      request.teamDepartmentIds = managed.map((m) => m.department.id);
      return;
    }
    throw forbidden();
  });
}

/** A sub-admin's departments on a `'MANAGER'` route (the onRequest hook guarantees them). */
export function currentTeamDepartments(request: FastifyRequest): string[] {
  if (!request.teamDepartmentIds) throw forbidden();
  return request.teamDepartmentIds;
}

/**
 * Phase 14, on an `['OWNER', 'MANAGER']` route: the owner, or a sub-admin with the departments
 * read for this request.
 */
export function currentWorkViewer(request: FastifyRequest): WorkViewer {
  const user = currentUser(request);
  if (user.role === 'OWNER') return { kind: 'owner', userId: user.id };
  return { kind: 'manager', userId: user.id, departmentIds: currentTeamDepartments(request) };
}

/** The signed-in user on a non-public route (the onRequest hook guarantees it). */
export function currentUser(request: FastifyRequest): User {
  if (!request.authUser) throw unauthorized();
  return request.authUser;
}

/** The agent's device on a device-token route; 401 when called with a normal access token. */
export function currentDevice(request: FastifyRequest): Device {
  if (!request.authDevice) throw unauthorized();
  return request.authDevice;
}
