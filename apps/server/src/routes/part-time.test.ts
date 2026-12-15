import {
  AlertPageSchema,
  CodeListItemSchema,
  EmployeeSalarySchema,
  EmployeeSchema,
  WorkdayStateSchema,
  type Alert,
  type InviteBody,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AppEvents } from '../lib/events';
import { runWorkdayChecks } from '../services/workday.service';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

/**
 * Client change of 2026-12-15: full time / part time and the salary are set by the owner on the
 * invite (never by the employee), copied at registration, and drive the day's rules and alerts.
 */
describe('part time and salary on the invite', () => {
  let h: Harness;
  let notices: AppEvents['workday:notice'][];

  const PART = {
    employmentType: 'PART_TIME',
    dayMinutes: 240,
    lunchBreaks: 0,
    teaBreaks: 1,
  } as const;
  const EMAIL = 'sana@example.com';

  /** A fresh token each time: the tests move the clock past the 15 min access-token life. */
  const call = async (method: HTTPMethods, url: string, who: string, payload?: unknown) => {
    const token = who === 'owner' ? await h.ownerToken() : await h.login(who, EMPLOYEE_PASSWORD);
    return h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  };
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);
  const code = (res: { json: <U>() => U }) => res.json<{ error: { code: string } }>().error.code;

  const register = (invite: Partial<InviteBody>, email = EMAIL) =>
    h.registerEmployee({ email, invite, body: { name: 'Sana Shaikh' } });

  beforeEach(async () => {
    h = await createHarness({ captureLogs: true });
    notices = [];
    h.app.serviceContext.bus.on('workday:notice', (e) => notices.push(e));
  });

  it('the invite carries the schedule and salary; registration copies them, amounts unlogged', async () => {
    const created = await call('POST', '/api/v1/codes/invite', 'owner', {
      workType: 'OFFICE',
      deviceMode: 'PERSONAL',
      schedule: PART,
      monthlySalary: 18_765,
    });
    expect(created.statusCode, created.body).toBe(201);
    const list = CodeListItemSchema.array().parse(
      (await call('GET', '/api/v1/codes', 'owner')).json<{ data: unknown }>().data,
    );
    expect(list[0]).toMatchObject({ schedule: PART, monthlySalary: 18_765, kmRatePaise: null });

    // The employee cannot send either (CLAUDE.md rule 9: the body is strict).
    const { code: plain } = created.json<{ data: { code: string } }>().data;
    const token = await h.claimToken(plain);
    for (const sneaky of [
      { schedule: { employmentType: 'FULL_TIME' } },
      { monthlySalary: 99_999 },
    ]) {
      expect(
        (await h.complete(h.completeBody(token, { email: EMAIL, ...sneaky }))).statusCode,
      ).toBe(400);
    }
    const done = await h.complete(h.completeBody(token, { email: EMAIL, name: 'Sana Shaikh' }));
    expect(done.statusCode, done.body).toBe(201);
    const userId = done.json<{ data: { userId: string } }>().data.userId;

    const emp = data(await call('GET', `/api/v1/employees/${userId}`, 'owner'), EmployeeSchema);
    expect(emp.schedule).toEqual(PART);
    const salary = data(
      await call('GET', `/api/v1/employees/${userId}/salary`, 'owner'),
      EmployeeSalarySchema,
    );
    expect(salary.monthlySalary).toBe(18_765);
    // The used code keeps no copy of the salary (security review 2026-12-15).
    const usedCode = await h.db.accessCode.findFirstOrThrow({
      where: { registeredUserId: userId },
    });
    expect(usedCode).toMatchObject({ status: 'USED', monthlySalary: null, kmRatePaise: null });

    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'salary.changed', entityId: userId },
    });
    expect(audit.meta).toMatchObject({ hasSalary: true, fromInvite: expect.any(String) });
    const everything = JSON.stringify(await h.db.auditLog.findMany()) + h.logs.join('\n');
    expect(everything).not.toContain('18765');
    expect(everything).not.toContain('18,765');
  });

  it('a field invite needs the rate per km with the salary; old-style invites stay full time', async () => {
    const noRate = await call('POST', '/api/v1/codes/invite', 'owner', {
      workType: 'FIELD',
      monthlySalary: 20_000,
    });
    expect(noRate.statusCode).toBe(400);
    const field = await register(
      { workType: 'FIELD', monthlySalary: 20_000, kmRatePaise: 350 },
      'farid@example.com',
    );
    const salary = data(
      await call('GET', `/api/v1/employees/${field.userId}/salary`, 'owner'),
      EmployeeSalarySchema,
    );
    expect(salary).toMatchObject({ monthlySalary: 20_000, kmRatePaise: 350 });

    const plain = await register({});
    const emp = data(
      await call('GET', `/api/v1/employees/${plain.userId}`, 'owner'),
      EmployeeSchema,
    );
    expect(emp.schedule).toEqual({ employmentType: 'FULL_TIME' });
    expect(await h.db.salary.count({ where: { userId: plain.userId } })).toBe(0);
  });

  it('a revoked or expired code keeps no salary', async () => {
    const invite = (monthlySalary: number) =>
      call('POST', '/api/v1/codes/invite', 'owner', { deviceMode: 'PERSONAL', monthlySalary });
    const revoked = (await invite(11_111)).json<{ data: { id: string } }>().data.id;
    expect((await call('DELETE', `/api/v1/codes/${revoked}`, 'owner')).statusCode).toBe(200);
    await invite(22_222);
    h.clock.advanceMinutes(11);
    await h.app.serviceContext.data.repos.accessCodes.expireStale(h.clock.now());
    const rows = await h.db.accessCode.findMany({ where: { purpose: 'INVITE' } });
    expect(rows.map((r) => [r.status, r.monthlySalary]).sort()).toEqual([
      ['EXPIRED', null],
      ['REVOKED', null],
    ]);
  });

  it('sub-admins never see or set the schedule, salary or invites', async () => {
    const priya = await register({}, 'priya@example.com');
    const sana = await register({ schedule: PART, monthlySalary: 15_000 });
    const depts = (await call('GET', '/api/v1/departments', 'owner')).json<{
      data: { id: string }[];
    }>().data;
    const grant = await call('PUT', `/api/v1/employees/${priya.userId}/sub-admin`, 'owner', {
      departmentIds: depts.map((d) => d.id),
    });
    expect(grant.statusCode, grant.body).toBe(200);
    const asPriya = (method: HTTPMethods, url: string, payload?: unknown) =>
      call(method, url, 'priya@example.com', payload);
    expect((await asPriya('GET', '/api/v1/codes')).statusCode).toBe(403);
    expect(
      (await asPriya('POST', '/api/v1/codes/invite', { deviceMode: 'PERSONAL', schedule: PART }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await asPriya('PATCH', `/api/v1/employees/${sana.userId}`, {
          schedule: { employmentType: 'FULL_TIME' },
        })
      ).statusCode,
    ).toBe(403);
    expect((await asPriya('GET', `/api/v1/employees/${sana.userId}/salary`)).statusCode).toBe(403);
  });

  it('only the owner sets them; a freelancer is never part time', async () => {
    const sana = await register({ schedule: PART });
    expect(
      (
        await call('POST', '/api/v1/codes/invite', EMAIL, {
          deviceMode: 'PERSONAL',
          schedule: PART,
        })
      ).statusCode,
    ).toBe(403);
    const own = await call('PATCH', `/api/v1/employees/${sana.userId}`, EMAIL, {
      schedule: { employmentType: 'FULL_TIME' },
    });
    expect(own.statusCode).toBe(403);

    const freelancer = await call('POST', '/api/v1/codes/invite', 'owner', {
      workType: 'FREELANCER',
      deviceMode: 'PERSONAL',
      schedule: PART,
    });
    expect(freelancer.statusCode).toBe(400);
    const toFreelancer = await call('PATCH', `/api/v1/employees/${sana.userId}`, 'owner', {
      workType: 'FREELANCER',
      schedule: PART,
    });
    expect(toFreelancer.statusCode).toBe(400);
    expect(code(toFreelancer)).toBe('PART_TIME_FREELANCER');
    // Made a freelancer without a schedule: back to full time (paid per task, no day rules).
    const made = await call('PATCH', `/api/v1/employees/${sana.userId}`, 'owner', {
      workType: 'FREELANCER',
    });
    expect(made.statusCode, made.body).toBe(200);
    expect(data(made, EmployeeSchema).schedule).toEqual({ employmentType: 'FULL_TIME' });

    const changed = await call('PATCH', `/api/v1/employees/${sana.userId}`, 'owner', {
      workType: 'OFFICE',
      schedule: { ...PART, dayMinutes: 300 },
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(data(changed, EmployeeSchema).schedule).toEqual({ ...PART, dayMinutes: 300 });
    const audits = await h.db.auditLog.findMany({
      where: { action: 'employee.updated', entityId: sana.userId },
    });
    expect(audits.map((a) => a.meta)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          changes: expect.objectContaining({
            schedule: { from: 'Full time', to: 'Part time, 5h a day · 1 Tea break' },
          }),
        }),
      ]),
    );
  });

  it('the day follows their hours and breaks: notices and alerts name them', async () => {
    // A field worker counts from Start day, so the clock alone moves the counted time.
    const sana = await register({ workType: 'FIELD', schedule: PART });
    h.clock.advanceMinutes(24 * 60); // Monday 10:30 IST
    const started = await call('POST', '/api/v1/sessions/start', EMAIL);
    expect(started.statusCode, started.body).toBe(200);

    const state = data(await call('GET', '/api/v1/me/workday', EMAIL), WorkdayStateSchema);
    expect(state).toMatchObject({ breakLeftSec: 15 * 60, breakAllowanceSec: 15 * 60 });
    expect(state.choices).toEqual(['TEA']);

    h.clock.advanceMinutes(4 * 60 - 1);
    expect(await runWorkdayChecks(h.app.serviceContext)).toMatchObject({ eightHours: 0 });
    h.clock.advanceMinutes(1);
    expect(await runWorkdayChecks(h.app.serviceContext)).toMatchObject({ eightHours: 1 });
    expect(notices).toEqual([
      expect.objectContaining({ userId: sana.userId, kind: 'EIGHT_HOURS', minutes: 240 }),
    ]);

    // Their day is past 5 hours (4 + 1) at work.
    h.clock.advanceMinutes(60);
    expect(await runWorkdayChecks(h.app.serviceContext)).toMatchObject({ overNine: 1 });
    expect(notices.at(-1)).toMatchObject({ kind: 'DAY_OVER_9H', minutes: 300 });
    await h.drain();
    const alerts = data(
      await call('GET', '/api/v1/alerts?status=all', 'owner'),
      AlertPageSchema,
    ).items.filter((a: Alert) => a.kind === 'WORKDAY');
    expect(alerts).toEqual([
      expect.objectContaining({ workdayKind: 'DAY_OVER_9H', workdayTargetMinutes: 300 }),
    ]);
  });

  it('a short day is under their own hours', async () => {
    await register({ workType: 'FIELD', schedule: PART });
    h.clock.advanceMinutes(24 * 60);
    await call('POST', '/api/v1/sessions/start', EMAIL);
    h.clock.advanceMinutes(4 * 60 + 5);
    await call('POST', '/api/v1/sessions/end-day', EMAIL);
    await h.drain();
    const short = data(
      await call('GET', '/api/v1/alerts?status=all', 'owner'),
      AlertPageSchema,
    ).items.filter((a: Alert) => a.workdayKind === 'DAY_SHORT');
    expect(short).toEqual([]);
  });
});
