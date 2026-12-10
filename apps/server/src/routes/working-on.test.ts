import {
  AgentLoginResponseSchema,
  CONSENT_VERSION,
  MyTaskSchema,
  ProjectDetailSchema,
  TaskSchema,
  WorkingOnSchema,
  type MyTask,
  type Task,
  type WorkingOn,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing test fixture');
  return value;
}

const MIN = 60_000;

/**
 * Phase 15: freelancers. Farah (freelancer, Development) gets two direct tasks; Lena runs
 * Development as a sub-admin; Rahul is an office worker.
 */
describe('freelancers: "Working on" and task prices (Phase 15)', () => {
  let h: Harness;
  let owner: string;
  let farah: { userId: string; accessToken: string };
  let logo: Task;
  let site: Task;

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({
      method,
      url,
      headers: bearer(token),
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
  const workingOn = async (token: string): Promise<WorkingOn> => {
    const res = await call('GET', '/api/v1/me/working-on', token);
    expect(res.statusCode, res.body).toBe(200);
    return WorkingOnSchema.parse(res.json<{ data: unknown }>().data);
  };
  /** Moves the clock; access tokens last 15 minutes, so everyone signs in again. */
  const jump = async (minutes: number) => {
    h.clock.advanceMinutes(minutes);
    owner = await h.ownerToken();
    farah.accessToken = await h.login('farah@example.com', EMPLOYEE_PASSWORD);
  };
  const pick = (token: string, taskId: string | null) =>
    call('PUT', '/api/v1/me/working-on', token, { taskId });
  const myTasks = async (token: string): Promise<MyTask[]> => {
    const res = await call('GET', '/api/v1/tasks/mine', token);
    return MyTaskSchema.array().parse(res.json<{ data: unknown }>().data);
  };
  const boardTask = async (token: string, id: string): Promise<Task> => {
    const res = await call('GET', '/api/v1/tasks', token);
    expect(res.statusCode, res.body).toBe(200);
    return must(
      TaskSchema.array()
        .parse(res.json<{ data: unknown }>().data)
        .find((t) => t.id === id),
    );
  };
  /** Start day plus the agent's first heartbeat, so the session counts (2026-12-08 rule). */
  const startWithAgent = async (token: string) => {
    await call('POST', '/api/v1/sessions/start', token);
    await call('POST', '/api/v1/agent/heartbeat', token, {
      heartbeats: [{ at: h.clock.now().toISOString(), state: 'ACTIVE' }],
    });
  };
  const direct = async (assigneeId: string, title: string): Promise<Task> => {
    const res = await call('POST', '/api/v1/tasks/direct', owner, {
      assigneeId,
      textOriginal: `${title} banao`,
      title,
      descriptionTechnical: `${title}.`,
      priority: 'MEDIUM',
    });
    expect(res.statusCode, res.body).toBe(201);
    return TaskSchema.parse(res.json<{ data: unknown }>().data);
  };

  beforeEach(async () => {
    h = await createHarness();
    farah = await h.registerEmployee({
      email: 'farah@example.com',
      invite: { workType: 'FREELANCER', deviceMode: 'PERSONAL' },
      body: { name: 'Farah Khan' },
    });
    owner = await h.ownerToken();
    logo = await direct(farah.userId, 'Logo');
    site = await direct(farah.userId, 'Landing page');
  });

  it('lists the choices and needs an open session to pick', async () => {
    const before = await workingOn(farah.accessToken);
    expect(before.current).toBeNull();
    expect(before.sessionOpen).toBe(false);
    expect(before.choices.map((c) => c.title).sort()).toEqual(['Landing page', 'Logo']);
    const noSession = await pick(farah.accessToken, logo.id);
    expect(noSession.statusCode).toBe(409);
    expect(noSession.json<{ error: { code: string } }>().error.code).toBe('NO_OPEN_SESSION');
  });

  it('gives hours per task, inside the counted time only', async () => {
    await startWithAgent(farah.accessToken);
    const picked = await pick(farah.accessToken, logo.id);
    expect(picked.statusCode, picked.body).toBe(200);
    expect(WorkingOnSchema.parse(picked.json<{ data: unknown }>().data).current?.title).toBe(
      'Logo',
    );
    // Picking a pending task starts it, with the normal event row.
    const started = await h.db.task.findUniqueOrThrow({ where: { id: logo.id } });
    expect(started.status).toBe('IN_PROGRESS');
    const events = await h.db.taskStatusEvent.findMany({ where: { taskId: logo.id } });
    expect(events.map((e) => e.toStatus)).toEqual(['PENDING', 'IN_PROGRESS']);
    expect(h.events.taskStatus.at(-1)).toMatchObject({ taskId: logo.id, to: 'IN_PROGRESS' });

    await jump(30);
    // Switch: Logo ends, Landing page begins.
    expect((await pick(farah.accessToken, site.id)).statusCode).toBe(200);
    await jump(20);
    // A break ends the entry without another request.
    await call('POST', '/api/v1/sessions/stop', farah.accessToken);
    await jump(60);
    await startWithAgent(farah.accessToken);
    const afterBreak = await workingOn(farah.accessToken);
    expect(afterBreak.current).toBeNull();
    expect(afterBreak.sessionOpen).toBe(true);

    const mine = await myTasks(farah.accessToken);
    const byTitle = (title: string) => must(mine.find((t) => t.title === title));
    expect(byTitle('Logo').trackedMs).toBe(30 * MIN);
    expect(byTitle('Landing page').trackedMs).toBe(20 * MIN);
    expect((await boardTask(owner, site.id)).trackedMs).toBe(20 * MIN);
  });

  it('ends the entry when the task is completed, blocked or sent to someone else', async () => {
    await startWithAgent(farah.accessToken);
    await pick(farah.accessToken, logo.id);
    await jump(10);
    await call('POST', `/api/v1/tasks/${logo.id}/status`, farah.accessToken, {
      status: 'COMPLETED',
    });
    await jump(10);
    expect((await workingOn(farah.accessToken)).current).toBeNull();
    expect(must((await myTasks(farah.accessToken)).find((t) => t.id === logo.id)).trackedMs).toBe(
      10 * MIN,
    );
    // A completed task cannot be picked.
    const done = await pick(farah.accessToken, logo.id);
    expect(done.statusCode).toBe(409);

    await pick(farah.accessToken, site.id);
    await jump(5);
    await call('POST', `/api/v1/tasks/${site.id}/status`, farah.accessToken, {
      status: 'BLOCKED',
      reason: 'Waiting for the logo files',
    });
    expect((await workingOn(farah.accessToken)).current).toBeNull();

    // Reassign: resume, pick, then the owner moves it.
    await call('POST', `/api/v1/tasks/${site.id}/status`, farah.accessToken, {
      status: 'IN_PROGRESS',
    });
    await pick(farah.accessToken, site.id);
    const rahul = await h.registerEmployee({ email: 'rahul@example.com' });
    await jump(5);
    await call('POST', `/api/v1/tasks/${site.id}/assign`, owner, { assigneeId: rahul.userId });
    await jump(5);
    expect((await workingOn(farah.accessToken)).current).toBeNull();
    expect((await boardTask(owner, site.id)).trackedMs).toBe(10 * MIN);
    // The new assignee's My tasks shows only their own time, not Farah's.
    const rahulToken = await h.login('rahul@example.com', EMPLOYEE_PASSWORD);
    expect(must((await myTasks(rahulToken)).find((t) => t.id === site.id)).trackedMs).toBe(0);
    // "Not on a task" is always fine.
    expect((await pick(farah.accessToken, null)).statusCode).toBe(200);
  });

  it('stores the session end as the entry end when a break ended the time first', async () => {
    await startWithAgent(farah.accessToken);
    await pick(farah.accessToken, logo.id);
    await jump(20);
    const breakAt = h.clock.now();
    await call('POST', '/api/v1/sessions/stop', farah.accessToken);
    await jump(30);
    await call('POST', `/api/v1/tasks/${logo.id}/status`, farah.accessToken, {
      status: 'COMPLETED',
    });
    const entry = await h.db.taskTimeEntry.findFirstOrThrow({ where: { taskId: logo.id } });
    expect(entry.endedAt?.toISOString()).toBe(breakAt.toISOString());
    expect(must((await myTasks(farah.accessToken)).find((t) => t.id === logo.id)).trackedMs).toBe(
      20 * MIN,
    );
  });

  it('refuses other people, other tasks and the wrong work type', async () => {
    const rahul = await h.registerEmployee({ email: 'rahul@example.com' });
    const rahulTask = await direct(rahul.userId, 'Rahul task');
    await startWithAgent(farah.accessToken);
    expect((await pick(farah.accessToken, rahulTask.id)).statusCode).toBe(404);
    // An office worker has no "Working on".
    const office = await call('GET', '/api/v1/me/working-on', rahul.accessToken);
    expect(office.statusCode).toBe(403);
    expect(office.json<{ error: { code: string } }>().error.code).toBe('NOT_FREELANCER');
    expect((await pick(rahul.accessToken, rahulTask.id)).statusCode).toBe(403);
    // The owner has no "Working on" either.
    expect((await call('GET', '/api/v1/me/working-on', owner)).statusCode).toBe(403);
  });

  it('works from the desktop agent with its device token', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email: 'farah@example.com',
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'windows',
          osVersion: '10',
          hostname: 'FARAH-PC',
          agentVersion: '0.8.0',
        },
      },
    });
    const { deviceToken, config } = AgentLoginResponseSchema.parse(
      res.json<{ data: unknown }>().data,
    );
    expect(config.workType).toBe('FREELANCER');
    expect(config.restriction).toMatchObject({ mode: 'OFF', ownMode: 'OFF' });
    await call('POST', '/api/v1/sessions/start', deviceToken);
    const picked = await pick(deviceToken, logo.id);
    expect(picked.statusCode, picked.body).toBe(200);
    expect((await workingOn(deviceToken)).current?.taskId).toBe(logo.id);
  });

  it('prices: set by the owner only, seen by the freelancer, never by a sub-admin', async () => {
    const rahul = await h.registerEmployee({ email: 'rahul@example.com' });
    const lena = await h.registerEmployee({
      email: 'lena@example.com',
      body: { name: 'Lena Iyer', jobRoleId: h.role('backend_developer').id },
    });
    const development = await h.db.department.findFirstOrThrow({ where: { name: 'Development' } });
    await call('PUT', `/api/v1/employees/${lena.userId}/sub-admin`, owner, {
      departmentIds: [development.id],
    });

    const set = await call('PUT', `/api/v1/tasks/${logo.id}/price`, owner, { price: 5000 });
    expect(set.statusCode, set.body).toBe(200);
    expect(TaskSchema.parse(set.json<{ data: unknown }>().data).price).toBe(5000);
    // Owner only.
    expect(
      (await call('PUT', `/api/v1/tasks/${logo.id}/price`, lena.accessToken, { price: 1 }))
        .statusCode,
    ).toBe(403);
    expect(
      (await call('PUT', `/api/v1/tasks/${logo.id}/price`, farah.accessToken, { price: 1 }))
        .statusCode,
    ).toBe(403);
    // Whole rupees, at most 1 crore.
    expect(
      (await call('PUT', `/api/v1/tasks/${logo.id}/price`, owner, { price: 10.5 })).statusCode,
    ).toBe(400);
    expect(
      (await call('PUT', `/api/v1/tasks/${logo.id}/price`, owner, { price: 10_000_001 }))
        .statusCode,
    ).toBe(400);

    expect(must((await myTasks(farah.accessToken)).find((t) => t.id === logo.id)).price).toBe(5000);
    expect((await boardTask(owner, logo.id)).price).toBe(5000);
    // The sub-admin sees Farah's task (their department) but never the price.
    const subAdminView = await boardTask(lena.accessToken, logo.id);
    expect(subAdminView.price).toBeNull();

    // Sent to someone else: the price agreed with Farah is cleared; the owner sets it again.
    await call('POST', `/api/v1/tasks/${logo.id}/assign`, owner, { assigneeId: rahul.userId });
    expect((await boardTask(owner, logo.id)).price).toBeNull();
    // A priced task of an office worker: they do not see the price.
    await call('PUT', `/api/v1/tasks/${logo.id}/price`, owner, { price: 3000 });
    expect((await boardTask(owner, logo.id)).price).toBe(3000);
    expect(must((await myTasks(rahul.accessToken)).find((t) => t.id === logo.id)).price).toBeNull();

    // Audited without the amount; any status (also completed) can be priced.
    const audits = await h.db.auditLog.findMany({ where: { action: 'task.price_changed' } });
    expect(audits.map((a) => a.meta)).toEqual(
      expect.arrayContaining([
        { hadPrice: false, hasPrice: true },
        { hadPrice: true, hasPrice: false, reason: 'reassigned' },
      ]),
    );
    expect(audits).toHaveLength(3);
    expect(JSON.stringify(audits.map((a) => a.meta))).not.toMatch(/5000|3000/);
    await call('POST', `/api/v1/tasks/${logo.id}/status`, rahul.accessToken, {
      status: 'COMPLETED',
    });
    const cleared = await call('PUT', `/api/v1/tasks/${logo.id}/price`, owner, { price: null });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(TaskSchema.parse(cleared.json<{ data: unknown }>().data).price).toBeNull();

    // The project page carries the owner's prices too.
    const project = await call('POST', '/api/v1/projects', owner, {
      title: 'Brand kit',
      summaryTechnical: 'Brand kit.',
      tasks: [
        {
          title: 'Icons',
          descriptionTechnical: 'Icons.',
          jobRoleId: null,
          priority: 'LOW',
          source: 'MANUAL',
        },
      ],
    });
    const detail = ProjectDetailSchema.parse(project.json<{ data: unknown }>().data);
    const icons = must(detail.tasks[0]);
    await call('PUT', `/api/v1/tasks/${icons.id}/price`, owner, { price: 1200 });
    const again = await call('GET', `/api/v1/projects/${detail.id}`, owner);
    expect(ProjectDetailSchema.parse(again.json<{ data: unknown }>().data).tasks[0]?.price).toBe(
      1200,
    );
  });
});
