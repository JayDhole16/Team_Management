import {
  ApiErrorSchema,
  CLIENT_TERMS_HISTORY,
  CLIENT_TERMS_VERSION,
  CONSENT_VERSION,
  ChatContactsSchema,
  ChatSummarySchema,
  ClientClaimSchema,
  ClientRequestLimitSchema,
  ClientRequestSchema,
  ClientSchema,
  ClientTermsSchema,
  DepartmentSchema,
  ERASED_CLIENT_NAME,
  MeSchema,
  OwnerRequestSchema,
  PROJECT_REQUESTS_PENDING_MAX,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { describe, expect, it } from 'vitest';
import {
  CLIENT_REGISTRATION_FAILURES_PER_TOKEN,
  PROJECT_REQUESTS_PER_CLIENT,
} from '../services/context';
import { fakePushSender } from '../test/fake-push';
import { bearer, createHarness, EMPLOYEE_PASSWORD } from '../test/helpers';

const CLIENT_EMAIL = 'anita@acme.example';
const SECRET = 'confidential launch plan for Acme 2027';
const ACCEPT = { title: 'Acme website', summary: 'Five pages and a contact form.' };
const KEYS = {
  p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
  auth: 'tBHItJI5svbpez7KI4CCXg',
};

async function setup(
  opts: {
    push?: ReturnType<typeof fakePushSender>;
    logs?: boolean;
    env?: Record<string, string>;
  } = {},
) {
  const h = await createHarness({
    captureLogs: opts.logs,
    push: opts.push?.sender ?? null,
    env: opts.env,
  });
  const rahul = await h.registerEmployee({
    email: 'rahul@example.com',
    body: { name: 'Rahul Sharma', jobRoleId: h.role('frontend_developer').id },
  });
  const owner = rahul.ownerToken;
  const call = (method: HTTPMethods, url: string, token: string | null, payload?: unknown) =>
    h.app.inject({
      method,
      url,
      ...(token ? { headers: bearer(token) } : {}),
      payload: payload as object,
    });
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);
  const code = (res: { json: <U>() => U }) => ApiErrorSchema.parse(res.json()).error.code;

  const clientCode = async (note?: string) => {
    const res = await call('POST', '/api/v1/codes/client-invite', owner, note ? { note } : {});
    expect(res.statusCode, res.body).toBe(201);
    return res.json<{ data: { code: string } }>().data.code;
  };
  const clientBody = (token: string, over: Record<string, unknown> = {}) => ({
    token,
    name: 'Anita Rao',
    companyName: 'Acme Pvt Ltd',
    email: CLIENT_EMAIL,
    password: EMPLOYEE_PASSWORD,
    phone: '+91 99887 76655',
    termsAccepted: true,
    termsVersion: CLIENT_TERMS_VERSION,
    ...over,
  });
  /** Owner code -> claim -> register -> login. */
  const registerClient = async (email = CLIENT_EMAIL, name = 'Anita Rao') => {
    const claimed = await h.claim(await clientCode());
    expect(claimed.statusCode, claimed.body).toBe(200);
    const claim = data(claimed, ClientClaimSchema);
    const res = await call(
      'POST',
      '/api/v1/register/client',
      null,
      clientBody(claim.registrationToken, { email, name }),
    );
    expect(res.statusCode, res.body).toBe(201);
    const userId = res.json<{ data: { userId: string } }>().data.userId;
    return { userId, token: await h.login(email, EMPLOYEE_PASSWORD) };
  };
  const newRequest = (token: string, over: Record<string, unknown> = {}) =>
    call('POST', '/api/v1/client/requests', token, {
      title: 'New website',
      description: 'A five page website with a contact form.',
      ...over,
    });
  /** Accept with what the owner writes for the team. */
  const accept = (id: string, body: unknown = ACCEPT) =>
    call('POST', `/api/v1/project-requests/${id}/accept`, owner, body);
  return {
    h,
    owner,
    rahul,
    call,
    data,
    code,
    clientCode,
    clientBody,
    registerClient,
    newRequest,
    accept,
  };
}

describe('clients (Phase 19)', () => {
  it('registers with a client code: no job role, device or face; a CLIENT account', async () => {
    const t = await setup();
    const terms = t.data(
      await t.call('GET', '/api/v1/register/client-terms', null),
      ClientTermsSchema,
    );
    expect(terms.version).toBe(CLIENT_TERMS_VERSION);
    expect(terms.text).toContain('Nothing on your computer or phone is tracked');

    const { userId, token } = await t.registerClient();
    const me = t.data(await t.call('GET', '/api/v1/auth/me', token), MeSchema);
    expect(me).toMatchObject({ role: 'CLIENT', jobRoleId: null, deviceMode: null });
    const row = await t.h.db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(row).toMatchObject({ companyName: 'Acme Pvt Ltd', faceTemplate: null, jobRoleId: null });
    expect(await t.h.db.consentRecord.findMany({ where: { userId } })).toEqual([
      expect.objectContaining({ consentVersion: CLIENT_TERMS_VERSION }),
    ]);
    // Clients are not employees.
    const employees = await t.call('GET', '/api/v1/employees', t.owner);
    expect(JSON.stringify(employees.json())).not.toContain('Anita');
    // The owner sees the client.
    const clients = t.data(await t.call('GET', '/api/v1/clients', t.owner), ClientSchema.array());
    expect(clients).toEqual([
      expect.objectContaining({ name: 'Anita Rao', companyName: 'Acme Pvt Ltd', status: 'ACTIVE' }),
    ]);
  });

  it('a client code never makes an employee and an employee code never makes a client', async () => {
    const t = await setup();
    const clientToken = t.data(
      await t.h.claim(await t.clientCode()),
      ClientClaimSchema,
    ).registrationToken;
    const asEmployee = await t.h.complete(
      t.h.completeBody(clientToken, { email: 'x@example.com' }),
    );
    expect(asEmployee.statusCode).toBe(400);
    expect(t.code(asEmployee)).toBe('INVALID_CODE');

    const { code: employeeCode } = await t.h.invite(t.owner);
    const employeeToken = await t.h.claimToken(employeeCode);
    const asClient = await t.call(
      'POST',
      '/api/v1/register/client',
      null,
      t.clientBody(employeeToken),
    );
    expect(asClient.statusCode).toBe(400);
    expect(t.code(asClient)).toBe('INVALID_CODE');
  });

  it('validates the client form strictly', async () => {
    const t = await setup();
    const token = t.data(
      await t.h.claim(await t.clientCode()),
      ClientClaimSchema,
    ).registrationToken;
    const post = (over: Record<string, unknown>) =>
      t.call('POST', '/api/v1/register/client', null, t.clientBody(token, over));
    expect((await post({ role: 'OWNER' })).statusCode).toBe(400);
    expect((await post({ jobRoleId: t.h.role('editor').id })).statusCode).toBe(400);
    expect((await post({ termsAccepted: false })).statusCode).toBe(400);
    expect(t.code(await post({ termsVersion: CONSENT_VERSION }))).toBe('TERMS_OUTDATED');
    expect(t.code(await post({ password: 'password123' }))).toBe('WEAK_PASSWORD');
    expect(t.code(await post({ email: 'rahul@example.com' }))).toBe('EMAIL_TAKEN');
    // Names refuse invisible direction characters (they show in the owner's pushes and lists).
    expect((await post({ name: 'Anita\u202Egnp.exe' })).statusCode).toBe(400);
    // Still usable after the refusals; a retry after success gives the same account.
    const ok = await post({});
    expect(ok.statusCode, ok.body).toBe(201);
    const again = await post({});
    expect(again.json()).toEqual(ok.json());
  });

  it('a client is refused everywhere else: employee, owner and agent routes', async () => {
    const t = await setup();
    const { token } = await t.registerClient();
    for (const [method, url] of [
      ['GET', '/api/v1/sessions/current'],
      ['POST', '/api/v1/sessions/start'],
      ['GET', '/api/v1/tasks/mine'],
      ['GET', '/api/v1/me/workday'],
      ['GET', '/api/v1/projects'],
      ['GET', '/api/v1/employees'],
      ['GET', '/api/v1/clients'],
      ['GET', '/api/v1/project-requests'],
      ['GET', '/api/v1/chats/all'],
      ['GET', '/api/v1/live'],
      ['POST', '/api/v1/updates'],
    ] as const) {
      const res = await t.call(method, url, token, method === 'POST' ? {} : undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    const agent = await t.h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email: CLIENT_EMAIL,
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'windows',
          osVersion: '10.0.26200',
          hostname: 'ACME-PC',
          agentVersion: '0.8.0',
        },
      },
    });
    expect(agent.statusCode).toBe(403);
  });

  it('client routes are for clients only; owner client routes are owner only', async () => {
    const t = await setup();
    const depts = t.data(
      await t.call('GET', '/api/v1/departments', t.owner),
      DepartmentSchema.array(),
    );
    const dev = depts.find((d) => d.name === 'Development');
    if (!dev) throw new Error('no Development department');
    await t.call('PUT', `/api/v1/employees/${t.rahul.userId}/sub-admin`, t.owner, {
      departmentIds: [dev.id],
    });
    const { userId } = await t.registerClient();
    for (const token of [t.rahul.accessToken]) {
      for (const [method, url] of [
        ['POST', '/api/v1/codes/client-invite'],
        ['GET', '/api/v1/clients'],
        ['POST', `/api/v1/clients/${userId}/deactivate`],
        ['GET', '/api/v1/project-requests'],
        ['GET', '/api/v1/project-requests/pending-count'],
        ['GET', '/api/v1/client/requests'],
        ['GET', '/api/v1/client/requests/limit'],
        ['POST', '/api/v1/client/requests'],
      ] as const) {
        const res = await t.call(method, url, token, method === 'POST' ? {} : undefined);
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
    }
    expect((await t.call('GET', '/api/v1/client/requests', t.owner)).statusCode).toBe(403);
  });

  it('a request: sent, seen by the owner, accepted into a project, progress as a percentage', async () => {
    const t = await setup();
    const { userId, token } = await t.registerClient();
    const sent = await t.newRequest(token);
    expect(sent.statusCode, sent.body).toBe(201);
    const request = t.data(sent, ClientRequestSchema);
    expect(request).toMatchObject({ status: 'PENDING', progress: null });

    expect(
      t.data(await t.call('GET', '/api/v1/project-requests/pending-count', t.owner), {
        parse: (v: unknown) => v as { count: number },
      }).count,
    ).toBe(1);
    const list = t.data(
      await t.call('GET', '/api/v1/project-requests', t.owner),
      OwnerRequestSchema.array(),
    );
    expect(list[0]).toMatchObject({
      id: request.id,
      client: { id: userId, name: 'Anita Rao', companyName: 'Acme Pvt Ltd' },
    });

    // The owner writes the name and summary the team sees.
    expect((await t.accept(request.id, {})).statusCode).toBe(400);
    expect((await t.accept(request.id, { ...ACCEPT, projectId: null })).statusCode).toBe(400);
    const accepted = await t.accept(request.id);
    expect(accepted.statusCode, accepted.body).toBe(200);
    const projectId = t.data(accepted, OwnerRequestSchema).projectId;
    if (!projectId) throw new Error('no project');
    const project = await t.h.db.project.findUniqueOrThrow({ where: { id: projectId } });
    expect(project).toMatchObject({ title: ACCEPT.title, summaryTechnical: ACCEPT.summary });
    // Answered once only.
    const twice = await t.call('POST', `/api/v1/project-requests/${request.id}/decline`, t.owner);
    expect(twice.statusCode).toBe(409);
    expect(t.code(twice)).toBe('REQUEST_ALREADY_DECIDED');

    const mine = async () =>
      t.data(await t.call('GET', '/api/v1/client/requests', token), ClientRequestSchema.array())[0];
    expect((await mine())?.progress).toEqual({ stage: 'NOT_STARTED', percent: 0 });

    const ownerRow = await t.h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } });
    const task = (status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED', title: string) => ({
      title,
      descriptionTechnical: title,
      priority: 'MEDIUM' as const,
      source: 'MANUAL' as const,
      createdById: ownerRow.id,
      assigneeId: t.rahul.userId,
      projectId,
      status,
    });
    await t.h.db.task.createMany({
      data: [task('COMPLETED', 'Design'), task('IN_PROGRESS', 'Build'), task('PENDING', 'Launch')],
    });
    // The employee on the project never sees the client's own words (only the owner reads them).
    const rahulTasks = (await t.call('GET', '/api/v1/tasks/mine', t.rahul.accessToken)).body;
    expect(rahulTasks).toContain(ACCEPT.summary);
    expect(rahulTasks).not.toContain('A five page website');
    const progressed = await mine();
    expect(progressed?.progress).toEqual({ stage: 'IN_PROGRESS', percent: 33 });
    // Never task titles or the people working on it.
    const raw = (await t.call('GET', '/api/v1/client/requests', token)).body;
    expect(raw).not.toContain('Rahul');
    expect(raw).not.toContain('Design');
    await t.h.db.task.updateMany({ where: { projectId }, data: { status: 'COMPLETED' } });
    expect((await mine())?.progress).toEqual({ stage: 'COMPLETED', percent: 100 });
  });

  it('decline with a reason; a client sees only their own requests', async () => {
    const t = await setup();
    const anita = await t.registerClient();
    const vikram = await t.registerClient('vikram@globex.example', 'Vikram Shah');
    const a = t.data(await t.newRequest(anita.token), ClientRequestSchema);
    await t.newRequest(vikram.token, { title: 'Mobile app' });

    const declined = await t.call('POST', `/api/v1/project-requests/${a.id}/decline`, t.owner, {
      reason: 'We are fully booked until March.',
    });
    expect(declined.statusCode, declined.body).toBe(200);
    const mine = t.data(
      await t.call('GET', '/api/v1/client/requests', anita.token),
      ClientRequestSchema.array(),
    );
    expect(mine).toEqual([
      expect.objectContaining({
        status: 'DECLINED',
        declineReason: 'We are fully booked until March.',
      }),
    ]);
    const vikramList = (await t.call('GET', '/api/v1/client/requests', vikram.token)).body;
    expect(vikramList).toContain('Mobile app');
    expect(vikramList).not.toContain('New website');
    // Unknown request.
    const missing = await t.accept('11111111-1111-4111-8111-111111111111');
    expect(missing.statusCode).toBe(404);
  });

  it('validates requests, caps waiting ones and rate-limits', async () => {
    const t = await setup();
    const { token } = await t.registerClient();
    expect((await t.newRequest(token, { title: 'ab' })).statusCode).toBe(400);
    expect((await t.newRequest(token, { description: 'short' })).statusCode).toBe(400);
    expect((await t.newRequest(token, { projectId: null })).statusCode).toBe(400);
    expect((await t.newRequest(token, { description: 'x'.repeat(4001) })).statusCode).toBe(400);
    // Minimums count characters like the database does: two emoji are two characters, not four.
    expect((await t.newRequest(token, { title: '🚀🚀' })).statusCode).toBe(400);
    expect((await t.newRequest(token, { description: '🚀🚀🚀🚀🚀' })).statusCode).toBe(400);
    const emoji = await t.newRequest(token, { title: '🚀🚀🚀' });
    expect(emoji.statusCode, emoji.body).toBe(201);
    await t.h.db.projectRequest.deleteMany();

    for (let i = 0; i < PROJECT_REQUESTS_PENDING_MAX; i++) {
      expect((await t.newRequest(token, { title: `Request ${i}` })).statusCode).toBe(201);
    }
    const capped = await t.newRequest(token);
    expect(capped.statusCode).toBe(409);
    expect(t.code(capped)).toBe('TOO_MANY_PENDING_REQUESTS');

    // Answered, they no longer count; the rate limit (20 per 15 minutes) still does.
    for (const r of await t.h.db.projectRequest.findMany()) {
      await t.call('POST', `/api/v1/project-requests/${r.id}/decline`, t.owner, {});
    }
    // The emoji request above counts too.
    for (let i = PROJECT_REQUESTS_PENDING_MAX + 1; i < PROJECT_REQUESTS_PER_CLIENT; i++) {
      expect((await t.newRequest(token, { title: `Request ${i}` })).statusCode).toBe(201);
    }
    await t.h.db.projectRequest.updateMany({
      where: { status: 'PENDING' },
      data: { status: 'DECLINED', decidedAt: t.h.clock.now() },
    });
    expect((await t.newRequest(token)).statusCode).toBe(429);
  });

  it('the limit on waiting requests is a server setting the client sees up front', async () => {
    const t = await setup({ env: { CLIENT_PENDING_REQUESTS_MAX: '2' } });
    const { token } = await t.registerClient();
    const other = await t.registerClient('vikram@globex.example', 'Vikram Shah');
    const limit = async (tok: string) =>
      t.data(await t.call('GET', '/api/v1/client/requests/limit', tok), ClientRequestLimitSchema);
    expect(await limit(token)).toEqual({ waiting: 0, max: 2 });
    const first = t.data(await t.newRequest(token), ClientRequestSchema);
    expect((await t.newRequest(token)).statusCode).toBe(201);
    expect(await limit(token)).toEqual({ waiting: 2, max: 2 });
    // Only their own count.
    expect(await limit(other.token)).toEqual({ waiting: 0, max: 2 });
    const capped = await t.newRequest(token);
    expect(capped.statusCode).toBe(409);
    expect(ApiErrorSchema.parse(capped.json()).error.message).toContain('You have 2 requests');
    // Accepted requests do not count: the client can send the next one.
    expect((await t.accept(first.id)).statusCode).toBe(200);
    expect(await limit(token)).toEqual({ waiting: 1, max: 2 });
    expect((await t.newRequest(token)).statusCode).toBe(201);
    expect((await t.call('GET', '/api/v1/client/requests/limit', t.owner)).statusCode).toBe(403);
  });

  it('chat: a client talks only with the owner', async () => {
    const t = await setup();
    const { userId, token } = await t.registerClient();
    const contacts = t.data(
      await t.call('GET', '/api/v1/chats/contacts', token),
      ChatContactsSchema,
    );
    expect(contacts).toEqual({
      people: [expect.objectContaining({ name: 'Test Owner', label: 'Owner' })],
      projects: [],
    });
    const toEmployee = await t.call('POST', '/api/v1/chats/direct', token, {
      userId: t.rahul.userId,
    });
    expect(t.code(toEmployee)).toBe('CHAT_NOT_ALLOWED');
    const fromEmployee = await t.call('POST', '/api/v1/chats/direct', t.rahul.accessToken, {
      userId,
    });
    expect(t.code(fromEmployee)).toBe('CHAT_NOT_ALLOWED');
    const rahulContacts = t.data(
      await t.call('GET', '/api/v1/chats/contacts', t.rahul.accessToken),
      ChatContactsSchema,
    );
    expect(rahulContacts.people.map((p) => p.name)).not.toContain('Anita Rao');

    // The owner sees the client in New chat, labelled with the company.
    const ownerContacts = t.data(
      await t.call('GET', '/api/v1/chats/contacts', t.owner),
      ChatContactsSchema,
    );
    expect(ownerContacts.people).toContainEqual(
      expect.objectContaining({ name: 'Anita Rao', label: 'Client · Acme Pvt Ltd' }),
    );
    const chat = t.data(
      await t.call('POST', '/api/v1/chats/direct', token, {
        userId: (await t.h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } })).id,
      }),
      ChatSummarySchema,
    );
    expect(
      (await t.call('POST', `/api/v1/chats/${chat.id}/messages`, token, { body: 'Hello!' }))
        .statusCode,
    ).toBe(201);
    expect(
      (await t.call('POST', `/api/v1/chats/${chat.id}/messages`, t.owner, { body: 'Hi Anita' }))
        .statusCode,
    ).toBe(201);
    // Project groups are not for clients.
    const project = await t.h.db.project.create({
      data: {
        title: 'Internal',
        summaryTechnical: 'x',
        createdById: (await t.h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } })).id,
      },
    });
    const group = await t.call('POST', '/api/v1/chats/project', token, { projectId: project.id });
    expect(group.statusCode).toBe(404);
  });

  it('Remove signs the client out; Bring back lets them in again; a reset code works', async () => {
    const t = await setup();
    const { userId, token } = await t.registerClient();
    const removed = await t.call('POST', `/api/v1/clients/${userId}/deactivate`, t.owner);
    expect(t.data(removed, ClientSchema).status).toBe('DEACTIVATED');
    expect((await t.call('GET', '/api/v1/auth/me', token)).statusCode).toBe(401);
    const login = await t.h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: CLIENT_EMAIL, password: EMPLOYEE_PASSWORD },
    });
    expect(login.statusCode).toBe(403);
    expect(t.code(login)).toBe('ACCOUNT_DEACTIVATED');
    await t.call('POST', `/api/v1/clients/${userId}/reactivate`, t.owner);
    const again = await t.h.login(CLIENT_EMAIL, EMPLOYEE_PASSWORD);
    expect((await t.call('GET', '/api/v1/auth/me', again)).statusCode).toBe(200);

    // Employee endpoints for one id do not work on a client.
    expect((await t.call('POST', `/api/v1/codes/face-rescan/${userId}`, t.owner)).statusCode).toBe(
      404,
    );
    expect(
      (await t.call('POST', `/api/v1/clients/${t.rahul.userId}/deactivate`, t.owner)).statusCode,
    ).toBe(404);
    const reset = await t.call('POST', `/api/v1/codes/password-reset/${userId}`, t.owner);
    expect(reset.statusCode, reset.body).toBe(201);
    const done = await t.h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/complete',
      payload: {
        email: CLIENT_EMAIL,
        code: reset.json<{ data: { code: string } }>().data.code,
        newPassword: 'Another-Strong-Pw-77',
      },
    });
    expect(done.statusCode, done.body).toBe(200);
    await t.h.login(CLIENT_EMAIL, 'Another-Strong-Pw-77');
  });

  it('pushes: the owner hears of a request, the client of the answer; never the text', async () => {
    const push = fakePushSender();
    const t = await setup({ push, logs: true });
    const { token } = await t.registerClient();
    const sub = (tok: string, endpoint: string) =>
      t.call('POST', '/api/v1/push/subscribe', tok, { endpoint, keys: KEYS, expirationTime: null });
    expect((await sub(t.owner, 'https://fcm.googleapis.com/fcm/send/owner')).statusCode).toBe(200);
    expect((await sub(token, 'https://fcm.googleapis.com/fcm/send/anita')).statusCode).toBe(200);

    const r = t.data(
      await t.newRequest(token, { title: 'Secret project', description: SECRET }),
      ClientRequestSchema,
    );
    await t.h.drain();
    expect(push.sent).toEqual([
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/owner',
        payload: expect.objectContaining({
          title: 'New project request',
          body: 'From Anita Rao',
          url: '/owner/clients',
        }) as unknown,
      },
    ]);
    await t.accept(r.id);
    await t.h.drain();
    expect(push.sent[1]).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/anita',
      payload: expect.objectContaining({ title: 'Request accepted', url: '/client' }) as unknown,
    });
    // The owner's chat message reaches the client's phone with a client link.
    const ownerId = (await t.h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } })).id;
    const chat = t.data(
      await t.call('POST', '/api/v1/chats/direct', token, { userId: ownerId }),
      ChatSummarySchema,
    );
    await t.call('POST', `/api/v1/chats/${chat.id}/messages`, t.owner, { body: 'Got it' });
    await t.h.drain();
    expect(push.sent[2]?.payload).toMatchObject({ url: `/client/chats/${chat.id}` });

    expect(JSON.stringify(push.sent)).not.toContain('confidential');
    expect(t.h.logs.join('\n')).not.toContain('confidential');
    const audits = await t.h.db.auditLog.findMany();
    expect(JSON.stringify(audits)).not.toContain('confidential');
  });

  it('erase on request: only a removed client; wipes their details, requests and chats; projects stay', async () => {
    const push = fakePushSender();
    const t = await setup({ push, logs: true });
    const { userId, token } = await t.registerClient();
    const ownerId = (await t.h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } })).id;
    const chat = t.data(
      await t.call('POST', '/api/v1/chats/direct', token, { userId: ownerId }),
      ChatSummarySchema,
    );
    await t.call('POST', `/api/v1/chats/${chat.id}/messages`, token, { body: SECRET });
    await t.call('POST', `/api/v1/chats/${chat.id}/messages`, t.owner, { body: 'Noted' });
    const accepted = t.data(
      await t.newRequest(token, { title: 'Acme website', description: SECRET }),
      ClientRequestSchema,
    );
    const done = await t.accept(accepted.id);
    expect(done.statusCode, done.body).toBe(200);
    await t.newRequest(token, { title: 'Second idea' });
    await t.call('POST', '/api/v1/push/subscribe', token, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/anita',
      keys: KEYS,
      expirationTime: null,
    });
    const deleted: string[] = [];
    t.h.app.serviceContext.bus.on('chat:deleted', (e) => deleted.push(e.chatId));

    // Strict body, owner only, and only once the client is removed.
    expect((await t.call('POST', `/api/v1/clients/${userId}/erase`, t.owner, {})).statusCode).toBe(
      400,
    );
    const confirm = { confirm: true };
    expect(
      (await t.call('POST', `/api/v1/clients/${userId}/erase`, t.rahul.accessToken, confirm))
        .statusCode,
    ).toBe(403);
    expect(
      (await t.call('POST', `/api/v1/clients/${userId}/erase`, token, confirm)).statusCode,
    ).toBe(403);
    const early = await t.call('POST', `/api/v1/clients/${userId}/erase`, t.owner, confirm);
    expect(early.statusCode).toBe(409);
    expect(t.code(early)).toBe('CLIENT_NOT_REMOVED');
    expect(
      (await t.call('POST', `/api/v1/clients/${t.rahul.userId}/erase`, t.owner, confirm))
        .statusCode,
    ).toBe(404);

    await t.call('POST', `/api/v1/clients/${userId}/deactivate`, t.owner);
    const res = await t.call('POST', `/api/v1/clients/${userId}/erase`, t.owner, confirm);
    expect(res.statusCode, res.body).toBe(200);
    const erased = t.data(res, ClientSchema);
    expect(erased).toMatchObject({
      name: ERASED_CLIENT_NAME,
      email: '',
      phone: null,
      companyName: null,
      status: 'DEACTIVATED',
    });
    expect(erased.erasedAt).not.toBeNull();
    expect(deleted).toEqual([chat.id]);

    const row = await t.h.db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(row.email).toBe(`erased-${userId}@erased.invalid`);
    expect(JSON.stringify(row)).not.toMatch(/Anita|Acme|99887/);
    expect(await t.h.db.projectRequest.count({ where: { clientId: userId } })).toBe(0);
    expect(await t.h.db.chat.count({ where: { id: chat.id } })).toBe(0);
    expect(await t.h.db.chatMessage.count()).toBe(0);
    expect(await t.h.db.pushSubscription.count({ where: { userId } })).toBe(0);
    expect(
      await t.h.db.accessCode.count({ where: { registeredUserId: userId, note: { not: null } } }),
    ).toBe(0);
    // The project made from the request stays, for the team's work.
    expect(await t.h.db.project.count({ where: { title: ACCEPT.title } })).toBe(1);

    // The old email and password no longer sign in; a fresh client may use the email again.
    const login = await t.h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: CLIENT_EMAIL, password: EMPLOYEE_PASSWORD },
    });
    expect(login.statusCode).toBe(401);
    expect((await t.call('GET', '/api/v1/auth/me', token)).statusCode).toBe(401);

    // Not undone: no Bring back, no reset code; erasing again changes nothing.
    const back = await t.call('POST', `/api/v1/clients/${userId}/reactivate`, t.owner);
    expect(t.code(back)).toBe('CLIENT_ERASED');
    expect(
      (await t.call('POST', `/api/v1/codes/password-reset/${userId}`, t.owner)).statusCode,
    ).toBeGreaterThanOrEqual(400);
    const twice = await t.call('POST', `/api/v1/clients/${userId}/erase`, t.owner, confirm);
    expect(twice.statusCode).toBe(200);
    expect(await t.h.db.auditLog.count({ where: { action: 'client.erased' } })).toBe(1);
    const list = t.data(await t.call('GET', '/api/v1/clients', t.owner), ClientSchema.array());
    expect(list.find((c) => c.id === userId)).toMatchObject({ name: ERASED_CLIENT_NAME });

    // The audit row counts what went; nothing names the client or carries the text.
    const audit = await t.h.db.auditLog.findFirstOrThrow({ where: { action: 'client.erased' } });
    expect(audit.meta).toEqual({ requestsDeleted: 2, chatsDeleted: 1, messagesDeleted: 2 });
    expect(JSON.stringify(audit)).not.toMatch(/Anita|Acme|anita@/);
    expect(t.h.logs.join('\n')).not.toContain('confidential');

    await t.registerClient(CLIENT_EMAIL, 'Anita Rao');
  });

  it('the database keeps an erased client empty', async () => {
    const t = await setup();
    const { userId } = await t.registerClient();
    // Erased needs a removed client with no phone or company.
    await expect(
      t.h.db.user.update({ where: { id: userId }, data: { erasedAt: t.h.clock.now() } }),
    ).rejects.toThrow();
    await t.call('POST', `/api/v1/clients/${userId}/deactivate`, t.owner);
    await t.call('POST', `/api/v1/clients/${userId}/erase`, t.owner, { confirm: true });
    await expect(
      t.h.db.user.update({ where: { id: userId }, data: { companyName: 'Acme' } }),
    ).rejects.toThrow();
    await expect(
      t.h.db.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } }),
    ).rejects.toThrow();
    await expect(
      t.h.db.user.update({ where: { id: t.rahul.userId }, data: { erasedAt: t.h.clock.now() } }),
    ).rejects.toThrow();
  });

  it('a client who accepted the first terms keeps working after the terms change', async () => {
    const t = await setup();
    const { userId, token } = await t.registerClient();
    expect(CLIENT_TERMS_HISTORY).toHaveLength(2);
    await t.h.db.consentRecord.updateMany({
      where: { userId },
      data: { consentVersion: CLIENT_TERMS_HISTORY[0] },
    });
    expect((await t.newRequest(token)).statusCode).toBe(201);
    const ownerId = (await t.h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } })).id;
    expect(
      (await t.call('POST', '/api/v1/chats/direct', token, { userId: ownerId })).statusCode,
    ).toBe(200);
  });

  it('the database refuses employee data on a client', async () => {
    const t = await setup();
    const { userId } = await t.registerClient();
    await expect(
      t.h.db.user.update({ where: { id: userId }, data: { jobRoleId: t.h.role('editor').id } }),
    ).rejects.toThrow();
    await expect(
      t.h.db.user.update({ where: { id: t.rahul.userId }, data: { companyName: 'Acme' } }),
    ).rejects.toThrow();
    // A role never changes to or from CLIENT; a client is never tracked.
    await expect(
      t.h.db.user.update({ where: { id: userId }, data: { role: 'EMPLOYEE' } }),
    ).rejects.toThrow(/CLIENT role/);
    await expect(
      t.h.db.user.update({ where: { id: t.rahul.userId }, data: { role: 'CLIENT' } }),
    ).rejects.toThrow(/CLIENT role/);
    await expect(
      t.h.db.workSession.create({ data: { userId, startedAt: t.h.clock.now() } }),
    ).rejects.toThrow(/never tracked/);
  });

  it('a client code cannot be used to test many emails', async () => {
    const t = await setup();
    const token = t.data(
      await t.h.claim(await t.clientCode()),
      ClientClaimSchema,
    ).registrationToken;
    const post = (over: Record<string, unknown>) =>
      t.call('POST', '/api/v1/register/client', null, t.clientBody(token, over));
    for (let i = 0; i < CLIENT_REGISTRATION_FAILURES_PER_TOKEN; i++) {
      expect(t.code(await post({ email: 'rahul@example.com' }))).toBe('EMAIL_TAKEN');
    }
    const blocked = await post({ email: 'someone@example.com' });
    expect(blocked.statusCode).toBe(429);
    // Another client's code is not affected.
    await t.registerClient('vikram@globex.example', 'Vikram Shah');
  });
});
