import {
  HolidayAddResultSchema,
  HolidaySchema,
  PaidLeaveAddResultSchema,
  PaidLeaveListSchema,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, createHarness, type Harness } from '../test/helpers';

describe('holidays and paid leave (Phase 16, owner only)', () => {
  let h: Harness;
  let owner: string;
  let employee: { userId: string; accessToken: string };

  beforeEach(async () => {
    h = await createHarness();
    employee = await h.registerEmployee();
    owner = await h.ownerToken();
  });

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);

  it('the owner adds, lists by year, renames and removes holidays (audited)', async () => {
    const added = await call('POST', '/api/v1/holidays', owner, {
      day: '2026-11-08',
      name: 'Diwali',
    });
    expect(added.statusCode, added.body).toBe(201);
    const diwali = data(added, HolidaySchema);
    await call('POST', '/api/v1/holidays', owner, { day: '2027-01-26', name: 'Republic Day' });

    const dup = await call('POST', '/api/v1/holidays', owner, { day: '2026-11-08', name: 'Again' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json<{ error: { code: string } }>().error.code).toBe('HOLIDAY_EXISTS');

    // The clock is in 2026: the default year is 2026.
    const list = data(await call('GET', '/api/v1/holidays', owner), HolidaySchema.array());
    expect(list.map((x) => x.name)).toEqual(['Diwali']);
    const next = data(
      await call('GET', '/api/v1/holidays?year=2027', owner),
      HolidaySchema.array(),
    );
    expect(next.map((x) => x.day)).toEqual(['2027-01-26']);

    const renamed = await call('PATCH', `/api/v1/holidays/${diwali.id}`, owner, {
      name: 'Deepavali',
    });
    expect(data(renamed, HolidaySchema).name).toBe('Deepavali');
    expect((await call('DELETE', `/api/v1/holidays/${diwali.id}`, owner)).statusCode).toBe(200);
    expect((await call('DELETE', `/api/v1/holidays/${diwali.id}`, owner)).statusCode).toBe(404);

    const actions = (await h.db.auditLog.findMany({ where: { entity: 'holiday' } })).map(
      (a) => a.action,
    );
    expect(actions.sort()).toEqual([
      'holiday.added',
      'holiday.added',
      'holiday.removed',
      'holiday.renamed',
    ]);
  });

  it('refuses bad input', async () => {
    expect(
      (await call('POST', '/api/v1/holidays', owner, { day: '2026-13-01', name: 'X' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', '/api/v1/holidays', owner, { day: '2026-11-08', name: '' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', '/api/v1/holidays', owner, { day: '2026-11-08', name: 'Diwali', x: 1 }))
        .statusCode,
    ).toBe(400);
  });

  it('paid leave: a range skips Sundays, holidays and days already there (audited)', async () => {
    await call('POST', '/api/v1/holidays', owner, { day: '2026-11-09', name: 'Holiday' });
    const url = `/api/v1/employees/${employee.userId}/paid-leave`;
    // Fri 6 Nov to Tue 10 Nov: Sat 7 added, Sun 8 skipped, Mon 9 holiday, Tue 10 added.
    const res = await call('POST', url, owner, { from: '2026-11-06', to: '2026-11-10' });
    expect(res.statusCode, res.body).toBe(200);
    expect(data(res, PaidLeaveAddResultSchema)).toEqual({
      added: ['2026-11-06', '2026-11-07', '2026-11-10'],
      skipped: [
        { day: '2026-11-08', reason: 'SUNDAY' },
        { day: '2026-11-09', reason: 'HOLIDAY' },
      ],
    });
    const again = data(
      await call('POST', url, owner, { from: '2026-11-10', to: '2026-11-11' }),
      PaidLeaveAddResultSchema,
    );
    expect(again).toEqual({
      added: ['2026-11-11'],
      skipped: [{ day: '2026-11-10', reason: 'ALREADY' }],
    });
    expect(data(await call('GET', url, owner), PaidLeaveListSchema)).toEqual({
      year: 2026,
      days: ['2026-11-06', '2026-11-07', '2026-11-10', '2026-11-11'],
    });
    expect((await call('DELETE', `${url}/2026-11-07`, owner)).statusCode).toBe(200);
    expect((await call('DELETE', `${url}/2026-11-07`, owner)).statusCode).toBe(404);
    expect(data(await call('GET', url, owner), PaidLeaveListSchema).days).toHaveLength(3);
    const audits = await h.db.auditLog.findMany({
      where: { action: { startsWith: 'paid_leave.' } },
    });
    expect(audits.map((a) => a.action).sort()).toEqual([
      'paid_leave.added',
      'paid_leave.added',
      'paid_leave.removed',
    ]);
  });

  it('a holiday added on a paid-leave day removes that leave (decided 2026-12-11)', async () => {
    const other = await h.registerEmployee({ email: 'priya@example.com' });
    const leave = (userId: string) => `/api/v1/employees/${userId}/paid-leave`;
    // Mon 9 and Tue 10 Nov for one employee, Mon 9 for the other.
    await call('POST', leave(employee.userId), owner, { from: '2026-11-09', to: '2026-11-10' });
    await call('POST', leave(other.userId), owner, { from: '2026-11-09', to: '2026-11-09' });

    const added = await call('POST', '/api/v1/holidays', owner, { day: '2026-11-09', name: 'X' });
    expect(added.statusCode, added.body).toBe(201);
    expect(data(added, HolidayAddResultSchema).paidLeaveRemoved).toBe(2);

    const days = async (userId: string) =>
      data(await call('GET', `${leave(userId)}?year=2026`, owner), PaidLeaveListSchema).days;
    expect(await days(employee.userId)).toEqual(['2026-11-10']);
    expect(await days(other.userId)).toEqual([]);
    const audits = await h.db.auditLog.findMany({
      where: { action: 'paid_leave.removed_for_holiday' },
    });
    expect(audits.map((a) => a.entityId).sort()).toEqual([employee.userId, other.userId].sort());

    // Removing the holiday does not bring the leave back; a holiday on a free day removes none.
    const holiday = data(added, HolidaySchema);
    await call('DELETE', `/api/v1/holidays/${holiday.id}`, owner);
    expect(await days(other.userId)).toEqual([]);
    const free = await call('POST', '/api/v1/holidays', owner, { day: '2026-11-11', name: 'Y' });
    expect(data(free, HolidayAddResultSchema).paidLeaveRemoved).toBe(0);
  });

  it('paid leave: ranges are checked, the owner and freelancers have none', async () => {
    const url = `/api/v1/employees/${employee.userId}/paid-leave`;
    expect(
      (await call('POST', url, owner, { from: '2026-11-10', to: '2026-11-01' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', url, owner, { from: '2026-01-01', to: '2026-12-31' })).statusCode,
    ).toBe(400);
    const ownerRow = await h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } });
    expect(
      (
        await call('POST', `/api/v1/employees/${ownerRow.id}/paid-leave`, owner, {
          from: '2026-11-02',
          to: '2026-11-02',
        })
      ).statusCode,
    ).toBe(404);
    const farah = await h.registerEmployee({
      email: 'farah@example.com',
      invite: { workType: 'FREELANCER' },
    });
    const res = await call('POST', `/api/v1/employees/${farah.userId}/paid-leave`, owner, {
      from: '2026-11-02',
      to: '2026-11-02',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: { code: string } }>().error.code).toBe(
      'NO_PAID_LEAVE_FOR_FREELANCERS',
    );
    // Dates outside 2020-2100 are refused (the pages could never show them).
    expect(
      (await call('POST', url, owner, { from: '2206-11-02', to: '2206-11-02' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', '/api/v1/holidays', owner, { day: '2019-12-25', name: 'Old' }))
        .statusCode,
    ).toBe(400);
    // A removed employee gets no new paid leave.
    await call('POST', `/api/v1/employees/${employee.userId}/deactivate`, owner, {});
    const removed = await call('POST', url, owner, { from: '2026-11-02', to: '2026-11-02' });
    expect(removed.statusCode).toBe(409);
    expect(removed.json<{ error: { code: string } }>().error.code).toBe('EMPLOYEE_NOT_ACTIVE');
  });

  it('employees and sub-admins get 403 on every holiday and paid-leave route', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const routes: [HTTPMethods, string, unknown?][] = [
      ['GET', '/api/v1/holidays'],
      ['POST', '/api/v1/holidays', { day: '2026-11-08', name: 'Diwali' }],
      ['PATCH', `/api/v1/holidays/${id}`, { name: 'X' }],
      ['DELETE', `/api/v1/holidays/${id}`],
      ['GET', `/api/v1/employees/${employee.userId}/paid-leave`],
      [
        'POST',
        `/api/v1/employees/${employee.userId}/paid-leave`,
        { from: '2026-11-02', to: '2026-11-02' },
      ],
      ['DELETE', `/api/v1/employees/${employee.userId}/paid-leave/2026-11-02`],
      ['POST', `/api/v1/break-requests/${id}/approve`],
      ['POST', `/api/v1/break-requests/${id}/reject`],
    ];
    // A sub-admin is an employee with a grant: still 403.
    const depts = (await call('GET', '/api/v1/departments', owner)).json<{
      data: { id: string }[];
    }>().data;
    await call('PUT', `/api/v1/employees/${employee.userId}/sub-admin`, owner, {
      departmentIds: depts.map((d) => d.id),
    });
    for (const [method, url, payload] of routes) {
      const res = await call(method, url, employee.accessToken, payload);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });
});
