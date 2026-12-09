import {
  AlertPageSchema,
  ApiErrorSchema,
  DepartmentSchema,
  EmployeeSchema,
  LiveListSchema,
  OpenAlertCountSchema,
  TeamAccessSchema,
  TeamMemberSchema,
  type Department,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDataAccess } from '../repositories';
import { runSeed } from '../services/seed.service';
import { fakePushSender } from '../test/fake-push';
import { bearer, createHarness, OWNER, type Harness } from '../test/helpers';

const FCM = 'https://fcm.googleapis.com/fcm/send/sub-admin';
const KEYS = {
  p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
  auth: 'tBHItJI5svbpez7KI4CCXg',
};

describe('departments and sub-admins (Phase 13)', () => {
  let h: Harness;
  let owner: string;
  /** Rahul: frontend developer (Development). Priya: editor (Editing). Sam: graphic designer. */
  let rahul: { userId: string; accessToken: string };
  let priya: { userId: string; accessToken: string };
  let sam: { userId: string; accessToken: string };

  async function setup(push?: ReturnType<typeof fakePushSender>) {
    h = await createHarness(push ? { push: push.sender } : {});
    rahul = await h.registerEmployee();
    owner = await h.ownerToken();
    priya = await h.registerEmployee({
      email: 'priya@example.com',
      body: { name: 'Priya Patel', jobRoleId: h.role('editor').id },
    });
    sam = await h.registerEmployee({
      email: 'sam@example.com',
      body: { name: 'Sam Rao', jobRoleId: h.role('graphic_designer').id },
    });
  }
  beforeEach(async () => setup());

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);
  const departments = async (): Promise<Department[]> =>
    data(await call('GET', '/api/v1/departments', owner), DepartmentSchema.array());
  const dept = async (name: string): Promise<Department> => {
    const found = (await departments()).find((d) => d.name === name);
    if (!found) throw new Error(`No department ${name}`);
    return found;
  };
  const makeSubAdmin = (userId: string, departmentIds: string[]) =>
    call('PUT', `/api/v1/employees/${userId}/sub-admin`, owner, { departmentIds });
  const idleAlert = async (token: string, extra: { score?: number } = {}) => {
    await call('POST', '/api/v1/sessions/start', token);
    const res = await call('POST', '/api/v1/agent/idle-event', token, {
      at: h.clock.now().toISOString(),
      reason: 'NO_FACE',
      ...extra,
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ data: { alertId: string } }>().data.alertId;
  };

  it('seeds Development, Graphics and Editing with the job roles, once', async () => {
    const list = await departments();
    expect(list.map((d) => d.name)).toEqual(['Development', 'Editing', 'Graphics']);
    const dev = await dept('Development');
    expect(dev.jobRoleIds.sort()).toEqual(
      ['frontend_developer', 'backend_developer', 'ai_developer', 'fullstack_developer']
        .map((k) => h.role(k).id)
        .sort(),
    );
    expect(dev).toMatchObject({ archived: false, employeeCount: 1, managers: [] });

    // A renamed role and a moved role survive the next seed.
    const editing = await dept('Editing');
    await call('PATCH', `/api/v1/job-roles/${h.role('graphic_designer').id}`, owner, {
      label: 'Designer',
      departmentId: editing.id,
    });
    const again = await runSeed(
      createDataAccess(h.db),
      { ownerEmail: OWNER.email, ownerName: 'Test Owner', ownerPassword: OWNER.password },
      h.clock.now(),
    );
    expect(again.departments).toBe('exists');
    const role = await h.db.jobRole.findUniqueOrThrow({ where: { key: 'graphic_designer' } });
    expect(role).toMatchObject({ label: 'Designer', departmentId: editing.id });
  });

  it('the owner adds, renames, archives and brings back a department (audited)', async () => {
    const created = await call('POST', '/api/v1/departments', owner, { name: 'Field' });
    expect(created.statusCode, created.body).toBe(201);
    const field = data(created, DepartmentSchema);
    expect(field).toMatchObject({ name: 'Field', archived: false, jobRoleIds: [] });

    const dup = await call('POST', '/api/v1/departments', owner, { name: 'field' });
    expect(dup.statusCode).toBe(409);
    expect(ApiErrorSchema.parse(dup.json()).error.code).toBe('DEPARTMENT_EXISTS');
    expect((await call('POST', '/api/v1/departments', owner, { name: 'x' })).statusCode).toBe(400);

    const renamed = await call('PATCH', `/api/v1/departments/${field.id}`, owner, {
      name: 'Field work',
    });
    expect(data(renamed, DepartmentSchema).name).toBe('Field work');
    const clash = await call('PATCH', `/api/v1/departments/${field.id}`, owner, {
      name: 'graphics',
    });
    expect(ApiErrorSchema.parse(clash.json()).error.code).toBe('DEPARTMENT_EXISTS');

    // Development still has Rahul: it cannot be archived.
    const dev = await dept('Development');
    const busy = await call('PATCH', `/api/v1/departments/${dev.id}`, owner, { archived: true });
    expect(busy.statusCode).toBe(409);
    expect(ApiErrorSchema.parse(busy.json()).error.code).toBe('DEPARTMENT_NOT_EMPTY');

    const archived = await call('PATCH', `/api/v1/departments/${field.id}`, owner, {
      archived: true,
    });
    expect(data(archived, DepartmentSchema).archived).toBe(true);
    const back = await call('PATCH', `/api/v1/departments/${field.id}`, owner, {
      archived: false,
    });
    expect(data(back, DepartmentSchema).archived).toBe(false);

    const audit = await h.db.auditLog.findMany({
      where: { entity: 'department' },
      orderBy: { at: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual([
      'department.created',
      'department.updated',
      'department.updated',
      'department.updated',
    ]);
    expect(
      (await call('PATCH', `/api/v1/departments/${field.id}`, priya.accessToken, { name: 'Hi' }))
        .statusCode,
    ).toBe(403);
  });

  it('moving a job role moves its employees; archived or unknown departments are refused', async () => {
    const graphics = await dept('Graphics');
    const frontend = h.role('frontend_developer').id;
    const moved = await call('PATCH', `/api/v1/job-roles/${frontend}`, owner, {
      departmentId: graphics.id,
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const inGraphics = data(
      await call('GET', `/api/v1/employees?departmentId=${graphics.id}`, owner),
      EmployeeSchema.array(),
    );
    expect(inGraphics.map((e) => e.name).sort()).toEqual(['Rahul Sharma', 'Sam Rao']);

    const field = data(
      await call('POST', '/api/v1/departments', owner, { name: 'Field' }),
      DepartmentSchema,
    );
    await call('PATCH', `/api/v1/departments/${field.id}`, owner, { archived: true });
    for (const departmentId of [field.id, '00000000-0000-4000-8000-000000000000']) {
      const res = await call('PATCH', `/api/v1/job-roles/${frontend}`, owner, { departmentId });
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('UNKNOWN_DEPARTMENT');
    }
    // A new role can be put in a department straight away.
    const created = await call('POST', '/api/v1/job-roles', owner, {
      key: 'video_editor',
      label: 'Video Editor',
      departmentId: (await dept('Editing')).id,
    });
    expect(created.statusCode, created.body).toBe(201);
  });

  it('a sub-admin sees the employees, live status and hours of their departments only', async () => {
    const editing = await dept('Editing');
    const granted = await makeSubAdmin(rahul.userId, [editing.id]);
    expect(granted.statusCode, granted.body).toBe(200);
    expect(data(granted, EmployeeSchema).managedDepartmentIds).toEqual([editing.id]);
    expect((await dept('Editing')).managers).toEqual([
      { userId: rahul.userId, name: 'Rahul Sharma' },
    ]);

    const token = rahul.accessToken;
    expect(data(await call('GET', '/api/v1/me/team', token), TeamAccessSchema)).toEqual({
      departments: [{ id: editing.id, name: 'Editing' }],
    });
    const members = await call('GET', '/api/v1/team/members', token);
    expect(data(members, TeamMemberSchema.array())).toEqual([
      {
        id: priya.userId,
        name: 'Priya Patel',
        email: 'priya@example.com',
        jobRoleId: h.role('editor').id,
        jobRole: 'Editor',
        departmentId: editing.id,
        department: 'Editing',
      },
    ]);
    // Never phone numbers, device mode or face data.
    expect(members.body).not.toMatch(/phone|deviceMode|face|emergency/i);
    expect((await call('GET', `/api/v1/team/members/${sam.userId}`, token)).statusCode).toBe(404);
    expect(
      (await call('GET', `/api/v1/team/members?departmentId=${(await dept('Graphics')).id}`, token))
        .statusCode,
    ).toBe(404);

    const live = data(await call('GET', '/api/v1/team/live', token), LiveListSchema);
    expect(live.employees.map((e) => e.name)).toEqual(['Priya Patel']);
    expect(live.employees[0]?.departmentId).toBe(editing.id);

    expect(
      (await call('GET', `/api/v1/reports/hours?userId=${priya.userId}`, token)).statusCode,
    ).toBe(200);
    expect(
      (await call('GET', `/api/v1/reports/hours/today?userId=${priya.userId}`, token)).statusCode,
    ).toBe(200);
    expect(
      (await call('GET', `/api/v1/reports/hours?userId=${sam.userId}`, token)).statusCode,
    ).toBe(404);
    // Their own hours still work.
    expect((await call('GET', '/api/v1/reports/hours', token)).statusCode).toBe(200);
    // Owner-only routes stay owner-only.
    for (const url of [
      `/api/v1/employees/${priya.userId}`,
      `/api/v1/employees/${priya.userId}/photo`,
      '/api/v1/live',
      '/api/v1/alerts',
      '/api/v1/departments',
    ]) {
      expect((await call('GET', url, token)).statusCode, url).toBe(403);
    }
  });

  it('team alerts: only their departments, acknowledged in scope', async () => {
    await makeSubAdmin(rahul.userId, [(await dept('Editing')).id]);
    const priyaAlert = await idleAlert(priya.accessToken);
    const samAlert = await idleAlert(sam.accessToken);
    await h.drain();
    expect(h.events.alertsCreated.map((e) => e.alert.departmentId)).toEqual([
      (await dept('Editing')).id,
      (await dept('Graphics')).id,
    ]);

    const token = rahul.accessToken;
    const page = data(await call('GET', '/api/v1/team/alerts', token), AlertPageSchema);
    expect(page.items.map((a) => a.id)).toEqual([priyaAlert]);
    expect(
      data(await call('GET', '/api/v1/team/alerts/open-count', token), OpenAlertCountSchema),
    ).toEqual({ count: 1 });

    expect((await call('PATCH', `/api/v1/team/alerts/${samAlert}/ack`, token)).statusCode).toBe(
      404,
    );
    const acked = await call('PATCH', `/api/v1/team/alerts/${priyaAlert}/ack`, token);
    expect(acked.statusCode, acked.body).toBe(200);
    const row = await h.db.alert.findUniqueOrThrow({ where: { id: priyaAlert } });
    expect(row.ownerAckById).toBe(rahul.userId);
    // Sam's alert is still open for the owner.
    expect(await h.db.alert.count({ where: { id: samAlert, ownerAckAt: null } })).toBe(1);

    // Ack-all stays inside the departments too.
    h.clock.advanceMinutes(10);
    await idleAlert(priya.accessToken);
    const all = await call('POST', '/api/v1/team/alerts/ack-all', token, {
      upTo: h.clock.now().toISOString(),
    });
    expect(all.json<{ data: { acknowledged: number } }>().data.acknowledged).toBe(1);
    expect(await h.db.alert.count({ where: { ownerAckAt: null } })).toBe(1);
  });

  it('an employee without access gets 403; a revoke works at the next request', async () => {
    const changed: string[] = [];
    h.app.serviceContext.bus.on('team:access-changed', (e) => changed.push(e.userId));
    expect((await call('GET', '/api/v1/team/live', priya.accessToken)).statusCode).toBe(403);
    expect(data(await call('GET', '/api/v1/me/team', priya.accessToken), TeamAccessSchema)).toEqual(
      { departments: [] },
    );
    expect(
      (await call('GET', `/api/v1/reports/hours?userId=${sam.userId}`, priya.accessToken))
        .statusCode,
    ).toBe(403);

    await makeSubAdmin(priya.userId, [(await dept('Graphics')).id]);
    expect((await call('GET', '/api/v1/team/live', priya.accessToken)).statusCode).toBe(200);
    // The same list again changes nothing.
    await makeSubAdmin(priya.userId, [(await dept('Graphics')).id]);
    await makeSubAdmin(priya.userId, []);
    expect((await call('GET', '/api/v1/team/live', priya.accessToken)).statusCode).toBe(403);
    expect(changed).toEqual([priya.userId, priya.userId]);
    expect(
      (
        await h.db.auditLog.findMany({
          where: { action: 'employee.sub_admin_changed' },
          orderBy: { at: 'asc' },
        })
      ).map((a) => a.meta),
    ).toEqual([
      { added: [(await dept('Graphics')).id], removed: [], pushSubscriptionsRemoved: 0 },
      { added: [], removed: [(await dept('Graphics')).id], pushSubscriptionsRemoved: 0 },
    ]);
    // Only the owner can give access.
    expect(
      (
        await call('PUT', `/api/v1/employees/${priya.userId}/sub-admin`, rahul.accessToken, {
          departmentIds: [],
        })
      ).statusCode,
    ).toBe(403);
  });

  it('removing a sub-admin removes their access; Bring back does not give it back', async () => {
    await makeSubAdmin(rahul.userId, [(await dept('Editing')).id]);
    const removed = await call('POST', `/api/v1/employees/${rahul.userId}/deactivate`, owner);
    expect(data(removed, EmployeeSchema)).toMatchObject({
      status: 'DEACTIVATED',
      managedDepartmentIds: [],
    });
    expect(await h.db.departmentManager.count()).toBe(0);
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'employee.deactivated' },
    });
    expect(audit.meta).toMatchObject({ subAdminAccessRemoved: 1 });
    const refused = await makeSubAdmin(rahul.userId, [(await dept('Editing')).id]);
    expect(ApiErrorSchema.parse(refused.json()).error.code).toBe('EMPLOYEE_REMOVED');

    await call('POST', `/api/v1/employees/${rahul.userId}/reactivate`, owner);
    const token = await h.login('rahul@example.com', 'Strong-Employee-Pw-42');
    expect((await call('GET', '/api/v1/team/live', token)).statusCode).toBe(403);
  });

  it('an archived department pauses its sub-admins; it cannot be given', async () => {
    const field = data(
      await call('POST', '/api/v1/departments', owner, { name: 'Field' }),
      DepartmentSchema,
    );
    await makeSubAdmin(rahul.userId, [field.id]);
    expect((await call('GET', '/api/v1/team/live', rahul.accessToken)).statusCode).toBe(200);
    await call('PATCH', `/api/v1/departments/${field.id}`, owner, { archived: true });
    expect((await call('GET', '/api/v1/team/live', rahul.accessToken)).statusCode).toBe(403);
    const res = await makeSubAdmin(priya.userId, [field.id]);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('UNKNOWN_DEPARTMENT');
    await call('PATCH', `/api/v1/departments/${field.id}`, owner, { archived: false });
    expect((await call('GET', '/api/v1/team/live', rahul.accessToken)).statusCode).toBe(200);
  });

  it('live status changes carry the department, so they reach its sub-admins', async () => {
    await call('POST', '/api/v1/sessions/start', priya.accessToken);
    await h.drain();
    const editing = await dept('Editing');
    expect(h.events.statusChanged.filter((e) => e.userId === priya.userId).at(-1)).toMatchObject({
      departmentId: editing.id,
      status: 'WORKING',
    });
  });

  it('a sub-admin never sees or closes alerts about themselves; the owner sees who did', async () => {
    // Rahul (Development) is a sub-admin of his own department and of Editing.
    await makeSubAdmin(rahul.userId, [(await dept('Development')).id, (await dept('Editing')).id]);
    const ownAlert = await idleAlert(rahul.accessToken);
    const priyaAlert = await idleAlert(priya.accessToken, { score: 0.71 });
    const token = rahul.accessToken;

    const page = data(await call('GET', '/api/v1/team/alerts?status=all', token), AlertPageSchema);
    expect(page.items.map((a) => a.id)).toEqual([priyaAlert]);
    // No face-match score or device id for a sub-admin; the owner still has the score.
    expect(page.items[0]).toMatchObject({ score: null, deviceId: null });
    const ownerView = data(await call('GET', '/api/v1/alerts?status=all', owner), AlertPageSchema);
    expect(ownerView.items.find((a) => a.id === priyaAlert)?.score).toBe(0.71);
    expect(
      data(await call('GET', '/api/v1/team/alerts/open-count', token), OpenAlertCountSchema),
    ).toEqual({ count: 1 });

    // Their own alert: 404, and ack-all leaves it open for the owner.
    expect((await call('PATCH', `/api/v1/team/alerts/${ownAlert}/ack`, token)).statusCode).toBe(
      404,
    );
    const all = await call('POST', '/api/v1/team/alerts/ack-all', token, {
      upTo: h.clock.now().toISOString(),
    });
    expect(all.json<{ data: { acknowledged: number } }>().data.acknowledged).toBe(1);
    expect(await h.db.alert.count({ where: { id: ownAlert, ownerAckAt: null } })).toBe(1);

    // The owner sees who acknowledged Priya's alert; the sub-admin's ack is audited.
    const after = data(await call('GET', '/api/v1/alerts?status=all', owner), AlertPageSchema);
    expect(after.items.find((a) => a.id === priyaAlert)).toMatchObject({
      ackByName: 'Rahul Sharma',
    });
    expect(after.items.find((a) => a.id === ownAlert)).toMatchObject({
      ownerAckAt: null,
      ackByName: null,
    });
    const audit = await h.db.auditLog.findMany({ where: { action: 'alert.acked_by_sub_admin' } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorUserId: rahul.userId, meta: { all: true, count: 1 } });

    // A single ack is audited with the alert id.
    h.clock.advanceMinutes(10);
    const next = await idleAlert(priya.accessToken);
    expect((await call('PATCH', `/api/v1/team/alerts/${next}/ack`, token)).statusCode).toBe(200);
    expect(
      await h.db.auditLog.count({
        where: { action: 'alert.acked_by_sub_admin', entityId: next },
      }),
    ).toBe(1);
  });

  it('a department with job roles cannot be archived; a rename tells its sub-admins', async () => {
    const field = data(
      await call('POST', '/api/v1/departments', owner, { name: 'Field' }),
      DepartmentSchema,
    );
    const role = await call('POST', '/api/v1/job-roles', owner, {
      key: 'surveyor',
      label: 'Surveyor',
      departmentId: field.id,
    });
    expect(role.statusCode, role.body).toBe(201);
    const refused = await call('PATCH', `/api/v1/departments/${field.id}`, owner, {
      archived: true,
    });
    expect(refused.statusCode).toBe(409);
    expect(ApiErrorSchema.parse(refused.json()).error.code).toBe('DEPARTMENT_NOT_EMPTY');

    await call(
      'PATCH',
      `/api/v1/job-roles/${role.json<{ data: { id: string } }>().data.id}`,
      owner,
      {
        departmentId: null,
      },
    );
    const changed: string[] = [];
    h.app.serviceContext.bus.on('team:access-changed', (e) => changed.push(e.userId));
    await makeSubAdmin(priya.userId, [field.id]);
    changed.length = 0;
    await call('PATCH', `/api/v1/departments/${field.id}`, owner, { name: 'Field team' });
    expect(changed).toEqual([priya.userId]);
    const archived = await call('PATCH', `/api/v1/departments/${field.id}`, owner, {
      archived: true,
    });
    expect(archived.statusCode, archived.body).toBe(200);
  });

  it('Bring back clears any sub-admin access left on a removed employee', async () => {
    await call('POST', `/api/v1/employees/${rahul.userId}/deactivate`, owner);
    // As if a grant had slipped in while they were removed.
    const ownerRow = await h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } });
    await h.db.departmentManager.create({
      data: {
        userId: rahul.userId,
        departmentId: (await dept('Editing')).id,
        grantedById: ownerRow.id,
        grantedAt: h.clock.now(),
      },
    });
    const back = await call('POST', `/api/v1/employees/${rahul.userId}/reactivate`, owner);
    expect(data(back, EmployeeSchema)).toMatchObject({
      status: 'ACTIVE',
      managedDepartmentIds: [],
    });
    expect(await h.db.departmentManager.count({ where: { userId: rahul.userId } })).toBe(0);
  });

  it('push subscriptions go when the last access goes, and on Remove', async () => {
    await setup(fakePushSender());
    const subscribe = (token: string, endpoint: string) =>
      call('POST', '/api/v1/push/subscribe', token, {
        endpoint,
        keys: KEYS,
        expirationTime: null,
      });
    const editing = (await dept('Editing')).id;
    await makeSubAdmin(rahul.userId, [editing, (await dept('Graphics')).id]);
    expect((await subscribe(rahul.accessToken, FCM)).statusCode).toBe(200);
    // One department left: still subscribed.
    await makeSubAdmin(rahul.userId, [editing]);
    expect(await h.db.pushSubscription.count({ where: { userId: rahul.userId } })).toBe(1);
    await makeSubAdmin(rahul.userId, []);
    expect(await h.db.pushSubscription.count({ where: { userId: rahul.userId } })).toBe(0);
    // The test clock stands still, so all three changes have the same time.
    const audits = await h.db.auditLog.findMany({
      where: { action: 'employee.sub_admin_changed', entityId: rahul.userId },
    });
    expect(audits.map((a) => a.meta)).toContainEqual(
      expect.objectContaining({ added: [], pushSubscriptionsRemoved: 1 }),
    );
    // Without access they may still remove a subscription of theirs (nothing left here).
    const del = await call('DELETE', '/api/v1/push/subscribe', rahul.accessToken, {
      endpoint: FCM,
    });
    expect(del.statusCode, del.body).toBe(200);

    await makeSubAdmin(rahul.userId, [editing]);
    await subscribe(rahul.accessToken, FCM);
    await call('POST', `/api/v1/employees/${rahul.userId}/deactivate`, owner);
    expect(await h.db.pushSubscription.count({ where: { userId: rahul.userId } })).toBe(0);
  });

  it('a sub-admin can subscribe to push and gets their department’s alerts', async () => {
    const push = fakePushSender();
    await setup(push);
    await makeSubAdmin(rahul.userId, [(await dept('Editing')).id]);
    const sub = await call('POST', '/api/v1/push/subscribe', rahul.accessToken, {
      endpoint: FCM,
      keys: KEYS,
      expirationTime: null,
    });
    expect(sub.statusCode, sub.body).toBe(200);
    // An employee who is not a sub-admin cannot.
    expect(
      (
        await call('POST', '/api/v1/push/subscribe', sam.accessToken, {
          endpoint: `${FCM}-2`,
          keys: KEYS,
          expirationTime: null,
        })
      ).statusCode,
    ).toBe(403);

    await idleAlert(sam.accessToken);
    // Rahul's own alert is not pushed to Rahul (he is not in Editing, but checked anyway).
    await makeSubAdmin(rahul.userId, [(await dept('Editing')).id, (await dept('Development')).id]);
    await idleAlert(rahul.accessToken);
    await h.drain();
    expect(push.sent).toHaveLength(0);
    await idleAlert(priya.accessToken);
    await h.drain();
    expect(push.sent).toEqual([
      {
        endpoint: FCM,
        payload: expect.objectContaining({
          title: 'Idle alert',
          url: '/me/team/alerts',
        }) as unknown,
      },
    ]);
  });
});
