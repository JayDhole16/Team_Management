import { randomUUID } from 'node:crypto';
import {
  AGENT_VERSION_HEADER,
  AgentConfigSchema,
  AgentLoginResponseSchema,
  ApiErrorSchema,
  CONSENT_VERSION,
  DeviceViewSchema,
  HeartbeatResultSchema,
  WorkSessionSchema,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { keyedHash } from '../lib/crypto';
import { REFRESH_ROTATION_GRACE_SEC } from '../services/auth.service';
import { bearer, createHarness, EMPLOYEE_PASSWORD, OWNER, type Harness } from '../test/helpers';

const INSTALL_ID = '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11';

function loginBody(overrides: Record<string, unknown> = {}, device: Record<string, unknown> = {}) {
  return {
    email: 'rahul@example.com',
    password: EMPLOYEE_PASSWORD,
    consentVersion: CONSENT_VERSION,
    device: {
      installId: INSTALL_ID,
      os: 'windows',
      osVersion: '10.0.26200',
      hostname: 'RAHUL-LAPTOP',
      agentVersion: '0.8.0',
      ...device,
    },
    ...overrides,
  };
}

describe('desktop agent: device tokens', () => {
  let h: Harness;
  let employee: Awaited<ReturnType<Harness['registerEmployee']>>;

  async function setup(env: Record<string, string> = {}) {
    h = await createHarness({ env });
    employee = await h.registerEmployee();
  }
  beforeEach(() => setup());

  const agentLoginReq = (body: Record<string, unknown> = loginBody(), ip = '10.0.0.9') =>
    h.app.inject({ method: 'POST', url: '/api/v1/agent/login', payload: body, remoteAddress: ip });

  async function agentLogin(body?: Record<string, unknown>) {
    const res = await agentLoginReq(body);
    expect(res.statusCode, res.body).toBe(200);
    return AgentLoginResponseSchema.parse(res.json<{ data: unknown }>().data);
  }

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({
      method,
      url,
      headers: bearer(token),
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  it('signs in an employee, registers the device and stores only a hash of the token', async () => {
    const { deviceToken, config } = await agentLogin();
    expect(deviceToken).toMatch(/^lkd_[A-Za-z0-9_-]{40,}$/);
    expect(config).toMatchObject({
      employee: { id: employee.userId, name: 'Rahul Sharma' },
      deviceMode: 'PERSONAL',
      idleIntervalMin: 20,
      heartbeatIntervalSec: 30,
      minAgentVersion: '0.0.0',
      session: null,
      day: { status: 'NOT_STARTED', endedAt: null, todaySec: 0 },
    });
    const device = await h.db.device.findUniqueOrThrow({ where: { id: config.deviceId } });
    expect(device).toMatchObject({
      userId: employee.userId,
      installId: INSTALL_ID,
      os: 'windows',
      hostname: 'RAHUL-LAPTOP',
      agentVersion: '0.8.0',
      mode: 'PERSONAL',
      revokedAt: null,
    });
    expect(device.tokenHash).toBe(keyedHash(h.env.REFRESH_TOKEN_SECRET, deviceToken));
    expect(JSON.stringify(device)).not.toContain(deviceToken);
    const audit = await h.db.auditLog.findMany({ where: { action: 'agent.signed_in' } });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(deviceToken);
  });

  it('a device of a company MacBook employee reports that device mode', async () => {
    h = await createHarness();
    employee = await h.registerEmployee({ invite: { deviceMode: 'COMPANY_MACBOOK' } });
    const { config } = await agentLogin(loginBody({}, { os: 'macos', osVersion: '15.4' }));
    expect(config.deviceMode).toBe('COMPANY_MACBOOK');
  });

  it('records the first-run consent when that version is not on file yet', async () => {
    await h.db.consentRecord.deleteMany({ where: { userId: employee.userId } });
    await agentLogin();
    await agentLogin();
    const rows = await h.db.consentRecord.findMany({ where: { userId: employee.userId } });
    expect(rows.map((r) => r.consentVersion)).toEqual([CONSENT_VERSION]);
  });

  it('signing in again from the same install keeps one device and retires the old token', async () => {
    const first = await agentLogin();
    const second = await agentLogin();
    expect(second.config.deviceId).toBe(first.config.deviceId);
    expect(await h.db.device.count()).toBe(1);
    expect((await call('GET', '/api/v1/agent/config', first.deviceToken)).statusCode).toBe(401);
    expect((await call('GET', '/api/v1/agent/config', second.deviceToken)).statusCode).toBe(200);
  });

  it('gives the web login error for a wrong password or unknown email, and shares its IP limit', async () => {
    const wrong = await agentLoginReq(loginBody({ password: 'Wrong-Password-123' }));
    const unknown = await agentLoginReq(loginBody({ email: 'nobody@example.com' }));
    const web = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'nobody@example.com', password: 'Wrong-Password-123' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json()).toEqual(wrong.json());
    expect(web.json()).toEqual(wrong.json());

    for (let i = 0; i < 10; i++) {
      await agentLoginReq(loginBody({ email: `guess${i}@example.com` }), '6.6.6.6');
    }
    expect((await agentLoginReq(loginBody(), '6.6.6.6')).statusCode).toBe(429);
    // The web login from that address is blocked too (same limiter).
    const webBlocked = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'rahul@example.com', password: EMPLOYEE_PASSWORD },
      remoteAddress: '6.6.6.6',
    });
    expect(webBlocked.statusCode).toBe(429);
  });

  it('refuses the owner (the agent is for employees)', async () => {
    const res = await agentLoginReq(loginBody({ email: OWNER.email, password: OWNER.password }));
    expect(res.statusCode).toBe(403);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('AGENT_EMPLOYEE_ONLY');
    expect(await h.db.device.count()).toBe(0);
  });

  it('refuses an outdated consent text and unknown fields', async () => {
    const outdated = await agentLoginReq(loginBody({ consentVersion: '2020-01-v1' }));
    expect(ApiErrorSchema.parse(outdated.json()).error.code).toBe('CONSENT_OUTDATED');
    const extra = await agentLoginReq(loginBody({ deviceMode: 'PERSONAL' }));
    expect(extra.statusCode).toBe(400);
    const badHost = await agentLoginReq(loginBody({}, { hostname: 'evil‮host' }));
    expect(badHost.statusCode).toBe(400);
  });

  it('refuses agents below AGENT_MIN_VERSION, at sign-in and on later requests', async () => {
    await setup({ AGENT_MIN_VERSION: '1.0.0' });
    const old = await agentLoginReq(loginBody({}, { agentVersion: '0.9.9' }));
    expect(old.statusCode).toBe(426);
    expect(ApiErrorSchema.parse(old.json()).error.code).toBe('AGENT_OUTDATED');

    const { deviceToken, config } = await agentLogin(loginBody({}, { agentVersion: '1.2.0' }));
    const withVersion = (v: string) =>
      h.app.inject({
        method: 'GET',
        url: '/api/v1/agent/config',
        headers: { ...bearer(deviceToken), [AGENT_VERSION_HEADER]: v },
      });
    expect((await withVersion('0.9.0')).statusCode).toBe(426);
    expect((await withVersion('1.3.0')).statusCode).toBe(200);
    const device = await h.db.device.findUniqueOrThrow({ where: { id: config.deviceId } });
    expect(device.agentVersion).toBe('1.3.0');
  });

  it('the device token runs the whole session: start, heartbeat, current, idle event, stop', async () => {
    const { deviceToken, config } = await agentLogin();
    const start = await call('POST', '/api/v1/sessions/start', deviceToken);
    expect(start.statusCode).toBe(200);
    const session = WorkSessionSchema.parse(start.json<{ data: unknown }>().data);
    const row = await h.db.workSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(row.deviceId).toBe(config.deviceId);

    h.clock.advanceMs(30_000);
    const hb = await call('POST', '/api/v1/agent/heartbeat', deviceToken, {
      heartbeats: [{ at: h.clock.now().toISOString(), state: 'ACTIVE' }],
    });
    const result = HeartbeatResultSchema.parse(hb.json<{ data: unknown }>().data);
    expect(result).toMatchObject({ accepted: 1, ignored: 0, configRev: config.configRev });
    expect(result.session?.id).toBe(session.id);

    const current = await call('GET', '/api/v1/sessions/current', deviceToken);
    expect(current.json<{ data: { session: { id: string } } }>().data.session.id).toBe(session.id);
    const idle = await call('POST', '/api/v1/agent/idle-event', deviceToken, {
      at: h.clock.now().toISOString(),
      reason: 'NO_ACTIVITY',
    });
    expect(idle.statusCode).toBe(200);
    const stop = await call('POST', '/api/v1/sessions/stop', deviceToken);
    expect(stop.json<{ data: { endReason: string } }>().data.endReason).toBe('MANUAL_STOP');
  });

  it('a device token gets 401 on every route that is not an agent route', async () => {
    const { deviceToken } = await agentLogin();
    const others = h.app.routeAuthTable.filter((r) => r.auth !== 'public' && !r.device);
    expect(others.length).toBeGreaterThan(30);
    for (const route of others) {
      const res = await h.app.inject({
        method: route.method as HTTPMethods,
        url: route.url.replace(/:[A-Za-z]+/g, randomUUID()),
        headers: bearer(deviceToken),
        payload: route.method === 'GET' || route.method === 'HEAD' ? undefined : {},
      });
      expect(res.statusCode, `${route.method} ${route.url}`).toBe(401);
    }
  });

  it('device routes are employee routes only', () => {
    // Fastify adds a HEAD route for every GET.
    const deviceRoutes = h.app.routeAuthTable.filter((r) => r.device && r.method !== 'HEAD');
    expect(deviceRoutes.map((r) => `${r.method} ${r.url}`).sort()).toEqual([
      // Phase 16: the agent asks for (and cancels) an extra break.
      'DELETE /api/v1/me/break-requests/:id',
      'GET /api/v1/agent/config',
      'GET /api/v1/agent/face-template',
      // Phase 15: freelancers' "Working on" from the agent.
      'GET /api/v1/me/working-on',
      'GET /api/v1/sessions/current',
      'POST /api/v1/agent/heartbeat',
      'POST /api/v1/agent/idle-event',
      'POST /api/v1/agent/idle-events/:id/ack',
      'POST /api/v1/agent/logout',
      'POST /api/v1/agent/restriction-report',
      'POST /api/v1/me/break-requests',
      'POST /api/v1/sessions/end-day',
      'POST /api/v1/sessions/start',
      'POST /api/v1/sessions/stop',
      'PUT /api/v1/me/working-on',
    ]);
    for (const r of deviceRoutes) expect(r.auth).toEqual(['EMPLOYEE']);
  });

  it('config and logout need the device token, not a web access token', async () => {
    await agentLogin();
    for (const [method, url] of [
      ['GET', '/api/v1/agent/config'],
      ['POST', '/api/v1/agent/logout'],
    ] as const) {
      expect((await call(method, url, employee.accessToken)).statusCode).toBe(401);
    }
    // A made-up device token.
    expect((await call('GET', '/api/v1/agent/config', 'lkd_not-a-real-token')).statusCode).toBe(
      401,
    );
  });

  it('an owner change shows up in the next heartbeat as a new configRev', async () => {
    const { deviceToken, config } = await agentLogin();
    await call('POST', '/api/v1/sessions/start', deviceToken);
    const patch = await call('PATCH', `/api/v1/employees/${employee.userId}`, employee.ownerToken, {
      idleIntervalMin: 45,
    });
    expect(patch.statusCode).toBe(200);
    const hb = await call('POST', '/api/v1/agent/heartbeat', deviceToken, {
      heartbeats: [{ at: h.clock.now().toISOString(), state: 'ACTIVE' }],
    });
    const { configRev } = HeartbeatResultSchema.parse(hb.json<{ data: unknown }>().data);
    expect(configRev).not.toBe(config.configRev);
    const fresh = AgentConfigSchema.parse(
      (await call('GET', '/api/v1/agent/config', deviceToken)).json<{ data: unknown }>().data,
    );
    expect(fresh).toMatchObject({ idleIntervalMin: 45, configRev });
    expect(fresh.session).not.toBeNull();
  });

  it('sign out ends this device and the work session', async () => {
    const { deviceToken, config } = await agentLogin();
    await call('POST', '/api/v1/sessions/start', deviceToken);
    expect((await call('POST', '/api/v1/agent/logout', deviceToken)).statusCode).toBe(200);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(401);
    const session = await h.db.workSession.findFirstOrThrow({ where: { userId: employee.userId } });
    expect(session.endReason).toBe('LOGOUT');
    const device = await h.db.device.findUniqueOrThrow({ where: { id: config.deviceId } });
    expect(device.tokenHash).toBeNull();
    expect(device.revokedAt).not.toBeNull();
    // Started, then ended by the sign-out: the web tabs refresh both times.
    expect(h.events.sessionChanged.filter((e) => e.userId === employee.userId)).toHaveLength(2);
  });

  it('tokens issued while a sign-out everywhere ran are refused (sign-in version)', async () => {
    // A sign-in that read the user just before a password reset committed: its tokens carry
    // the old version, even though the reset did not see (and revoke) their rows.
    const { deviceToken } = await agentLogin();
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'rahul@example.com', password: EMPLOYEE_PASSWORD },
    });
    const cookie = login.cookies.find((c) => c.name === 'lk_refresh');
    if (!cookie) throw new Error('no refresh cookie');
    const access = login.json<{ data: { accessToken: string } }>().data.accessToken;

    await h.db.user.update({
      where: { id: employee.userId },
      data: { tokenVersion: { increment: 1 } },
    });
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(401);
    expect((await call('GET', '/api/v1/sessions/current', access)).statusCode).toBe(401);
    const refresh = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      cookies: { lk_refresh: cookie.value },
    });
    expect(refresh.statusCode).toBe(401);
    // A new sign-in gets the new version and works.
    const fresh = await h.login('rahul@example.com', EMPLOYEE_PASSWORD);
    expect((await call('GET', '/api/v1/sessions/current', fresh)).statusCode).toBe(200);
  });

  it('the token slides: it lasts DEVICE_TOKEN_TTL_DAYS after the agent was last seen', async () => {
    const { deviceToken } = await agentLogin();
    h.clock.advanceMinutes(20 * 24 * 60);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(200);
    h.clock.advanceMinutes(25 * 24 * 60);
    // 45 days after sign-in, but only 25 after it was last seen.
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(200);
    h.clock.advanceMinutes(30 * 24 * 60 + 1);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(401);
  });

  it('deactivation signs the agent out', async () => {
    const { deviceToken } = await agentLogin();
    await call('POST', `/api/v1/employees/${employee.userId}/deactivate`, employee.ownerToken);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(401);
    expect(await h.db.device.count({ where: { revokedAt: null } })).toBe(0);
  });

  it('a password reset signs out the agent and every older access token', async () => {
    const { deviceToken } = await agentLogin();
    const oldAccess = employee.accessToken;
    h.clock.advanceMs(2000);
    const codeRes = await call(
      'POST',
      `/api/v1/codes/password-reset/${employee.userId}`,
      employee.ownerToken,
    );
    const { code } = codeRes.json<{ data: { code: string } }>().data;
    const reset = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/complete',
      payload: { email: 'rahul@example.com', code, newPassword: 'Brand-New-Secret-77' },
    });
    expect(reset.statusCode).toBe(200);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(401);
    // Before Phase 8 this access token kept working until it expired (up to 15 min).
    expect((await call('GET', '/api/v1/sessions/current', oldAccess)).statusCode).toBe(401);
    // A login right after the reset, in the same second, works.
    const fresh = await h.login('rahul@example.com', 'Brand-New-Secret-77');
    expect((await call('GET', '/api/v1/sessions/current', fresh)).statusCode).toBe(200);
  });

  it('reuse of a revoked refresh token signs the agent out too', async () => {
    const { deviceToken } = await agentLogin();
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'rahul@example.com', password: EMPLOYEE_PASSWORD },
    });
    const cookie = login.cookies.find((c) => c.name === 'lk_refresh');
    if (!cookie) throw new Error('no refresh cookie');
    const refresh = () =>
      h.app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        cookies: { lk_refresh: cookie.value },
      });
    expect((await refresh()).statusCode).toBe(200);
    // Past the grace period for a lost answer: now it is reuse.
    h.clock.advanceMs((REFRESH_ROTATION_GRACE_SEC + 1) * 1000);
    expect((await refresh()).statusCode).toBe(401);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(401);
  });

  it('the owner sees the employee devices; unknown employee is 404', async () => {
    const { config } = await agentLogin();
    const res = await call(
      'GET',
      `/api/v1/employees/${employee.userId}/devices`,
      employee.ownerToken,
    );
    expect(res.statusCode).toBe(200);
    const [device] = DeviceViewSchema.array().parse(res.json<{ data: unknown }>().data);
    expect(device).toMatchObject({
      id: config.deviceId,
      os: 'windows',
      hostname: 'RAHUL-LAPTOP',
      agentVersion: '0.8.0',
      signedIn: true,
    });
    expect(JSON.stringify(res.json())).not.toMatch(/tokenHash|installId/);
    const missing = await call(
      'GET',
      `/api/v1/employees/${randomUUID()}/devices`,
      employee.ownerToken,
    );
    expect(missing.statusCode).toBe(404);
  });
});
