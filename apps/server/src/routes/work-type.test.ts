import {
  AgentLoginResponseSchema,
  CodeListItemSchema,
  CONSENT_VERSION,
  EmployeeSchema,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

/** Phase 15: the owner-only work type on the invite, at registration and in the settings. */
describe('work types (Phase 15)', () => {
  let h: Harness;
  let owner: string;

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({
      method,
      url,
      headers: bearer(token),
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
  const invite = (body: unknown) => call('POST', '/api/v1/codes/invite', owner, body);
  const agentLogin = async (email: string) => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email,
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'windows',
          osVersion: '10',
          hostname: 'PC',
          agentVersion: '0.8.0',
        },
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    return AgentLoginResponseSchema.parse(res.json<{ data: unknown }>().data);
  };

  beforeEach(async () => {
    h = await createHarness();
    owner = await h.ownerToken();
  });

  it('needs a device type except for a field worker, who never has one', async () => {
    expect((await invite({ workType: 'FIELD', deviceMode: 'PERSONAL' })).statusCode).toBe(400);
    expect((await invite({ workType: 'OFFICE' })).statusCode).toBe(400);
    expect((await invite({})).statusCode).toBe(400);
    expect((await invite({ workType: 'MANAGER', deviceMode: 'PERSONAL' })).statusCode).toBe(400);
    expect((await invite({ workType: 'FIELD' })).statusCode).toBe(201);
    expect((await invite({ workType: 'FREELANCER', deviceMode: 'PERSONAL' })).statusCode).toBe(201);
    // No work type: an office worker, as before Phase 15.
    expect((await invite({ deviceMode: 'COMPANY_MACBOOK' })).statusCode).toBe(201);

    const list = await call('GET', '/api/v1/codes', owner);
    const items = CodeListItemSchema.array().parse(list.json<{ data: unknown }>().data);
    expect(items.map((c) => [c.workType, c.deviceMode]).sort()).toEqual(
      [
        ['FIELD', 'PERSONAL'],
        ['FREELANCER', 'PERSONAL'],
        ['OFFICE', 'COMPANY_MACBOOK'],
      ].sort(),
    );
  });

  it('takes the work type from the code: shown at claim, never sent by the employee', async () => {
    const { code } = await h.invite(owner, { workType: 'FREELANCER', deviceMode: 'PERSONAL' });
    const claimed = await h.claim(code);
    expect(claimed.json<{ data: { workType: string } }>().data.workType).toBe('FREELANCER');
    const token = claimed.json<{ data: { registrationToken: string } }>().data.registrationToken;

    // The body is strict: the employee cannot choose (CLAUDE.md rule 9).
    const sneaky = await h.complete(h.completeBody(token, { workType: 'OFFICE' }));
    expect(sneaky.statusCode).toBe(400);

    const done = await h.complete(h.completeBody(token));
    expect(done.statusCode, done.body).toBe(201);
    const { userId, workType } = done.json<{ data: { userId: string; workType: string } }>().data;
    expect(workType).toBe('FREELANCER');
    const user = await h.db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.workType).toBe('FREELANCER');
    expect(h.events.registered[0]?.workType).toBe('FREELANCER');
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'registration.completed' },
    });
    expect(audit.meta).toMatchObject({ workType: 'FREELANCER' });
  });

  it('lets only the owner change it, audited, and never while the employee is working', async () => {
    const rahul = await h.registerEmployee();
    const emp = await call('GET', `/api/v1/employees/${rahul.userId}`, owner);
    expect(EmployeeSchema.parse(emp.json<{ data: unknown }>().data).workType).toBe('OFFICE');

    // The employee cannot change it.
    const own = await call('PATCH', `/api/v1/employees/${rahul.userId}`, rahul.accessToken, {
      workType: 'FREELANCER',
    });
    expect(own.statusCode).toBe(403);

    // Not while a session is open.
    await call('POST', '/api/v1/sessions/start', rahul.accessToken);
    const working = await call('PATCH', `/api/v1/employees/${rahul.userId}`, owner, {
      workType: 'FREELANCER',
    });
    expect(working.statusCode).toBe(409);
    expect(working.json<{ error: { code: string } }>().error.code).toBe('EMPLOYEE_WORKING');
    await call('POST', '/api/v1/sessions/stop', rahul.accessToken);

    const ok = await call('PATCH', `/api/v1/employees/${rahul.userId}`, owner, {
      workType: 'FREELANCER',
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(EmployeeSchema.parse(ok.json<{ data: unknown }>().data).workType).toBe('FREELANCER');
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'employee.updated', entityId: rahul.userId },
    });
    expect(audit.meta).toMatchObject({
      changes: { workType: { from: 'OFFICE', to: 'FREELANCER' } },
    });
    const me = await call('GET', '/api/v1/auth/me', rahul.accessToken);
    expect(me.json<{ data: { workType: string } }>().data.workType).toBe('FREELANCER');
  });

  it('never restricts a freelancer; own laptops stay restricted with the v5 consent', async () => {
    const rahul = await h.registerEmployee();
    const office = await agentLogin('rahul@example.com');
    expect(office.config.workType).toBe('OFFICE');
    expect(office.config.restriction?.ownMode).not.toBe('OFF');
    const officeOwnMode = office.config.restriction?.ownMode;

    // An employee who accepted v5 (before Phase 15) keeps the own-laptop rules.
    await h.db.consentRecord.deleteMany({ where: { userId: rahul.userId } });
    await h.db.consentRecord.create({
      data: { userId: rahul.userId, consentVersion: '2026-12-v5', acceptedAt: h.clock.now() },
    });
    const v5 = await call('GET', '/api/v1/agent/config', office.deviceToken);
    expect(v5.json<{ data: { restriction: { ownMode: string } } }>().data.restriction.ownMode).toBe(
      officeOwnMode,
    );
    // Older ones never did.
    await h.db.consentRecord.deleteMany({ where: { userId: rahul.userId } });
    await h.db.consentRecord.create({
      data: { userId: rahul.userId, consentVersion: '2026-12-v4', acceptedAt: h.clock.now() },
    });
    const v4 = await call('GET', '/api/v1/agent/config', office.deviceToken);
    expect(v4.json<{ data: { restriction: { ownMode: string } } }>().data.restriction.ownMode).toBe(
      'OFF',
    );

    // A freelancer: both modes Off, and the agent sees the change at its next sync.
    const before = office.config.configRev;
    await call('PATCH', `/api/v1/employees/${rahul.userId}`, owner, { workType: 'FREELANCER' });
    const res = await call('GET', '/api/v1/agent/config', office.deviceToken);
    const config = res.json<{
      data: { workType: string; configRev: string; restriction: { mode: string; ownMode: string } };
    }>().data;
    expect(config.workType).toBe('FREELANCER');
    expect(config.restriction).toMatchObject({ mode: 'OFF', ownMode: 'OFF' });
    expect(config.configRev).not.toBe(before);
  });
});
