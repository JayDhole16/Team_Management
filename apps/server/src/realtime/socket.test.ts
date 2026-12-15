import { SOCKET_UNAUTHORIZED } from '@lk/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bearer, createHarness, type Harness } from '../test/helpers';
import { isSameOrigin, requestHost } from './socket';

describe('isSameOrigin', () => {
  it('allows no Origin (not a browser) and the same host; refuses other sites', () => {
    expect(isSameOrigin(undefined, 'lk.example')).toBe(true);
    expect(isSameOrigin('https://lk.example', 'lk.example')).toBe(true);
    expect(isSameOrigin('http://localhost:5173', 'localhost:5173')).toBe(true);
    expect(isSameOrigin('https://evil.example', 'lk.example')).toBe(false);
    expect(isSameOrigin('https://lk.example.evil.example', 'lk.example')).toBe(false);
    expect(isSameOrigin('null', 'lk.example')).toBe(false);
    expect(isSameOrigin('https://lk.example', undefined)).toBe(false);
  });

  it('uses X-Forwarded-Host only behind a trusted proxy', () => {
    const headers = { host: '127.0.0.1:4000', 'x-forwarded-host': 'lk.example' };
    expect(requestHost(headers, true)).toBe('lk.example');
    expect(requestHost(headers, false)).toBe('127.0.0.1:4000');
  });
});

describe('Socket.IO realtime', () => {
  let h: Harness;
  let url: string;
  let employee: Awaited<ReturnType<Harness['registerEmployee']>>;
  const sockets: Socket[] = [];

  beforeEach(async () => {
    h = await createHarness();
    employee = await h.registerEmployee();
    url = await h.app.listen({ host: '127.0.0.1', port: 0 });
  });
  afterEach(() => {
    for (const s of sockets.splice(0)) s.disconnect();
  });

  function open(token?: string, origin?: string): Socket {
    const socket = connect(url, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      auth: token === undefined ? {} : { token },
      ...(origin ? { extraHeaders: { origin } } : {}),
    });
    sockets.push(socket);
    return socket;
  }

  function connected(socket: Socket): Promise<void> {
    return new Promise((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', (err) => reject(err));
    });
  }

  function refused(socket: Socket): Promise<string> {
    return new Promise((resolve, reject) => {
      socket.once('connect', () => reject(new Error('should not connect')));
      socket.once('connect_error', (err) => resolve(err.message));
    });
  }

  function next<T>(socket: Socket, event: string, timeoutMs = 3000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`no ${event} within ${timeoutMs} ms`)),
        timeoutMs,
      );
      socket.once(event, (payload: T) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  /** Everything a socket received. */
  function record(socket: Socket): string[] {
    const got: string[] = [];
    socket.onAny((event: string) => got.push(event));
    return got;
  }

  const disconnected = (socket: Socket) =>
    new Promise<string>((resolve) => socket.once('disconnect', (reason) => resolve(reason)));

  it('refuses a missing, garbage or tampered token with the same error', async () => {
    expect(await refused(open())).toBe(SOCKET_UNAUTHORIZED);
    expect(await refused(open('garbage'))).toBe(SOCKET_UNAUTHORIZED);
    const tampered = `${employee.ownerToken.slice(0, -4)}AAAA`;
    expect(await refused(open(tampered))).toBe(SOCKET_UNAUTHORIZED);
  });

  it('refuses a page on another site, even with a valid token', async () => {
    await expect(refused(open(employee.ownerToken, 'https://evil.example'))).resolves.toBeTruthy();
    // The same site connects.
    await connected(open(employee.ownerToken, url));
  });

  it('refuses a deactivated employee even with a token that has not expired', async () => {
    await h.app.inject({
      method: 'POST',
      url: `/api/v1/employees/${employee.userId}/deactivate`,
      headers: bearer(employee.ownerToken),
    });
    expect(await refused(open(employee.accessToken))).toBe(SOCKET_UNAUTHORIZED);
  });

  it('sends idle alerts with the name and reason to the owner only', async () => {
    const owner = open(employee.ownerToken);
    const emp = open(employee.accessToken);
    await Promise.all([connected(owner), connected(emp)]);
    const empGot = record(emp);
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/sessions/start',
      headers: bearer(employee.accessToken),
    });

    const alert = next<Record<string, unknown>>(owner, 'idle:alert');
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/idle-event',
      headers: bearer(employee.accessToken),
      payload: { at: h.clock.now().toISOString(), reason: 'FACE_MISMATCH' },
    });
    expect(await alert).toMatchObject({
      userId: employee.userId,
      name: 'Rahul Sharma',
      reason: 'FACE_MISMATCH',
    });
    await h.drain();
    expect(empGot).not.toContain('idle:alert');
    expect(empGot).not.toContain('status:changed');
  });

  it('forwards security alerts, acknowledgements and new updates to the owner only', async () => {
    const owner = open(employee.ownerToken);
    const emp = open(employee.accessToken);
    await Promise.all([connected(owner), connected(emp)]);
    const empGot = record(emp);
    const bus = h.app.serviceContext.bus;
    const at = h.clock.now().toISOString();

    const security = next<Record<string, unknown>>(owner, 'security:alert');
    bus.emit('security:alert', { kind: 'CLAIM_FAILURE_CAP', message: 'Many wrong codes.', at });
    expect(await security).toMatchObject({
      kind: 'CLAIM_FAILURE_CAP',
      message: 'Many wrong codes.',
    });

    const acked = next<Record<string, unknown>>(owner, 'alert:acked');
    bus.emit('alert:acked', { at });
    expect(await acked).toEqual({ at });

    const update = next<Record<string, unknown>>(owner, 'update:new');
    bus.emit('update:sent', { updateId: employee.userId, employeeId: employee.userId, at });
    expect(Object.keys(await update).sort()).toEqual(['at', 'employeeId', 'updateId']);

    await h.drain();
    expect(empGot).toEqual([]);
  });

  it('forwards a tamper alert to the owner only, with ids, name and kind', async () => {
    const owner = open(employee.ownerToken);
    const emp = open(employee.accessToken);
    await Promise.all([connected(owner), connected(emp)]);
    const empGot = record(emp);
    const tamper = next<Record<string, unknown>>(owner, 'tamper:alert');
    const at = h.clock.now().toISOString();
    h.app.serviceContext.bus.emit('alert:created', {
      alert: {
        id: '11111111-1111-4111-8111-111111111111',
        kind: 'TAMPER',
        employeeId: employee.userId,
        employeeName: 'Rahul Sharma',
        departmentId: null,
        idleReason: null,
        score: null,
        securityKind: null,
        tamperKind: 'SETUP_REMOVED',
        deviceId: '33333333-3333-4333-8333-333333333333',
        message: 'machine.json missing',
        at,
        receivedAt: at,
        notified: true,
        employeeAckAt: null,
        ownerAckAt: null,
        ackByName: null,
        workdayKind: null,
        workdayMinutes: null,
        workdayTargetMinutes: null,
        breakRequest: null,
      },
    });
    expect(await tamper).toEqual({
      alertId: '11111111-1111-4111-8111-111111111111',
      userId: employee.userId,
      name: 'Rahul Sharma',
      tamperKind: 'SETUP_REMOVED',
      at,
    });
    await h.drain();
    expect(empGot).toEqual([]);
  });

  it('a late idle event only refreshes the owner lists (alert:stored, no idle:alert)', async () => {
    const owner = open(employee.ownerToken);
    await connected(owner);
    const ownerGot = record(owner);
    const stored = next<Record<string, unknown>>(owner, 'alert:stored');
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/idle-event',
      headers: bearer(employee.accessToken),
      // No session open: quiet.
      payload: { at: h.clock.now().toISOString(), reason: 'NO_FACE' },
    });
    expect(Object.keys(await stored).sort()).toEqual(['alertId', 'at']);
    await h.drain();
    expect(ownerGot).not.toContain('idle:alert');
  });

  it('tells the owner about status changes', async () => {
    const owner = open(employee.ownerToken);
    await connected(owner);
    const status = next<Record<string, unknown>>(owner, 'status:changed');
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/sessions/start',
      headers: bearer(employee.accessToken),
    });
    expect(await status).toMatchObject({ userId: employee.userId, status: 'WORKING' });
  });

  it('sends task:assigned with only {taskId, at} to the assignee, nobody else', async () => {
    const other = await h.registerEmployee({ email: 'priya@example.com' });
    const owner = open(employee.ownerToken);
    const emp = open(employee.accessToken);
    const otherEmp = open(other.accessToken);
    await Promise.all([connected(owner), connected(emp), connected(otherEmp)]);
    const ownerGot = record(owner);
    const otherGot = record(otherEmp);

    const assigned = next<Record<string, unknown>>(emp, 'task:assigned');
    const taskId = '11111111-1111-4111-8111-111111111111';
    h.app.serviceContext.bus.emit('task:assigned', {
      taskId,
      assigneeId: employee.userId,
      previousAssigneeId: other.userId,
      at: h.clock.now().toISOString(),
    });
    const payload = await assigned;
    expect(Object.keys(payload).sort()).toEqual(['at', 'taskId']);
    expect(payload.taskId).toBe(taskId);
    await new Promise((r) => setTimeout(r, 100));
    expect(ownerGot).not.toContain('task:assigned');
    expect(otherGot).not.toContain('task:assigned');
  });

  it('Phase 14: task:changed (ids only) reaches the owner, the assignee and their sub-admins, nobody else', async () => {
    const other = await h.registerEmployee({ email: 'priya@example.com' });
    const graphicsLead = await h.registerEmployee({ email: 'gita@example.com' });
    const departments = (
      await h.app.inject({
        method: 'GET',
        url: '/api/v1/departments',
        headers: bearer(employee.ownerToken),
      })
    ).json<{ data: { id: string; name: string }[] }>().data;
    for (const [user, name] of [
      [other, 'Development'],
      [graphicsLead, 'Graphics'],
    ] as const) {
      const granted = await h.app.inject({
        method: 'PUT',
        url: `/api/v1/employees/${user.userId}/sub-admin`,
        headers: bearer(employee.ownerToken),
        payload: { departmentIds: [departments.find((d) => d.name === name)?.id] },
      });
      expect(granted.statusCode, granted.body).toBe(200);
    }
    const owner = open(employee.ownerToken);
    const lead = open(other.accessToken);
    const plain = open(employee.accessToken);
    const graphics = open(graphicsLead.accessToken);
    await Promise.all([connected(owner), connected(lead), connected(plain), connected(graphics)]);
    const graphicsGot = record(graphics);

    const taskId = '22222222-2222-4222-8222-222222222222';
    const ownerChanged = next<Record<string, unknown>>(owner, 'task:changed');
    const leadChanged = next<Record<string, unknown>>(lead, 'task:changed');
    const assigneeChanged = next<Record<string, unknown>>(plain, 'task:changed');
    h.app.serviceContext.bus.emit('task:status-changed', {
      taskId,
      assigneeId: employee.userId,
      from: 'PENDING',
      to: 'IN_PROGRESS',
      at: h.clock.now().toISOString(),
    });
    for (const payload of [await ownerChanged, await leadChanged, await assigneeChanged]) {
      expect(payload).toEqual({ taskId, at: expect.any(String) });
    }
    // A send by a sub-admin refreshes the owner's pages too.
    const ownerAgain = next(owner, 'task:changed');
    const leadAgain = next(lead, 'task:changed');
    h.app.serviceContext.bus.emit('task:assigned', {
      taskId,
      assigneeId: employee.userId,
      previousAssigneeId: null,
      at: h.clock.now().toISOString(),
    });
    await Promise.all([ownerAgain, leadAgain]);
    // A project written or edited (no task): the owner and the people named.
    const ownerProject = next<Record<string, unknown>>(owner, 'task:changed');
    const leadProject = next<Record<string, unknown>>(lead, 'task:changed');
    h.app.serviceContext.bus.emit('work:changed', {
      taskId: null,
      projectId: '33333333-3333-4333-8333-333333333333',
      userIds: [other.userId],
      at: h.clock.now().toISOString(),
    });
    expect(await ownerProject).toEqual({ taskId: null, at: expect.any(String) });
    expect(await leadProject).toEqual({ taskId: null, at: expect.any(String) });
    await new Promise((r) => setTimeout(r, 100));
    // The employee is in Development: the Graphics sub-admin never hears of any of it.
    expect(graphicsGot).not.toContain('task:changed');
  });

  it('announces a registration without email or phone', async () => {
    const owner = open(employee.ownerToken);
    await connected(owner);
    const registered = next<Record<string, unknown>>(owner, 'employee:registered');
    await h.registerEmployee({ email: 'neha@example.com', body: { name: 'Neha Verma' } });
    const payload = await registered;
    expect(payload).toMatchObject({
      name: 'Neha Verma',
      jobRole: 'Frontend Developer',
      deviceMode: 'PERSONAL',
    });
    expect(JSON.stringify(payload)).not.toContain('neha@example.com');
    expect(JSON.stringify(payload)).not.toContain('98765');
  });

  it('closes an employee socket when the owner deactivates them', async () => {
    const emp = open(employee.accessToken);
    await connected(emp);
    const closed = disconnected(emp);
    await h.app.inject({
      method: 'POST',
      url: `/api/v1/employees/${employee.userId}/deactivate`,
      headers: bearer(employee.ownerToken),
    });
    expect(await closed).toBe('io server disconnect');
  });

  it('sends session:changed to the employee only, when their session starts or stops', async () => {
    const emp = open(employee.accessToken);
    const owner = open(employee.ownerToken);
    await Promise.all([connected(emp), connected(owner)]);
    const ownerGot = record(owner);
    const started = next<Record<string, unknown>>(emp, 'session:changed');
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/sessions/start',
      headers: bearer(employee.accessToken),
    });
    expect(Object.keys(await started)).toEqual(['at']);
    const stopped = next(emp, 'session:changed');
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/sessions/stop',
      headers: bearer(employee.accessToken),
    });
    await stopped;
    expect(ownerGot).not.toContain('session:changed');
  });

  it('a password reset closes the employee sockets and refuses the old token', async () => {
    const emp = open(employee.accessToken);
    await connected(emp);
    const closed = disconnected(emp);
    h.clock.advanceMs(2000);
    const codeRes = await h.app.inject({
      method: 'POST',
      url: `/api/v1/codes/password-reset/${employee.userId}`,
      headers: bearer(employee.ownerToken),
    });
    const { code } = codeRes.json<{ data: { code: string } }>().data;
    await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/complete',
      payload: { email: employee.email, code, newPassword: 'Brand-New-Secret-77' },
    });
    expect(await closed).toBe('io server disconnect');
    expect(await refused(open(employee.accessToken))).toBe(SOCKET_UNAUTHORIZED);
  });

  it('a sign-out everywhere also closes owner sockets', async () => {
    const owner = open(employee.ownerToken);
    await connected(owner);
    const me = await h.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: bearer(employee.ownerToken),
    });
    const closed = disconnected(owner);
    h.app.serviceContext.bus.emit('user:signed-out', {
      userId: me.json<{ data: { id: string } }>().data.id,
    });
    expect(await closed).toBe('io server disconnect');
  });

  it('Phase 13: a sub-admin gets their departments’ alerts and status, never their own or others, until revoked', async () => {
    const owner = employee.ownerToken;
    const inject = (
      method: 'GET' | 'PUT' | 'POST',
      path: string,
      token: string,
      payload?: object,
    ) => h.app.inject({ method, url: `/api/v1${path}`, headers: bearer(token), payload });
    const depts = (await inject('GET', '/departments', owner)).json<{
      data: { id: string; name: string }[];
    }>().data;
    const deptId = (name: string) => depts.find((d) => d.name === name)?.id ?? '';
    const priya = await h.registerEmployee({
      email: 'priya@example.com',
      body: { name: 'Priya Patel', jobRoleId: h.role('editor').id },
    });
    const sam = await h.registerEmployee({
      email: 'sam@example.com',
      body: { name: 'Sam Rao', jobRoleId: h.role('graphic_designer').id },
    });
    const idle = async (token: string) => {
      await inject('POST', '/sessions/start', token);
      const res = await inject('POST', '/agent/idle-event', token, {
        at: h.clock.now().toISOString(),
        reason: 'NO_FACE',
      });
      expect(res.statusCode, res.body).toBe(200);
    };
    // Rahul (Development) is a sub-admin of Development and Editing.
    const granted = await inject('PUT', `/employees/${employee.userId}/sub-admin`, owner, {
      departmentIds: [deptId('Development'), deptId('Editing')],
    });
    expect(granted.statusCode, granted.body).toBe(200);
    const lead = open(employee.accessToken);
    const ownerSocket = open(owner);
    await Promise.all([connected(lead), connected(ownerSocket)]);

    // In order: Sam (Graphics), Rahul himself, Priya (Editing). The first idle alert the
    // sub-admin gets must be Priya's.
    const first = next<{ userId: string; name: string }>(lead, 'idle:alert');
    await idle(sam.accessToken);
    await idle(employee.accessToken);
    await idle(priya.accessToken);
    expect(await first).toMatchObject({ userId: priya.userId, name: 'Priya Patel' });

    // Revoke: the page is told, and Editing's live status no longer reaches the socket.
    const told = next(lead, 'team:access-changed');
    await inject('PUT', `/employees/${employee.userId}/sub-admin`, owner, { departmentIds: [] });
    await told;
    const got = record(lead);
    const ownerSaw = next<{ userId: string }>(ownerSocket, 'status:changed');
    await inject('POST', '/sessions/stop', priya.accessToken);
    expect((await ownerSaw).userId).toBe(priya.userId);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(got).not.toContain('status:changed');
  });

  it('closes a socket when its access token expires', async () => {
    // The token has 15 min; connect 200 ms before it ends.
    h.clock.advanceMs(15 * 60_000 - 200);
    const emp = open(employee.accessToken);
    await connected(emp);
    expect(await disconnected(emp)).toBe('io server disconnect');
  });
});
