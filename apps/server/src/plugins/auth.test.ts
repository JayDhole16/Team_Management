import { randomUUID } from 'node:crypto';
import { ApiErrorSchema } from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { createDataAccess } from '../repositories';
import { bearer, createHarness, testEnv, testPrisma, type Harness } from '../test/helpers';

function concreteUrl(url: string) {
  return url.replace(/:[A-Za-z]+/g, randomUUID());
}

describe('route auth declarations', () => {
  it('refuses to register a route without config.auth', () => {
    const app = buildApp({
      healthRepo: { pingDb: async () => undefined },
      data: createDataAccess(testPrisma()),
      env: testEnv(),
    });
    expect(() => app.get('/api/v1/forgot-auth', async () => ({ data: 1 }))).toThrow(
      /must declare config.auth/,
    );
  });
});

describe('RBAC on every route', () => {
  let h: Harness;
  let employeeToken: string;
  let ownerToken: string;

  beforeAll(async () => {
    h = await createHarness();
    const employee = await h.registerEmployee();
    employeeToken = employee.accessToken;
    ownerToken = employee.ownerToken;
  });

  const ownerOnly = () =>
    h.app.routeAuthTable.filter((r) => r.auth !== 'public' && !r.auth.includes('EMPLOYEE'));
  const protectedRoutes = () => h.app.routeAuthTable.filter((r) => r.auth !== 'public');

  it('has the expected owner-only routes registered', () => {
    const urls = ownerOnly().map((r) => `${r.method} ${r.url}`);
    expect(urls).toEqual(
      expect.arrayContaining([
        'POST /api/v1/codes/invite',
        'POST /api/v1/codes/password-reset/:userId',
        'POST /api/v1/codes/face-rescan/:userId',
        'GET /api/v1/codes',
        'GET /api/v1/search',
        'DELETE /api/v1/codes/:id',
        'GET /api/v1/employees',
        'GET /api/v1/employees/:id',
        'GET /api/v1/employees/:id/devices',
        'GET /api/v1/employees/:id/photo',
        'PATCH /api/v1/employees/:id',
        'POST /api/v1/employees/:id/deactivate',
        'POST /api/v1/employees/:id/reactivate',
        'PUT /api/v1/employees/:id/sub-admin',
        'POST /api/v1/job-roles',
        'PATCH /api/v1/job-roles/:id',
        'GET /api/v1/departments',
        'POST /api/v1/departments',
        'PATCH /api/v1/departments/:id',
        'POST /api/v1/ai/breakdown',
        'POST /api/v1/ai/translate-task',
        'POST /api/v1/ai/translate-update',
        'GET /api/v1/projects',
        'POST /api/v1/projects',
        'GET /api/v1/projects/:id',
        'PATCH /api/v1/projects/:id',
        'POST /api/v1/projects/:id/tasks',
        'POST /api/v1/projects/:id/tasks/bulk',
        'PUT /api/v1/projects/:id/manager',
        'GET /api/v1/tasks',
        'POST /api/v1/tasks/direct',
        'PATCH /api/v1/tasks/:id',
        'DELETE /api/v1/tasks/:id',
        'POST /api/v1/tasks/:id/assign',
        'GET /api/v1/updates',
        'GET /api/v1/updates/unread-count',
        'PATCH /api/v1/updates/:id/read',
        'POST /api/v1/updates/read-all',
        'GET /api/v1/live',
        'GET /api/v1/alerts',
        'GET /api/v1/alerts/open-count',
        'PATCH /api/v1/alerts/:id/ack',
        'POST /api/v1/alerts/ack-all',
        'GET /api/v1/chats/all',
        'DELETE /api/v1/chats/:id',
        'POST /api/v1/codes/client-invite',
        'GET /api/v1/clients',
        'POST /api/v1/clients/:id/deactivate',
        'POST /api/v1/clients/:id/reactivate',
        'POST /api/v1/clients/:id/erase',
        'GET /api/v1/project-requests',
        'GET /api/v1/project-requests/pending-count',
        'POST /api/v1/project-requests/:id/accept',
        'POST /api/v1/project-requests/:id/decline',
        'GET /api/v1/restriction',
        'PATCH /api/v1/restriction',
        'POST /api/v1/allowlist',
        'PATCH /api/v1/allowlist/:id',
        'DELETE /api/v1/allowlist/:id',
        'GET /api/v1/blocked-attempts',
        'PUT /api/v1/tasks/:id/price',
        // Phase 17: salaries are owner only (sub-admins never see them).
        'GET /api/v1/employees/:id/salary',
        'PUT /api/v1/employees/:id/salary',
        'GET /api/v1/employees/:id/salary-slips',
        'GET /api/v1/salary/months/:month',
        'POST /api/v1/salary/months/:month/drafts',
        'POST /api/v1/salary/months/:month/recalculate',
        'POST /api/v1/salary/months/:month/publish',
        'GET /api/v1/salary/slips/:id',
        'DELETE /api/v1/salary/slips/:id',
        'POST /api/v1/salary/slips/:id/recalculate',
        'POST /api/v1/salary/slips/:id/publish',
        'POST /api/v1/salary/slips/:id/unlock',
        'POST /api/v1/salary/slips/:id/lines',
        'DELETE /api/v1/salary/slips/:id/lines/:lineId',
        'GET /api/v1/salary/slips/:id/pdf',
      ]),
    );
    // Not one salary route lets an employee or a sub-admin in, and none takes the agent token.
    for (const r of h.app.routeAuthTable.filter((x) => x.url.includes('/salary'))) {
      if (r.auth === 'public') throw new Error(`${r.url} is public`);
      expect([...r.auth], `${r.method} ${r.url}`).toEqual(
        r.url.startsWith('/api/v1/me/') ? ['EMPLOYEE'] : ['OWNER'],
      );
      expect(r.device, `${r.method} ${r.url}`).toBeFalsy();
    }
  });

  it('clients (Phase 19) get only their own routes, chat, push and their profile', () => {
    const clientRoutes = h.app.routeAuthTable
      .filter((r) => r.auth !== 'public' && r.auth.includes('CLIENT') && r.method !== 'HEAD')
      .map((r) => `${r.method} ${r.url}`)
      .sort();
    expect(clientRoutes).toEqual(
      [
        'GET /api/v1/auth/me',
        'GET /api/v1/chats',
        'GET /api/v1/chats/:id/messages',
        'GET /api/v1/chats/contacts',
        'GET /api/v1/chats/unread-count',
        'GET /api/v1/client/requests',
        'GET /api/v1/client/requests/limit',
        'POST /api/v1/client/requests',
        'POST /api/v1/chats/:id/messages',
        'POST /api/v1/chats/:id/read',
        'POST /api/v1/chats/direct',
        'POST /api/v1/chats/project',
        'GET /api/v1/push/config',
        'POST /api/v1/push/subscribe',
        'DELETE /api/v1/push/subscribe',
      ].sort(),
    );
    // No client route takes the agent's device token.
    expect(
      h.app.routeAuthTable.filter(
        (r) => r.auth !== 'public' && r.auth.includes('CLIENT') && r.device,
      ),
    ).toEqual([]);
  });

  it('team routes (Phase 13) are for sub-admins only; push is for everyone signed in (Phase 18)', () => {
    const team = h.app.routeAuthTable
      .filter((r) => r.auth !== 'public' && r.auth.includes('MANAGER'))
      .map((r) => `${r.method} ${r.url} ${[...r.auth].join('+')}`);
    expect(team.filter((r) => !r.includes('HEAD'))).toEqual(
      expect.arrayContaining([
        'GET /api/v1/team/members MANAGER',
        'GET /api/v1/team/members/:id MANAGER',
        'GET /api/v1/team/live MANAGER',
        'GET /api/v1/team/alerts MANAGER',
        'GET /api/v1/team/alerts/open-count MANAGER',
        'PATCH /api/v1/team/alerts/:id/ack MANAGER',
        'POST /api/v1/team/alerts/ack-all MANAGER',
        'GET /api/v1/team/field-workers MANAGER',
        'GET /api/v1/field/visits OWNER+MANAGER',
      ]),
    );
    // Phase 18: every employee may get chat pushes, so push config, subscribe and unsubscribe
    // are for anyone signed in (alert pushes still go only to the owner and sub-admins).
    expect(
      h.app.routeAuthTable
        .filter((r) => r.url.startsWith('/api/v1/push/'))
        .map(
          (r) => `${r.method} ${r.url} ${r.auth === 'public' ? 'public' : [...r.auth].join('+')}`,
        )
        .filter((r) => !r.startsWith('HEAD'))
        .sort(),
    ).toEqual([
      'DELETE /api/v1/push/subscribe OWNER+EMPLOYEE+CLIENT',
      'GET /api/v1/push/config OWNER+EMPLOYEE+CLIENT',
      'POST /api/v1/push/subscribe OWNER+EMPLOYEE+CLIENT',
    ]);
    // No route lets every employee in through MANAGER by mistake.
    expect(
      h.app.routeAuthTable.filter(
        (r) => r.auth !== 'public' && r.auth.includes('MANAGER') && r.auth.includes('EMPLOYEE'),
      ),
    ).toEqual([]);
  });

  it('projects, tasks and the AI writers are for the owner and sub-admins (Phase 14)', () => {
    const roles = (method: string, url: string) =>
      h.app.routeAuthTable
        .filter((r) => r.method === method && r.url === url)
        .map((r) => (r.auth === 'public' ? 'public' : [...r.auth].join('+')));
    for (const [method, url] of [
      ['GET', '/api/v1/projects'],
      ['POST', '/api/v1/projects'],
      ['GET', '/api/v1/projects/:id'],
      ['PATCH', '/api/v1/projects/:id'],
      ['POST', '/api/v1/projects/:id/tasks'],
      ['POST', '/api/v1/projects/:id/tasks/bulk'],
      ['GET', '/api/v1/tasks'],
      ['POST', '/api/v1/tasks/direct'],
      ['PATCH', '/api/v1/tasks/:id'],
      ['DELETE', '/api/v1/tasks/:id'],
      ['POST', '/api/v1/tasks/:id/assign'],
      ['POST', '/api/v1/ai/breakdown'],
      ['POST', '/api/v1/ai/translate-task'],
    ] as const) {
      expect(roles(method, url), `${method} ${url}`).toEqual(['OWNER+MANAGER']);
    }
    // Who runs a project, and the employees' update translations, stay the owner's.
    expect(roles('PUT', '/api/v1/projects/:id/manager')).toEqual(['OWNER']);
    expect(roles('POST', '/api/v1/ai/translate-update')).toEqual(['OWNER']);
    // Every signed-in user; the service decides the scope.
    expect(roles('GET', '/api/v1/completion')).toEqual(['OWNER+EMPLOYEE']);
  });

  it('field workers and freelancers (Phase 15): coordinates for the owner and sub-admins, prices for the owner', () => {
    const roles = (method: string, url: string) =>
      h.app.routeAuthTable
        .filter((r) => r.method === method && r.url === url)
        .map((r) => (r.auth === 'public' ? 'public' : [...r.auth].join('+')));
    // 2026-12-11: the sub-admin of the worker's department too (the service checks the scope).
    expect(roles('GET', '/api/v1/field/visits')).toEqual(['OWNER+MANAGER']);
    expect(roles('PUT', '/api/v1/tasks/:id/price')).toEqual(['OWNER']);
    for (const [method, url] of [
      ['POST', '/api/v1/field/check-in'],
      ['GET', '/api/v1/field/today'],
      ['POST', '/api/v1/field/track'],
      ['GET', '/api/v1/me/field/travel'],
      ['GET', '/api/v1/me/consent'],
      ['POST', '/api/v1/me/consent'],
      ['GET', '/api/v1/me/working-on'],
      ['PUT', '/api/v1/me/working-on'],
    ] as const) {
      expect(roles(method, url), `${method} ${url}`).toEqual(['EMPLOYEE']);
    }
    const device = (method: string, url: string) =>
      h.app.routeAuthTable.some((r) => r.method === method && r.url === url && r.device);
    // The agent picks "Working on"; check-ins are the website's only.
    expect(device('PUT', '/api/v1/me/working-on')).toBe(true);
    expect(device('POST', '/api/v1/field/check-in')).toBe(false);
    expect(device('POST', '/api/v1/field/track')).toBe(false);
    // Phase 16: the agent asks for an extra break; only the owner answers, never with a device.
    expect(device('POST', '/api/v1/me/break-requests')).toBe(true);
    expect(device('DELETE', '/api/v1/me/break-requests/:id')).toBe(true);
    expect(device('GET', '/api/v1/me/workday')).toBe(false);
    expect(device('POST', '/api/v1/break-requests/:id/approve')).toBe(false);
    expect(roles('POST', '/api/v1/break-requests/:id/approve')).toEqual(['OWNER']);
    expect(roles('POST', '/api/v1/break-requests/:id/reject')).toEqual(['OWNER']);
  });

  it('an employee token gets 403 on EVERY owner-only and team route', async () => {
    for (const route of ownerOnly()) {
      const res = await h.app.inject({
        method: route.method as HTTPMethods,
        url: concreteUrl(route.url),
        headers: bearer(employeeToken),
        payload: route.method === 'GET' || route.method === 'HEAD' ? undefined : {},
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(403);
      if (route.method !== 'HEAD') {
        expect(ApiErrorSchema.parse(res.json()).error.code).toBe('FORBIDDEN');
      }
    }
  });

  it('no token gets 401 on every protected route', async () => {
    for (const route of protectedRoutes()) {
      const res = await h.app.inject({
        method: route.method as HTTPMethods,
        url: concreteUrl(route.url),
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
    }
  });

  it('a garbage or tampered token gets 401', async () => {
    for (const token of ['garbage', `${ownerToken.slice(0, -4)}AAAA`]) {
      const res = await h.app.inject({
        method: 'GET',
        url: '/api/v1/employees',
        headers: bearer(token),
      });
      expect(res.statusCode).toBe(401);
    }
  });

  it('an expired access token gets 401', async () => {
    h.clock.advanceMinutes(16);
    const res = await h.app.inject({
      method: 'GET',
      url: '/api/v1/employees',
      headers: bearer(ownerToken),
    });
    expect(res.statusCode).toBe(401);
  });

  it('the owner gets 403 on EVERY employee-only route', async () => {
    const owner = await h.ownerToken();
    const employeeOnly = h.app.routeAuthTable.filter(
      (r) => r.auth !== 'public' && !r.auth.includes('OWNER'),
    );
    expect(employeeOnly.map((r) => `${r.method} ${r.url}`)).toEqual(
      expect.arrayContaining([
        'POST /api/v1/me/face-template',
        'POST /api/v1/sessions/start',
        'POST /api/v1/sessions/stop',
        'POST /api/v1/sessions/end-day',
        'GET /api/v1/sessions/current',
        'POST /api/v1/agent/heartbeat',
        'GET /api/v1/tasks/mine',
        'POST /api/v1/tasks/:id/status',
        'POST /api/v1/updates/preview',
        'POST /api/v1/updates',
        'GET /api/v1/updates/mine',
        'POST /api/v1/agent/idle-event',
        'POST /api/v1/agent/idle-events/:id/ack',
        'GET /api/v1/agent/face-template',
        'GET /api/v1/agent/config',
        'POST /api/v1/agent/logout',
        'POST /api/v1/agent/restriction-report',
        'GET /api/v1/me/salary-slips',
        'GET /api/v1/me/salary-slips/:id',
        'GET /api/v1/me/salary-slips/:id/pdf',
      ]),
    );
    for (const route of employeeOnly) {
      const res = await h.app.inject({
        method: route.method as HTTPMethods,
        url: concreteUrl(route.url),
        headers: bearer(owner),
        payload: route.method === 'GET' || route.method === 'HEAD' ? undefined : {},
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(403);
    }
  });
});
