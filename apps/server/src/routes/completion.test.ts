import { randomUUID } from 'node:crypto';
import {
  CompletionResultSchema,
  ProjectDetailSchema,
  TaskSchema,
  type CompletionResult,
  type ProjectDetail,
  type TaskStatusCounts,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing test fixture');
  return value;
}

/**
 * Phase 14, GET /completion. Lena runs Development. Rahul is in Development, Sam in Graphics.
 * The owner's "Clothing store": Cart (Rahul, completed after 2 h), Banner (Sam), Checkout (not
 * sent). A direct task "API docs" to Rahul.
 */
describe('completion (Phase 14)', () => {
  let h: Harness;
  let owner: string;
  let lena: { userId: string; accessToken: string };
  let rahul: { userId: string; accessToken: string };
  let sam: { userId: string; accessToken: string };
  let store: ProjectDetail;
  let developmentId: string;
  let graphicsId: string;

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  const completion = async (token: string, query = ''): Promise<CompletionResult> => {
    const res = await call('GET', `/api/v1/completion${query}`, token);
    expect(res.statusCode, res.body).toBe(200);
    return CompletionResultSchema.parse(res.json<{ data: unknown }>().data);
  };
  const titles = (r: CompletionResult) => r.tasks.map((t) => t.title).sort();
  const taskId = (title: string) => must(store.tasks.find((t) => t.title === title)).id;
  /** "Completion numbers match the task statuses": the counts are a tally of the list. */
  const expectCountsMatchList = (r: CompletionResult) => {
    const tally: TaskStatusCounts = {
      UNASSIGNED: 0,
      PENDING: 0,
      IN_PROGRESS: 0,
      BLOCKED: 0,
      COMPLETED: 0,
    };
    for (const t of r.tasks) tally[t.status] += 1;
    expect(r.summary.counts).toEqual(tally);
    expect(r.summary.total).toBe(r.tasks.length);
  };

  beforeEach(async () => {
    h = await createHarness();
    rahul = await h.registerEmployee();
    owner = await h.ownerToken();
    lena = await h.registerEmployee({
      email: 'lena@example.com',
      body: { name: 'Lena Iyer', jobRoleId: h.role('backend_developer').id },
    });
    sam = await h.registerEmployee({
      email: 'sam@example.com',
      body: { name: 'Sam Rao', jobRoleId: h.role('graphic_designer').id },
    });
    developmentId = (await h.db.department.findFirstOrThrow({ where: { name: 'Development' } })).id;
    graphicsId = (await h.db.department.findFirstOrThrow({ where: { name: 'Graphics' } })).id;
    await call('PUT', `/api/v1/employees/${lena.userId}/sub-admin`, owner, {
      departmentIds: [developmentId],
    });

    const task = (title: string, role: string) => ({
      title,
      descriptionTechnical: `${title}.`,
      jobRoleId: h.role(role).id,
      priority: 'MEDIUM',
      source: 'MANUAL',
    });
    const created = await call('POST', '/api/v1/projects', owner, {
      title: 'Clothing store',
      summaryTechnical: 'Online store.',
      tasks: [
        task('Cart', 'frontend_developer'),
        task('Banner', 'graphic_designer'),
        task('Checkout', 'backend_developer'),
      ],
    });
    store = ProjectDetailSchema.parse(created.json<{ data: unknown }>().data);
    await call('POST', `/api/v1/tasks/${taskId('Cart')}/assign`, owner, {
      assigneeId: rahul.userId,
    });
    await call('POST', `/api/v1/tasks/${taskId('Banner')}/assign`, owner, {
      assigneeId: sam.userId,
    });
    const direct = await call('POST', '/api/v1/tasks/direct', owner, {
      assigneeId: rahul.userId,
      textOriginal: 'API docs likho',
      title: 'API docs',
      descriptionTechnical: 'Write the API docs.',
      priority: 'LOW',
    });
    TaskSchema.parse(direct.json<{ data: unknown }>().data);

    // Rahul starts the cart and completes it two hours after it was sent.
    await call('POST', `/api/v1/tasks/${taskId('Cart')}/status`, rahul.accessToken, {
      status: 'IN_PROGRESS',
    });
    h.clock.advanceMinutes(120);
    // Access tokens last 15 minutes: everyone signs in again after the jump.
    owner = await h.ownerToken();
    rahul.accessToken = await h.login('rahul@example.com', EMPLOYEE_PASSWORD);
    lena.accessToken = await h.login('lena@example.com', EMPLOYEE_PASSWORD);
    sam.accessToken = await h.login('sam@example.com', EMPLOYEE_PASSWORD);
    const doneRes = await call(
      'POST',
      `/api/v1/tasks/${taskId('Cart')}/status`,
      rahul.accessToken,
      {
        status: 'COMPLETED',
      },
    );
    expect(doneRes.statusCode, doneRes.body).toBe(200);
  });

  it('the owner sees every task; the numbers match the statuses', async () => {
    const r = await completion(owner);
    expect(r.viewer).toBe('OWNER');
    expect(titles(r)).toEqual(['API docs', 'Banner', 'Cart', 'Checkout']);
    expect(r.summary).toEqual({
      counts: { UNASSIGNED: 1, PENDING: 2, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 1 },
      total: 4,
      percentDone: 25,
      avgDoneSec: 2 * 3600,
    });
    expectCountsMatchList(r);
    expect(r.projects).toEqual([
      expect.objectContaining({ id: store.id, title: 'Clothing store', total: 3, percentDone: 33 }),
    ]);
    const cart = must(r.tasks.find((t) => t.title === 'Cart'));
    expect(cart).toMatchObject({
      status: 'COMPLETED',
      doneSec: 7200,
      assigneeName: 'Rahul Sharma',
      department: 'Development',
    });
    // An unsent task belongs to its job role's department.
    expect(r.tasks.find((t) => t.title === 'Checkout')).toMatchObject({
      status: 'UNASSIGNED',
      department: 'Development',
      assigneeId: null,
    });
    expect(r.options.departments.map((d) => d.name)).toEqual(['Development', 'Graphics']);
    expect(r.options.employees.map((e) => e.name)).toEqual(['Rahul Sharma', 'Sam Rao']);
    expect(r.truncated).toBe(false);
  });

  it('filters by department, employee, project and status', async () => {
    expect(titles(await completion(owner, `?departmentId=${graphicsId}`))).toEqual(['Banner']);
    expect(titles(await completion(owner, `?employeeId=${rahul.userId}`))).toEqual([
      'API docs',
      'Cart',
    ]);
    expect(titles(await completion(owner, `?projectId=${store.id}`))).toEqual([
      'Banner',
      'Cart',
      'Checkout',
    ]);
    expect(titles(await completion(owner, '?status=COMPLETED'))).toEqual(['Cart']);
    expect(titles(await completion(owner, '?status=UNASSIGNED'))).toEqual(['Checkout']);
    const pending = await completion(owner, '?status=PENDING');
    expect(titles(pending)).toEqual(['API docs', 'Banner']);
    expect(pending.summary.percentDone).toBe(0);
    expect((await call('GET', '/api/v1/completion?status=DONE', owner)).statusCode).toBe(400);
    expect((await call('GET', '/api/v1/completion?month=2026-13', owner)).statusCode).toBe(400);
  });

  it('a month: completed in it, plus open work created by its end', async () => {
    // The clock is in October 2026 (IST).
    const october = await completion(owner, '?month=2026-10');
    expect(october.month).toBe('2026-10');
    expect(titles(october)).toEqual(['API docs', 'Banner', 'Cart', 'Checkout']);
    // November: the open tasks are still open work; the cart was finished in October.
    const november = await completion(owner, '?month=2026-11');
    expect(titles(november)).toEqual(['API docs', 'Banner', 'Checkout']);
    expect(november.summary.counts.COMPLETED).toBe(0);
    expect(november.summary.avgDoneSec).toBeNull();
    // Before anything existed.
    const september = await completion(owner, '?month=2026-09');
    expect(september.summary).toMatchObject({ total: 0, percentDone: 0 });
    expect(september.projects).toEqual([]);
  });

  it('a sub-admin sees their departments, then the whole project they are given', async () => {
    const before = await completion(lena.accessToken);
    expect(before.viewer).toBe('MANAGER');
    expect(titles(before)).toEqual(['API docs', 'Cart']);
    expect(before.projects).toEqual([expect.objectContaining({ id: store.id, total: 1 })]);
    expect(before.options.departments).toEqual([{ id: developmentId, name: 'Development' }]);
    expectCountsMatchList(before);
    // Filters only narrow their scope: another department matches nothing.
    const other = await completion(lena.accessToken, `?departmentId=${graphicsId}`);
    expect(other.tasks).toEqual([]);
    expect(other.summary.total).toBe(0);

    await call('PUT', `/api/v1/projects/${store.id}/manager`, owner, { managerId: lena.userId });
    const after = await completion(lena.accessToken);
    expect(titles(after)).toEqual(['API docs', 'Banner', 'Cart', 'Checkout']);
    expect(after.projects).toEqual([
      expect.objectContaining({
        id: store.id,
        total: 3,
        percentDone: 33,
        managerName: 'Lena Iyer',
      }),
    ]);
    // The whole project brings its other departments into the choices.
    expect(after.options.departments.map((d) => d.name)).toEqual(['Development', 'Graphics']);
    expectCountsMatchList(after);

    // Revoked: back to their own tasks only (none here), at the next request.
    await call('PUT', `/api/v1/employees/${lena.userId}/sub-admin`, owner, { departmentIds: [] });
    const revoked = await completion(lena.accessToken);
    expect(revoked.viewer).toBe('EMPLOYEE');
    expect(revoked.tasks).toEqual([]);
  });

  it('an employee sees only their own tasks', async () => {
    const r = await completion(rahul.accessToken);
    expect(r.viewer).toBe('EMPLOYEE');
    expect(titles(r)).toEqual(['API docs', 'Cart']);
    expect(r.summary.percentDone).toBe(50);
    expect(r.options.departments).toEqual([{ id: developmentId, name: 'Development' }]);
    expect(r.options.employees).toEqual([]);
    expect(r.options.projects).toEqual([{ id: store.id, name: 'Clothing store' }]);
    expect(r.projects).toEqual([
      expect.objectContaining({ id: store.id, total: 1, percentDone: 100 }),
    ]);
    expect(titles(await completion(sam.accessToken))).toEqual(['Banner']);
    // Another employee's id matches nothing (their tasks never leave the server).
    for (const id of [sam.userId, randomUUID()]) {
      const other = await completion(rahul.accessToken, `?employeeId=${id}`);
      expect(other.tasks).toEqual([]);
      expect(other.summary.total).toBe(0);
    }
    expect(titles(await completion(rahul.accessToken, `?employeeId=${rahul.userId}`))).toEqual([
      'API docs',
      'Cart',
    ]);
  });

  it('needs a sign-in', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/api/v1/completion' })).statusCode).toBe(401);
  });
});
