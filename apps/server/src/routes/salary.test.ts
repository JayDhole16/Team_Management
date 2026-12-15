import {
  EmployeeSalarySchema,
  MySalaryEntrySchema,
  PayMonthSchema,
  PaySlipSchema,
  type PaySlip,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runSalarySchedule } from '../services/salary.service';
import { daysBetween, isSunday } from '../services/workday-rules';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

// November 2026: Sundays 1, 8, 15, 22, 29 -> 25 working days. Salary 25,000 = 1,000 a day.
const MONTH = '2026-11';
const DRAFT_AT = '2026-11-30T18:30:00.000Z'; // 00:00 IST on 1 December (the 10th until 2026-12-15)
/** A day after the drafts were due, for tests where the owner acted before the job ran. */
const LATE_RUN_AT = '2026-12-06T06:00:00.000Z';
const PUBLISH_AT = '2026-12-11T18:30:00.000Z'; // 00:00 IST on 12 December

describe('salary slips (Phase 17)', () => {
  let h: Harness;
  let owner: string;
  let rahul: { userId: string; accessToken: string };

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);
  const code = (res: { json: <U>() => U }) => res.json<{ error: { code: string } }>().error.code;

  /** Sessions of `hours` (counted from their start) on every Mon-Sat day in the range. */
  async function work(
    userId: string,
    from: string,
    to: string,
    hours: number,
    skip: string[] = [],
  ) {
    const days = daysBetween(from, to).filter((d) => !isSunday(d) && !skip.includes(d));
    await h.db.workSession.createMany({
      data: days.map((d) => {
        const start = new Date(`${d}T04:00:00.000Z`); // 09:30 IST
        return {
          userId,
          startedAt: start,
          countedFrom: start,
          endedAt: new Date(start.getTime() + hours * 3_600_000),
          endReason: 'MANUAL_STOP' as const,
        };
      }),
    });
  }

  const setSalary = (userId: string, monthlySalary: number | null, kmRatePaise?: number | null) =>
    call('PUT', `/api/v1/employees/${userId}/salary`, owner, {
      monthlySalary,
      ...(kmRatePaise === undefined ? {} : { kmRatePaise }),
    });

  const overview = async () => {
    const res = await call('GET', `/api/v1/salary/months/${MONTH}`, owner);
    expect(res.statusCode, res.body).toBe(200);
    return data(res, PayMonthSchema);
  };

  const slipOf = async (userId: string): Promise<PaySlip> => {
    const row = await h.db.paySlip.findUniqueOrThrow({
      where: { userId_month: { userId, month: MONTH } },
    });
    const res = await call('GET', `/api/v1/salary/slips/${row.id}`, owner);
    expect(res.statusCode, res.body).toBe(200);
    return data(res, PaySlipSchema);
  };

  const mine = async (token: string) => {
    const res = await call('GET', '/api/v1/me/salary-slips', token);
    expect(res.statusCode, res.body).toBe(200);
    return data(res, z.array(MySalaryEntrySchema));
  };

  const run = () => runSalarySchedule(h.app.serviceContext);

  /** Moves the clock and signs in again (access tokens last 15 minutes of clock time). */
  async function jump(iso: string, opts: { employee?: boolean } = {}) {
    h.clock.set(iso);
    owner = await h.ownerToken();
    if (opts.employee !== false) {
      rahul.accessToken = await h.login('rahul@example.com', EMPLOYEE_PASSWORD);
    }
  }

  beforeEach(async () => {
    h = await createHarness({ captureLogs: true });
    rahul = await h.registerEmployee({ body: { name: 'Rahul Verma' } });
    owner = await h.ownerToken();
  });

  it('drafts on the 1st for the owner only, published and locked on the 12th, jobs idempotent', async () => {
    const published: string[] = [];
    h.app.serviceContext.bus.on('salary:published', (e) =>
      published.push(`${e.userId} ${e.month}`),
    );
    expect((await setSalary(rahul.userId, 25_000)).statusCode).toBe(200);
    await work(rahul.userId, '2026-11-01', '2026-11-30', 8);

    // 23:59 IST on 30 November: November is not over (October was done on time).
    const octDone = new Date('2026-10-31T18:30:00.000Z');
    await h.db.payMonth.create({
      data: { month: '2026-10', draftedAt: octDone, publishedAt: octDone },
    });
    await jump('2026-11-30T18:29:00.000Z');
    expect(await run()).toMatchObject({ month: '2026-10', created: 0, published: 0 });
    expect(await overview()).toMatchObject({ ended: false, slips: [] });

    await jump(DRAFT_AT);
    expect(await run()).toMatchObject({ created: 1, published: 0 });
    expect(await run()).toMatchObject({ created: 0, published: 0 });
    expect(await h.db.paySlip.count()).toBe(1);

    const month = await overview();
    expect(month).toMatchObject({ ended: true, total: 25_000, draftOn: '2026-12-01' });
    expect(month.slips).toHaveLength(1);
    expect(month.slips[0]).toMatchObject({ status: 'DRAFT', kind: 'SALARY', name: 'Rahul Verma' });
    const draft = await slipOf(rahul.userId);
    expect(draft.details).toMatchObject({
      kind: 'SALARY',
      workingDays: 25,
      employedDays: 25,
      workedSec: 25 * 8 * 3600,
      workPay: 25_000,
    });

    // The employee sees nothing before the 12th.
    expect(await mine(rahul.accessToken)).toEqual([]);
    expect(
      (await call('GET', `/api/v1/me/salary-slips/${draft.id}`, rahul.accessToken)).statusCode,
    ).toBe(404);
    expect(
      (await call('GET', `/api/v1/me/salary-slips/${draft.id}/pdf`, rahul.accessToken)).statusCode,
    ).toBe(404);

    const bonus = await call('POST', `/api/v1/salary/slips/${draft.id}/lines`, owner, {
      kind: 'BONUS',
      label: 'Diwali bonus',
      amount: 500,
    });
    expect(bonus.statusCode, bonus.body).toBe(201);
    expect(data(bonus, PaySlipSchema).total).toBe(25_500);

    await jump(PUBLISH_AT);
    expect(await run()).toMatchObject({ published: 1 });
    expect(await run()).toMatchObject({ published: 0 });
    expect(published).toEqual([`${rahul.userId} ${MONTH}`]);

    const list = await mine(rahul.accessToken);
    expect(list).toEqual([
      expect.objectContaining({ id: draft.id, correcting: false, total: 25_500 }),
    ]);
    const detail = await call('GET', `/api/v1/me/salary-slips/${draft.id}`, rahul.accessToken);
    expect(detail.statusCode).toBe(200);
    expect(data(detail, PaySlipSchema).lines).toEqual([
      expect.objectContaining({ kind: 'BONUS', label: 'Diwali bonus', amount: 500 }),
    ]);

    const pdf = await call('GET', `/api/v1/me/salary-slips/${draft.id}/pdf`, rahul.accessToken);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toBe(
      `attachment; filename="salary-slip-${MONTH}-rahul-verma.pdf"`,
    );
    expect(pdf.headers['cache-control']).toBe('no-store, private');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(pdf.rawPayload)).getPageCount()).toBe(1);

    // Locked.
    for (const res of [
      await call('POST', `/api/v1/salary/slips/${draft.id}/lines`, owner, {
        kind: 'DEDUCTION',
        label: 'Advance',
        amount: 100,
      }),
      await call('POST', `/api/v1/salary/slips/${draft.id}/recalculate`, owner),
      await call('DELETE', `/api/v1/salary/slips/${draft.id}`, owner),
    ]) {
      expect(res.statusCode).toBe(409);
      expect(code(res)).toBe('SLIP_LOCKED');
    }
  });

  it('the owner unlocks a published slip, corrects it and publishes it again', async () => {
    await setSalary(rahul.userId, 25_000);
    await work(rahul.userId, '2026-11-01', '2026-11-30', 8);
    await jump(PUBLISH_AT);
    expect(await run()).toMatchObject({ created: 1, published: 1 });
    const slip = await slipOf(rahul.userId);

    const changed: string[] = [];
    h.app.serviceContext.bus.on('salary:changed', (e) => changed.push(`${e.userId} ${e.month}`));
    const unlocked = await call('POST', `/api/v1/salary/slips/${slip.id}/unlock`, owner);
    expect(unlocked.statusCode, unlocked.body).toBe(200);
    expect(changed).toEqual([`${rahul.userId} ${MONTH}`]);
    expect(data(unlocked, PaySlipSchema)).toMatchObject({ status: 'DRAFT' });
    expect(await mine(rahul.accessToken)).toEqual([
      expect.objectContaining({ id: slip.id, correcting: true, total: null }),
    ]);
    expect(
      (await call('GET', `/api/v1/me/salary-slips/${slip.id}`, rahul.accessToken)).statusCode,
    ).toBe(404);
    // The job never publishes it again by itself; a published-once slip cannot be deleted.
    await jump('2026-12-11T19:30:00.000Z');
    expect(await run()).toMatchObject({ published: 0 });
    expect(code(await call('DELETE', `/api/v1/salary/slips/${slip.id}`, owner))).toBe(
      'SLIP_LOCKED',
    );
    // "Publish all" leaves a slip that is being corrected alone too.
    const all = await call('POST', `/api/v1/salary/months/${MONTH}/publish`, owner);
    expect(all.json()).toEqual({
      data: { created: 0, recalculated: 0, published: 0, skipped: [] },
    });
    expect((await slipOf(rahul.userId)).status).toBe('DRAFT');

    await setSalary(rahul.userId, 30_000);
    const recalc = await call('POST', `/api/v1/salary/slips/${slip.id}/recalculate`, owner);
    expect(data(recalc, PaySlipSchema).total).toBe(30_000);
    const again = await call('POST', `/api/v1/salary/slips/${slip.id}/publish`, owner);
    expect(again.statusCode, again.body).toBe(200);
    expect(await mine(rahul.accessToken)).toEqual([
      expect.objectContaining({ correcting: false, total: 30_000 }),
    ]);
    expect(code(await call('POST', `/api/v1/salary/slips/${slip.id}/publish`, owner))).toBe(
      'ALREADY_PUBLISHED',
    );
    const audit = await h.db.auditLog.findMany({
      where: { entity: 'pay_slip', entityId: slip.id },
      orderBy: { at: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual([
      'pay_slip.unlocked',
      'pay_slip.recalculated',
      'pay_slip.published',
    ]);
  });

  it('an employee reads only their own published slips; sub-admins never see salaries', async () => {
    const priya = await h.registerEmployee({ email: 'priya@example.com', body: { name: 'Priya' } });
    await setSalary(rahul.userId, 25_000);
    await setSalary(priya.userId, 20_000);
    await jump(PUBLISH_AT);
    await run();
    const rahulSlip = await slipOf(rahul.userId);
    // Priya is a sub-admin of Rahul's department.
    const rahulRow = await h.db.user.findUniqueOrThrow({
      where: { id: rahul.userId },
      include: { jobRole: true },
    });
    const grant = await call('PUT', `/api/v1/employees/${priya.userId}/sub-admin`, owner, {
      departmentIds: [rahulRow.jobRole?.departmentId],
    });
    expect(grant.statusCode, grant.body).toBe(200);
    priya.accessToken = await h.login('priya@example.com', EMPLOYEE_PASSWORD);

    expect(
      (await call('GET', `/api/v1/me/salary-slips/${rahulSlip.id}`, priya.accessToken)).statusCode,
    ).toBe(404);
    expect(
      (await call('GET', `/api/v1/me/salary-slips/${rahulSlip.id}/pdf`, priya.accessToken))
        .statusCode,
    ).toBe(404);
    expect((await mine(priya.accessToken)).every((s) => s.id !== rahulSlip.id)).toBe(true);
    for (const url of [
      `/api/v1/salary/months/${MONTH}`,
      `/api/v1/salary/slips/${rahulSlip.id}`,
      `/api/v1/employees/${rahul.userId}/salary`,
    ]) {
      expect((await call('GET', url, priya.accessToken)).statusCode, url).toBe(403);
    }
    // The team view of Rahul carries no salary.
    const team = await call('GET', `/api/v1/team/members/${rahul.userId}`, priya.accessToken);
    expect(team.statusCode, team.body).toBe(200);
    expect(team.body).not.toMatch(/salary|25000|25,000/i);
    // The owner cannot use the employee's routes.
    expect((await call('GET', '/api/v1/me/salary-slips', owner)).statusCode).toBe(403);
  });

  it('mid-month joining, a holiday, paid leave and short hours', async () => {
    const patch = await call('PATCH', `/api/v1/employees/${rahul.userId}`, owner, {
      joiningDate: '2026-11-16',
    });
    expect(patch.statusCode, patch.body).toBe(200);
    await setSalary(rahul.userId, 25_000);
    expect(
      (await call('POST', '/api/v1/holidays', owner, { day: '2026-11-20', name: 'Founders day' }))
        .statusCode,
    ).toBe(201);
    const leave = await call('POST', `/api/v1/employees/${rahul.userId}/paid-leave`, owner, {
      from: '2026-11-17',
      to: '2026-11-17',
    });
    expect(leave.statusCode, leave.body).toBe(200);
    // 4 h on the days to work (16-30 without Sundays, the holiday and the leave): 11 days.
    await work(rahul.userId, '2026-11-02', '2026-11-30', 4, ['2026-11-17', '2026-11-20']);
    await jump(DRAFT_AT);
    await run();
    const slip = await slipOf(rahul.userId);
    // 24 working days -> 1,041.67 a day; employed 16-30: 12 working days, 1 leave, 11 to work,
    // 44 h of 88 h = 50 %: leave 1,042 + work 5,729 (rounded as one sum: 6,771).
    expect(slip.details).toMatchObject({
      workingDays: 24,
      holidays: 1,
      employedFrom: '2026-11-16',
      employedDays: 12,
      leaveDays: 1,
      workedSec: 44 * 3600,
      expectedSec: 88 * 3600,
      leavePay: 1_042,
      workPay: 5_729,
      km: null,
    });
    expect(slip.total).toBe(6_771);
  });

  it('a removed employee is paid up to the removal day', async () => {
    await setSalary(rahul.userId, 25_000);
    await work(rahul.userId, '2026-11-02', '2026-11-10', 8);
    await jump('2026-11-10T12:00:00.000Z');
    expect(
      (await call('POST', `/api/v1/employees/${rahul.userId}/deactivate`, owner)).statusCode,
    ).toBe(200);
    await jump(DRAFT_AT, { employee: false });
    await run();
    const slip = await slipOf(rahul.userId);
    // 2-7 and 9-10: 8 working days, all worked.
    expect(slip.details).toMatchObject({
      employedTo: '2026-11-10',
      employedDays: 8,
      workPay: 8_000,
    });
    // Removed before December: no slip for December.
    await jump('2027-01-09T18:30:00.000Z', { employee: false });
    expect(await run()).toMatchObject({ month: '2026-12', created: 0 });
  });

  it('field workers get km x rate; freelancers a statement of completed tasks', async () => {
    const field = await h.registerEmployee({
      email: 'farhan@example.com',
      invite: { workType: 'FIELD' },
      body: { name: 'Farhan Ali' },
    });
    const free = await h.registerEmployee({
      email: 'neha@example.com',
      invite: { workType: 'FREELANCER' },
      body: { name: 'Neha Designer' },
    });
    // A field worker's salary comes with their own rate per km (0 allowed, never left out).
    expect(code(await setSalary(field.userId, 20_000))).toBe('KM_RATE_REQUIRED');
    expect(code(await setSalary(rahul.userId, 20_000, 350))).toBe('KM_RATE_FIELD_ONLY');
    const terms = await setSalary(field.userId, 20_000, 350);
    expect(terms.statusCode, terms.body).toBe(200);
    expect(data(terms, EmployeeSalarySchema)).toMatchObject({
      monthlySalary: 20_000,
      kmRatePaise: 350,
    });
    // Two points tracked about 10 km apart, two hours apart, in one work session on 2 November.
    const day = await h.db.workSession.create({
      data: {
        userId: field.userId,
        startedAt: new Date('2026-11-02T04:00:00.000Z'),
        countedFrom: new Date('2026-11-02T04:00:00.000Z'),
        endedAt: new Date('2026-11-02T07:00:00.000Z'),
        endReason: 'MANUAL_STOP',
      },
    });
    const point = (at: string, lat: number) => ({
      userId: field.userId,
      sessionId: day.id,
      kind: 'TRACK' as const,
      at: new Date(at),
      day: new Date('2026-11-02T00:00:00.000Z'),
      locationStatus: 'OK' as const,
      lat,
      lng: 72.8777,
      accuracyM: 10,
    });
    await h.db.fieldPoint.createMany({
      data: [point('2026-11-02T04:30:00.000Z', 19.076), point('2026-11-02T06:30:00.000Z', 19.1658)],
    });

    expect(code(await setSalary(free.userId, 10_000))).toBe('FREELANCER_NO_SALARY');
    const ownerRow = await h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } });
    const task = (title: string, completedAt: string, price: number | null) =>
      h.db.task.create({
        data: {
          title,
          descriptionTechnical: title,
          priority: 'MEDIUM',
          source: 'DIRECT',
          createdById: ownerRow.id,
          assigneeId: free.userId,
          status: 'COMPLETED',
          completedAt: new Date(completedAt),
          price,
        },
      });
    const logo = await task('Logo', '2026-11-05T09:00:00.000Z', 1500);
    await task('Banner', '2026-11-06T09:00:00.000Z', null);
    await task('October job', '2026-10-30T09:00:00.000Z', 900);
    const session = await h.db.workSession.create({
      data: {
        userId: free.userId,
        startedAt: new Date('2026-11-05T04:00:00.000Z'),
        countedFrom: new Date('2026-11-05T04:00:00.000Z'),
        endedAt: new Date('2026-11-05T06:00:00.000Z'),
        endReason: 'MANUAL_STOP',
      },
    });
    await h.db.taskTimeEntry.create({
      data: {
        userId: free.userId,
        taskId: logo.id,
        sessionId: session.id,
        startedAt: new Date('2026-11-05T04:00:00.000Z'),
        endedAt: new Date('2026-11-05T05:30:00.000Z'),
      },
    });

    // Switched to Field after the salary was entered: no rate yet, so no slip until it is added.
    const switched = await h.registerEmployee({
      email: 'gopal@example.com',
      invite: { workType: 'FIELD' },
      body: { name: 'Gopal Field' },
    });
    await h.db.salary.create({
      data: { userId: switched.userId, monthlyRupees: 20_000, updatedById: ownerRow.id },
    });

    await jump(DRAFT_AT);
    await run();
    const fieldSlip = await slipOf(field.userId);
    expect(fieldSlip.details).toMatchObject({ km: 10, kmRatePaise: 350, travelPay: 35 });
    const month = await overview();
    expect(month.slips.some((s) => s.userId === switched.userId)).toBe(false);
    // Rahul (Office) has no salary in this test either.
    expect(month.noSalary.map((p) => p.name)).toEqual(['Gopal Field', 'Rahul Verma']);
    // 3 h of the 200 h expected (25 days x 8 h) of 20,000: 300, plus the travel.
    expect(fieldSlip.details).toMatchObject({ workedSec: 3 * 3600, workPay: 300 });
    expect(fieldSlip.total).toBe(335);

    const statement = await slipOf(free.userId);
    expect(statement.kind).toBe('STATEMENT');
    expect(statement.details).toEqual({
      kind: 'STATEMENT',
      tasksPay: 1500,
      tasks: [
        expect.objectContaining({ title: 'Logo', price: 1500, trackedMs: 5_400_000 }),
        expect.objectContaining({ title: 'Banner', price: null, trackedMs: 0 }),
      ],
    });
    expect(statement.total).toBe(1500);
    // Lines work on statements too.
    const line = await call('POST', `/api/v1/salary/slips/${statement.id}/lines`, owner, {
      kind: 'BONUS',
      label: 'Banner',
      amount: 700,
    });
    expect(data(line, PaySlipSchema).total).toBe(2200);
    const pdf = await call('GET', `/api/v1/salary/slips/${statement.id}/pdf`, owner);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-disposition']).toContain('statement-2026-11-neha-designer.pdf');
  });

  it('owner actions: only ended months, no-salary list, recalculate all, deductions, delete', async () => {
    await jump('2026-12-05T06:00:00.000Z');
    const notEnded = await call('POST', '/api/v1/salary/months/2026-12/drafts', owner);
    expect(notEnded.statusCode).toBe(409);
    expect(code(notEnded)).toBe('MONTH_NOT_ENDED');

    // Before the job runs the owner may make them by hand. Rahul has no salary yet.
    const made = await call('POST', `/api/v1/salary/months/${MONTH}/drafts`, owner);
    expect(made.json()).toEqual({
      data: { created: 0, recalculated: 0, published: 0, skipped: [] },
    });
    expect((await overview()).noSalary).toEqual([
      { userId: rahul.userId, name: 'Rahul Verma', workType: 'OFFICE' },
    ]);

    await setSalary(rahul.userId, 25_000);
    const all = await call('POST', `/api/v1/salary/months/${MONTH}/recalculate`, owner);
    expect(all.json()).toEqual({
      data: { created: 1, recalculated: 0, published: 0, skipped: [] },
    });
    const slip = await slipOf(rahul.userId);
    expect(slip.total).toBe(0); // no hours

    const tooMuch = await call('POST', `/api/v1/salary/slips/${slip.id}/lines`, owner, {
      kind: 'DEDUCTION',
      label: 'Advance',
      amount: 1,
    });
    expect(code(tooMuch)).toBe('TOTAL_BELOW_ZERO');
    const bad = await call('POST', `/api/v1/salary/slips/${slip.id}/lines`, owner, {
      kind: 'BONUS',
      label: 'x',
      amount: 0,
      extra: 1,
    });
    expect(bad.statusCode).toBe(400);

    await work(rahul.userId, '2026-11-01', '2026-11-30', 8);
    const again = await call('POST', `/api/v1/salary/months/${MONTH}/recalculate`, owner);
    expect(again.json()).toEqual({
      data: { created: 0, recalculated: 1, published: 0, skipped: [] },
    });
    expect((await overview()).total).toBe(25_000);

    const del = await call('DELETE', `/api/v1/salary/slips/${slip.id}`, owner);
    expect(del.statusCode, del.body).toBe(200);
    expect((await overview()).slips).toEqual([]);

    // The job (late, e.g. the server was off) makes it again; the owner publishes by hand.
    await jump(LATE_RUN_AT);
    expect(await run()).toMatchObject({ created: 1 });
    const pub = await call('POST', `/api/v1/salary/months/${MONTH}/publish`, owner);
    expect(pub.json()).toEqual({
      data: { created: 0, recalculated: 0, published: 1, skipped: [] },
    });
    // The 12th then has nothing left to do.
    await jump(PUBLISH_AT);
    expect(await run()).toMatchObject({ published: 0 });
  });

  it('"Publish all" before the drafts does not stop the 12th; removing a bonus never goes below 0', async () => {
    await setSalary(rahul.userId, 25_000);
    await jump('2026-12-05T06:00:00.000Z');
    const early = await call('POST', `/api/v1/salary/months/${MONTH}/publish`, owner);
    expect(early.json()).toEqual({
      data: { created: 0, recalculated: 0, published: 0, skipped: [] },
    });
    await jump(LATE_RUN_AT);
    expect(await run()).toMatchObject({ created: 1 });
    const slip = await slipOf(rahul.userId);
    expect(slip.total).toBe(0); // no hours

    const bonus = await call('POST', `/api/v1/salary/slips/${slip.id}/lines`, owner, {
      kind: 'BONUS',
      label: 'Bonus',
      amount: 1000,
    });
    const deduction = await call('POST', `/api/v1/salary/slips/${slip.id}/lines`, owner, {
      kind: 'DEDUCTION',
      label: 'Advance',
      amount: 600,
    });
    expect(data(deduction, PaySlipSchema).total).toBe(400);
    const bonusId = data(bonus, PaySlipSchema).lines[0]?.id ?? '';
    const refused = await call('DELETE', `/api/v1/salary/slips/${slip.id}/lines/${bonusId}`, owner);
    expect(refused.statusCode).toBe(409);
    expect(code(refused)).toBe('TOTAL_BELOW_ZERO');
    const tooBig = await call('POST', `/api/v1/salary/slips/${slip.id}/lines`, owner, {
      kind: 'BONUS',
      label: 'Huge',
      amount: 10_000_000,
    });
    expect(tooBig.statusCode, tooBig.body).toBe(201); // 1 crore is fine

    await jump(PUBLISH_AT);
    expect(await run()).toMatchObject({ published: 1 });
    // Salary answers are never cached.
    const read = await call('GET', `/api/v1/me/salary-slips/${slip.id}`, rahul.accessToken);
    expect(read.headers['cache-control']).toBe('no-store, private');
    const month = await call('GET', `/api/v1/salary/months/${MONTH}`, owner);
    expect(month.headers['cache-control']).toBe('no-store, private');
  });

  it('recalculate all reports out-of-date drafts; empty statements are not made; IST month edges', async () => {
    const free = await h.registerEmployee({
      email: 'neha@example.com',
      invite: { workType: 'FREELANCER' },
      body: { name: 'Neha Designer' },
    });
    await setSalary(rahul.userId, 25_000);
    await work(rahul.userId, '2026-11-01', '2026-11-30', 8);
    // 23:00 IST on 31 October to 01:00 IST on 1 November: 1 h belongs to November.
    // 23:00 IST on 30 November to 01:00 IST on 1 December: 1 h belongs to November.
    await h.db.workSession.createMany({
      data: (
        [
          ['2026-10-31T17:30:00.000Z', '2026-10-31T19:30:00.000Z'],
          ['2026-11-30T17:30:00.000Z', '2026-11-30T19:30:00.000Z'],
        ] as const
      ).map(([from, to]) => ({
        userId: rahul.userId,
        startedAt: new Date(from),
        countedFrom: new Date(from),
        endedAt: new Date(to),
        endReason: 'MANUAL_STOP' as const,
      })),
    });
    await jump(DRAFT_AT);
    expect(await run()).toMatchObject({ created: 1, failed: [] });
    const slip = await slipOf(rahul.userId);
    expect(slip.details).toMatchObject({ workedSec: (25 * 8 + 2) * 3600, workPay: 25_000 });
    // The freelancer completed no task in November: no Rs. 0 statement.
    expect((await overview()).slips.map((s) => s.userId)).toEqual([rahul.userId]);
    expect(await h.db.paySlip.count({ where: { userId: free.userId } })).toBe(0);

    // The deductions are now more than the new pay: refused, the draft stays as it was.
    const advance = await call('POST', `/api/v1/salary/slips/${slip.id}/lines`, owner, {
      kind: 'DEDUCTION',
      label: 'Advance',
      amount: 20_000,
    });
    expect(data(advance, PaySlipSchema).total).toBe(5_000);
    await h.db.workSession.deleteMany({ where: { userId: rahul.userId } });
    const one = await call('POST', `/api/v1/salary/slips/${slip.id}/recalculate`, owner);
    expect(one.statusCode).toBe(409);
    expect(code(one)).toBe('TOTAL_BELOW_ZERO');
    const all = await call('POST', `/api/v1/salary/months/${MONTH}/recalculate`, owner);
    expect(all.json()).toEqual({
      data: {
        created: 0,
        recalculated: 0,
        published: 0,
        skipped: [{ userId: rahul.userId, name: 'Rahul Verma', reason: 'BELOW_ZERO' }],
      },
    });
    expect((await slipOf(rahul.userId)).total).toBe(5_000);

    // The salary was cleared after the draft was made: the owner is told, not left guessing.
    expect((await setSalary(rahul.userId, null)).statusCode).toBe(200);
    const cleared = await call('POST', `/api/v1/salary/months/${MONTH}/recalculate`, owner);
    expect(cleared.json()).toMatchObject({
      data: { skipped: [{ userId: rahul.userId, reason: 'NO_SALARY' }] },
    });
  });

  it('salary amounts are never logged or put in the audit log', async () => {
    await setSalary(rahul.userId, 43_210);
    const read = await call('GET', `/api/v1/employees/${rahul.userId}/salary`, owner);
    expect(data(read, EmployeeSalarySchema).monthlySalary).toBe(43_210);
    const field = await h.registerEmployee({
      email: 'farhan@example.com',
      invite: { workType: 'FIELD' },
      body: { name: 'Farhan Ali' },
    });
    expect((await setSalary(field.userId, 12_345, 98_765)).statusCode).toBe(200);
    await work(rahul.userId, '2026-11-01', '2026-11-30', 8);
    await jump(PUBLISH_AT);
    await run();
    const slip = await slipOf(rahul.userId);
    await call('POST', `/api/v1/salary/slips/${slip.id}/unlock`, owner);
    await call('POST', `/api/v1/salary/slips/${slip.id}/lines`, owner, {
      kind: 'BONUS',
      label: 'Extra',
      amount: 7_654,
    });
    await call('GET', `/api/v1/salary/slips/${slip.id}/pdf`, owner);
    await h.drain();

    const audit = JSON.stringify(await h.db.auditLog.findMany());
    const logs = h.logs.join('\n');
    for (const amount of ['43210', '43,210', '12345', '98765', '987.65', '7654', '50864']) {
      expect(audit).not.toContain(amount);
      expect(logs).not.toContain(amount);
    }
    const actions = (
      await h.db.auditLog.findMany({ where: { action: { startsWith: 'salary' } } })
    ).map((a) => a.meta);
    // Both written at the same test-clock instant: compare without order.
    expect(actions).toHaveLength(2);
    expect(actions).toEqual(
      expect.arrayContaining([
        { hadSalary: false, hasSalary: true, hasKmRate: false },
        { hadSalary: false, hasSalary: true, hasKmRate: true },
      ]),
    );
  });
});
