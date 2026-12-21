import { randomUUID } from 'node:crypto';
import {
  ApiErrorSchema,
  MyTaskSchema,
  ProjectDetailSchema,
  ProjectSchema,
  TaskSchema,
  type ProjectDetail,
  type Task,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, createHarness, type Harness } from '../test/helpers';
import { mockLlm } from '../test/mock-llm';

const OWNER_WORDS = 'SECRET-OWNER-WORDS';

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing test fixture');
  return value;
}

/**
 * Phase 14: projects and tasks for sub-admins. Lena runs Development (backend developer).
 * Rahul is in Development, Sam in Graphics, Priya in Editing.
 */
describe('projects and tasks for sub-admins (Phase 14)', () => {
  let h: Harness;
  let llm: ReturnType<typeof mockLlm>;
  let owner: string;
  let lena: { userId: string; accessToken: string };
  let rahul: { userId: string; accessToken: string };
  let sam: { userId: string; accessToken: string };
  let priya: { userId: string; accessToken: string };
  let store: ProjectDetail;
  /** Direct tasks from the owner: to Rahul (Development) and to Sam (Graphics). */
  let rahulDirect: Task;
  let samDirect: Task;

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);
  const errorCode = (res: { json: <U>() => U }) => ApiErrorSchema.parse(res.json()).error.code;
  const dept = async (name: string) =>
    must((await h.db.department.findFirst({ where: { name } }))?.id);

  const directTask = async (token: string, assigneeId: string, title: string) =>
    call('POST', '/api/v1/tasks/direct', token, {
      assigneeId,
      textOriginal: `${title} ${OWNER_WORDS}`,
      title,
      descriptionTechnical: `${title}, technical.`,
      priority: 'MEDIUM',
    });
  const giveProject = (projectId: string, managerId: string | null, token = owner) =>
    call('PUT', `/api/v1/projects/${projectId}/manager`, token, { managerId });
  const board = async (token: string) => {
    const res = await call('GET', '/api/v1/tasks', token);
    expect(res.statusCode, res.body).toBe(200);
    return data(res, TaskSchema.array());
  };
  const taskOf = (detail: ProjectDetail, title: string) =>
    must(detail.tasks.find((t) => t.title === title));

  beforeEach(async () => {
    llm = mockLlm();
    h = await createHarness({ llm });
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
    priya = await h.registerEmployee({
      email: 'priya@example.com',
      body: { name: 'Priya Patel', jobRoleId: h.role('editor').id },
    });
    const granted = await call('PUT', `/api/v1/employees/${lena.userId}/sub-admin`, owner, {
      departmentIds: [await dept('Development')],
    });
    expect(granted.statusCode, granted.body).toBe(200);

    const created = await call('POST', '/api/v1/projects', owner, {
      title: 'Clothing store',
      briefOriginal: `Ek store banana hai. ${OWNER_WORDS}`,
      summaryTechnical: 'Online store.',
      tasks: [
        {
          title: 'Cart page',
          descriptionTechnical: 'Build the cart.',
          jobRoleId: h.role('frontend_developer').id,
          priority: 'HIGH',
          source: 'AI_BREAKDOWN',
        },
        {
          title: 'Banner',
          descriptionTechnical: 'Homepage banner.',
          jobRoleId: h.role('graphic_designer').id,
          priority: 'LOW',
          source: 'MANUAL',
        },
      ],
    });
    expect(created.statusCode, created.body).toBe(201);
    store = data(created, ProjectDetailSchema);
    rahulDirect = data(await directTask(owner, rahul.userId, 'API docs'), TaskSchema);
    samDirect = data(await directTask(owner, sam.userId, 'Logo'), TaskSchema);
  });

  it('sees only tasks of their departments until the owner gives them a project', async () => {
    expect(
      data(await call('GET', '/api/v1/projects', lena.accessToken), ProjectSchema.array()),
    ).toEqual([]);
    const res = await call('GET', `/api/v1/projects/${store.id}`, lena.accessToken);
    expect(res.statusCode).toBe(404);
    // Rahul's task (Development) is in scope; Sam's (Graphics) is not.
    expect((await board(lena.accessToken)).map((t) => t.title)).toEqual(['API docs']);
    // The owner's own words stay with the owner.
    expect(must((await board(lena.accessToken))[0]).descriptionOriginal).toBeNull();
    expect(
      (await board(owner)).find((t) => t.id === rahulDirect.id)?.descriptionOriginal,
    ).toContain(OWNER_WORDS);
    // Another department's task looks like a missing one.
    for (const [method, url, payload] of [
      ['PATCH', `/api/v1/tasks/${samDirect.id}`, { title: 'Changed' }],
      ['POST', `/api/v1/tasks/${samDirect.id}/assign`, { assigneeId: rahul.userId }],
      ['DELETE', `/api/v1/tasks/${samDirect.id}`, undefined],
      ['PATCH', `/api/v1/projects/${store.id}`, { title: 'Changed' }],
      [
        'POST',
        `/api/v1/projects/${store.id}/tasks`,
        {
          title: 'More',
          descriptionTechnical: 'More work.',
          jobRoleId: null,
          priority: 'LOW',
          source: 'MANUAL',
        },
      ],
    ] as const) {
      const out = await call(method, url, lena.accessToken, payload);
      expect(out.statusCode, `${method} ${url}`).toBe(404);
    }
  });

  it("a project given to them is visible whole, the owner's brief stays hidden", async () => {
    const res = await giveProject(store.id, lena.userId);
    expect(res.statusCode, res.body).toBe(200);
    expect(data(res, ProjectDetailSchema)).toMatchObject({
      managerId: lena.userId,
      managerName: 'Lena Iyer',
    });

    const list = data(
      await call('GET', '/api/v1/projects', lena.accessToken),
      ProjectSchema.array(),
    );
    expect(list.map((p) => p.title)).toEqual(['Clothing store']);
    const detail = data(
      await call('GET', `/api/v1/projects/${store.id}`, lena.accessToken),
      ProjectDetailSchema,
    );
    // Every task, the Graphics banner too (decided 2026-12-10).
    expect(detail.tasks.map((t) => t.title)).toEqual(['Cart page', 'Banner']);
    expect(detail.briefOriginal).toBeNull();
    expect(detail.counts.UNASSIGNED).toBe(2);
    // The owner still sees the brief.
    const ownerView = data(
      await call('GET', `/api/v1/projects/${store.id}`, owner),
      ProjectDetailSchema,
    );
    expect(ownerView.briefOriginal).toContain(OWNER_WORDS);

    // Audited, and both pages refresh.
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'project.manager_changed' },
    });
    expect(audit.meta).toEqual({ from: null, to: lena.userId });
  });

  it('sends only to their departments and themselves (checked on the server)', async () => {
    await giveProject(store.id, lena.userId);
    const cart = taskOf(store, 'Cart page');
    const banner = taskOf(store, 'Banner');

    const ok = await call('POST', `/api/v1/tasks/${cart.id}/assign`, lena.accessToken, {
      assigneeId: rahul.userId,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(data(ok, TaskSchema)).toMatchObject({ assigneeId: rahul.userId, status: 'PENDING' });

    // Sam is a real, active employee, but in Graphics.
    for (const target of [sam.userId, priya.userId, randomUUID()]) {
      const out = await call('POST', `/api/v1/tasks/${banner.id}/assign`, lena.accessToken, {
        assigneeId: target,
      });
      expect(out.statusCode).toBe(400);
      expect(errorCode(out)).toBe('INVALID_ASSIGNEE');
    }
    expect(await h.db.task.count({ where: { id: banner.id, assigneeId: null } })).toBe(1);

    // To themselves is fine.
    const self = await call('POST', `/api/v1/tasks/${banner.id}/assign`, lena.accessToken, {
      assigneeId: lena.userId,
    });
    expect(self.statusCode, self.body).toBe(200);

    // A reassign of the owner's task to someone outside their departments is refused too.
    const away = await call('POST', `/api/v1/tasks/${rahulDirect.id}/assign`, lena.accessToken, {
      assigneeId: sam.userId,
    });
    expect(away.statusCode).toBe(400);

    // The owner can still send anywhere.
    const byOwner = await call('POST', `/api/v1/tasks/${banner.id}/assign`, owner, {
      assigneeId: sam.userId,
    });
    expect(byOwner.statusCode, byOwner.body).toBe(200);
  });

  it('writes direct tasks inside their departments; the employee sees who sent it', async () => {
    const before = await h.db.task.count();
    const refused = await directTask(lena.accessToken, sam.userId, 'Poster');
    expect(refused.statusCode).toBe(400);
    expect(errorCode(refused)).toBe('INVALID_ASSIGNEE');
    expect(await h.db.task.count()).toBe(before);

    const sent = await directTask(lena.accessToken, rahul.userId, 'Fix login');
    expect(sent.statusCode, sent.body).toBe(201);
    const task = data(sent, TaskSchema);
    // Their own words are theirs to read.
    expect(task.descriptionOriginal).toContain(OWNER_WORDS);
    expect(task.createdBy).toEqual({ name: 'Lena Iyer', owner: false });

    const mine = data(
      await call('GET', '/api/v1/tasks/mine', rahul.accessToken),
      MyTaskSchema.array(),
    );
    expect(mine.find((t) => t.title === 'Fix login')?.createdBy).toEqual({
      name: 'Lena Iyer',
      owner: false,
    });
    expect(mine.find((t) => t.title === 'API docs')?.createdBy.owner).toBe(true);
    // The owner sees the sub-admin's task on the board.
    expect((await board(owner)).some((t) => t.title === 'Fix login')).toBe(true);
    expect(h.events.taskAssigned.at(-1)).toMatchObject({ assigneeId: rahul.userId });
  });

  it('edits, adds and deletes in their scope; the edit is audited with their id', async () => {
    await giveProject(store.id, lena.userId);
    const announced: { taskId: string | null; projectId: string | null; userIds: string[] }[] = [];
    h.app.serviceContext.bus.on('work:changed', ({ taskId, projectId, userIds }) =>
      announced.push({ taskId, projectId, userIds }),
    );
    const cart = taskOf(store, 'Cart page');
    await call('POST', `/api/v1/tasks/${cart.id}/assign`, lena.accessToken, {
      assigneeId: rahul.userId,
    });

    // Several tasks at once: only in a project they run.
    const several = {
      tasks: [
        {
          title: 'Footer',
          descriptionTechnical: 'Build the footer.',
          jobRoleId: null,
          priority: 'LOW',
          source: 'AI_BREAKDOWN',
        },
      ],
    };
    const other = await h.db.project.create({
      data: {
        title: 'Not theirs',
        summaryTechnical: 'x',
        createdById: (await h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } })).id,
      },
    });
    const outside = await call(
      'POST',
      `/api/v1/projects/${other.id}/tasks/bulk`,
      lena.accessToken,
      several,
    );
    expect(outside.statusCode).toBe(404);
    expect(await h.db.task.count({ where: { projectId: other.id } })).toBe(0);

    const edit = await call('PATCH', `/api/v1/tasks/${cart.id}`, lena.accessToken, {
      priority: 'LOW',
    });
    expect(edit.statusCode, edit.body).toBe(200);
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'task.edited_after_sending' },
    });
    expect(audit.actorUserId).toBe(lena.userId);

    const renamed = await call('PATCH', `/api/v1/projects/${store.id}`, lena.accessToken, {
      title: 'Clothing store v2',
    });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(
      await h.db.auditLog.findFirstOrThrow({ where: { action: 'project.edited_by_sub_admin' } }),
    ).toMatchObject({ actorUserId: lena.userId, entityId: store.id, meta: { fields: ['title'] } });

    const added = await call('POST', `/api/v1/projects/${store.id}/tasks`, lena.accessToken, {
      title: 'Checkout',
      descriptionTechnical: 'Checkout flow.',
      jobRoleId: h.role('backend_developer').id,
      priority: 'MEDIUM',
      source: 'MANUAL',
    });
    expect(added.statusCode, added.body).toBe(201);
    const extra = data(added, TaskSchema);
    expect(extra.createdBy).toEqual({ name: 'Lena Iyer', owner: false });
    expect((await call('DELETE', `/api/v1/tasks/${extra.id}`, lena.accessToken)).statusCode).toBe(
      200,
    );
    // A sub-admin's edit of an unsent task and their delete are on record too.
    const banner = taskOf(store, 'Banner');
    const unsentEdit = await call('PATCH', `/api/v1/tasks/${banner.id}`, lena.accessToken, {
      priority: 'HIGH',
    });
    expect(unsentEdit.statusCode, unsentEdit.body).toBe(200);
    expect(
      await h.db.auditLog.findFirstOrThrow({ where: { action: 'task.edited_by_sub_admin' } }),
    ).toMatchObject({ actorUserId: lena.userId, entityId: banner.id });
    expect(
      await h.db.auditLog.findFirstOrThrow({ where: { action: 'task.deleted_by_sub_admin' } }),
    ).toMatchObject({
      actorUserId: lena.userId,
      entityId: extra.id,
      meta: { title: 'Checkout', projectId: store.id },
    });
    // Every write is announced (task:changed), so the owner's pages refresh at once.
    expect(announced).toEqual([
      { taskId: cart.id, projectId: store.id, userIds: [] },
      { taskId: null, projectId: store.id, userIds: [] },
      { taskId: extra.id, projectId: store.id, userIds: [] },
      { taskId: extra.id, projectId: store.id, userIds: [lena.userId] },
      { taskId: banner.id, projectId: store.id, userIds: [] },
    ]);

    // Their own task from the owner (in scope) can be passed on to Rahul.
    const own = data(await directTask(owner, lena.userId, 'Review PRs'), TaskSchema);
    const passed = await call('POST', `/api/v1/tasks/${own.id}/assign`, lena.accessToken, {
      assigneeId: rahul.userId,
    });
    expect(passed.statusCode, passed.body).toBe(200);
  });

  it('cannot edit a task the owner sent, also after passing it on; the owner can', async () => {
    await giveProject(store.id, lena.userId);
    const cart = taskOf(store, 'Cart page');
    const edit = (id: string, token: string) =>
      call('PATCH', `/api/v1/tasks/${id}`, token, { title: 'Changed' });
    const refused = async (id: string) => {
      const res = await edit(id, lena.accessToken);
      expect(res.statusCode, res.body).toBe(403);
      expect(errorCode(res)).toBe('OWNER_TASK');
    };
    const canEdit = async (id: string, token = lena.accessToken) =>
      must((await board(token)).find((t) => t.id === id)).canEdit;

    // A direct task from the owner: to an employee of theirs, and to the sub-admin.
    await refused(rahulDirect.id);
    expect(await canEdit(rahulDirect.id)).toBe(false);
    expect(await canEdit(rahulDirect.id, owner)).toBe(true);
    const own = data(await directTask(owner, lena.userId, 'Review PRs'), TaskSchema);
    expect(own.canEdit).toBe(true); // the owner's own answer
    await refused(own.id);

    // Passing it on still works, but does not make it theirs to edit.
    const passed = await call('POST', `/api/v1/tasks/${own.id}/assign`, lena.accessToken, {
      assigneeId: rahul.userId,
    });
    expect(passed.statusCode, passed.body).toBe(200);
    expect(data(passed, TaskSchema).canEdit).toBe(false);
    await refused(own.id);

    // An unsent project task is theirs to prepare, until the owner sends it.
    expect((await edit(cart.id, lena.accessToken)).statusCode).toBe(200);
    await call('POST', `/api/v1/tasks/${cart.id}/assign`, owner, { assigneeId: rahul.userId });
    await refused(cart.id);
    const detail = data(
      await call('GET', `/api/v1/projects/${store.id}`, lena.accessToken),
      ProjectDetailSchema,
    );
    expect(detail.tasks.map((t) => t.canEdit)).toEqual([false, true]);

    // A direct task they wrote and sent stays theirs.
    const theirs = data(await directTask(lena.accessToken, rahul.userId, 'Fix login'), TaskSchema);
    expect(theirs.canEdit).toBe(true);
    expect((await edit(theirs.id, lena.accessToken)).statusCode).toBe(200);

    // Nothing was written by the refused edits; the owner still edits everything.
    expect((await h.db.task.findUniqueOrThrow({ where: { id: own.id } })).title).toBe('Review PRs');
    expect((await edit(own.id, owner)).statusCode).toBe(200);
  });

  it('their own project is theirs to run; the owner can take it back', async () => {
    const created = await call('POST', '/api/v1/projects', lena.accessToken, {
      title: 'Payments API',
      briefOriginal: 'Payments chahiye.',
      summaryTechnical: 'UPI payments.',
      tasks: [
        {
          title: 'UPI callback',
          descriptionTechnical: 'Handle the UPI callback.',
          jobRoleId: h.role('backend_developer').id,
          priority: 'MEDIUM',
          source: 'MANUAL',
        },
      ],
    });
    expect(created.statusCode, created.body).toBe(201);
    const mine = data(created, ProjectDetailSchema);
    expect(mine).toMatchObject({ managerId: lena.userId, briefOriginal: 'Payments chahiye.' });
    expect(
      data(await call('GET', '/api/v1/projects', owner), ProjectSchema.array()).find(
        (p) => p.id === mine.id,
      ),
    ).toMatchObject({ managerName: 'Lena Iyer' });

    const back = await giveProject(mine.id, null);
    expect(back.statusCode, back.body).toBe(200);
    expect((await call('GET', `/api/v1/projects/${mine.id}`, lena.accessToken)).statusCode).toBe(
      404,
    );
    // The tasks they wrote in it leave with the project (security review): not listed, not
    // changeable, not on their Completion page.
    const callback = mine.tasks[0];
    expect(callback?.title).toBe('UPI callback');
    const id = callback?.id ?? '';
    for (const [method, url, body] of [
      ['PATCH', `/api/v1/tasks/${id}`, { priority: 'LOW' }],
      ['DELETE', `/api/v1/tasks/${id}`, undefined],
      ['POST', `/api/v1/tasks/${id}/assign`, { assigneeId: rahul.userId }],
    ] as const) {
      const res = await call(method, url, lena.accessToken, body);
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
    const listed = data(await call('GET', '/api/v1/tasks', lena.accessToken), TaskSchema.array());
    expect(listed.map((t) => t.id)).not.toContain(id);
    const completion = await call('GET', '/api/v1/completion', lena.accessToken);
    expect(completion.statusCode, completion.body).toBe(200);
    expect(
      (completion.json() as { data: { tasks: { id: string }[] } }).data.tasks.map((t) => t.id),
    ).not.toContain(id);
  });

  it('only the owner decides who runs a project, and only a sub-admin can', async () => {
    const changed: string[] = [];
    h.app.serviceContext.bus.on('team:access-changed', (e) => changed.push(e.userId));
    expect((await giveProject(store.id, lena.userId, lena.accessToken)).statusCode).toBe(403);
    expect((await giveProject(store.id, rahul.userId, rahul.accessToken)).statusCode).toBe(403);

    // Rahul has no sub-admin access; the owner account is not an employee.
    for (const id of [rahul.userId, randomUUID()]) {
      const res = await giveProject(store.id, id);
      expect(res.statusCode).toBe(400);
      expect(errorCode(res)).toBe('INVALID_MANAGER');
    }
    expect((await giveProject(randomUUID(), lena.userId)).statusCode).toBe(404);

    await giveProject(store.id, lena.userId);
    expect(changed).toEqual([lena.userId]);
    await giveProject(store.id, null);
    expect(changed).toEqual([lena.userId, lena.userId]);
    expect(await h.db.auditLog.count({ where: { action: 'project.manager_changed' } })).toBe(2);
  });

  it('loses everything at the next request when the access goes; Remove clears their projects', async () => {
    await giveProject(store.id, lena.userId);
    expect((await call('GET', '/api/v1/projects', lena.accessToken)).statusCode).toBe(200);

    await call('PUT', `/api/v1/employees/${lena.userId}/sub-admin`, owner, { departmentIds: [] });
    for (const [method, url] of [
      ['GET', '/api/v1/projects'],
      ['GET', `/api/v1/projects/${store.id}`],
      ['GET', '/api/v1/tasks'],
    ] as const) {
      expect((await call(method, url, lena.accessToken)).statusCode, url).toBe(403);
    }
    expect((await directTask(lena.accessToken, rahul.userId, 'Late')).statusCode).toBe(403);
    // Revoking keeps who runs the project (they get it back with the access) ...
    expect((await h.db.project.findUniqueOrThrow({ where: { id: store.id } })).managerId).toBe(
      lena.userId,
    );

    // ... removing the employee does not.
    const removed = await call('POST', `/api/v1/employees/${lena.userId}/deactivate`, owner);
    expect(removed.statusCode, removed.body).toBe(200);
    expect(
      (await h.db.project.findUniqueOrThrow({ where: { id: store.id } })).managerId,
    ).toBeNull();
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'employee.deactivated' },
    });
    expect(audit.meta).toMatchObject({ projectsUnmanaged: 1 });
  });

  it('uses the AI breakdown and the task translation (same per-user limit)', async () => {
    llm.answers.push(
      JSON.stringify({
        projectTitle: 'Store',
        technicalSummary: 'Online store.',
        clarifyingQuestions: [],
        tasks: [
          {
            title: 'Cart',
            description: 'Build it.',
            roleKey: 'frontend_developer',
            priority: 'HIGH',
          },
        ],
      }),
      JSON.stringify({ title: 'Fix login', description: 'Fix the login bug.' }),
    );
    const breakdown = await call('POST', '/api/v1/ai/breakdown', lena.accessToken, {
      brief: 'Ek online store banana hai jaha log kapde khareed sake.',
    });
    expect(breakdown.statusCode, breakdown.body).toBe(200);
    const translate = await call('POST', '/api/v1/ai/translate-task', lena.accessToken, {
      text: 'Login theek karo',
      jobRoleId: h.role('frontend_developer').id,
    });
    expect(translate.statusCode, translate.body).toBe(200);
    // A plain employee and the update translation stay closed.
    expect(
      (
        await call('POST', '/api/v1/ai/breakdown', rahul.accessToken, {
          brief: 'Ek store banao jaldi se.',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call('POST', '/api/v1/ai/translate-update', lena.accessToken, {
          text: 'Fixed the API.',
        })
      ).statusCode,
    ).toBe(403);
  });
});
