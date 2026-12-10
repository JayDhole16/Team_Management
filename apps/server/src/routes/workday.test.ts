import {
  AgentConfigSchema,
  AgentLoginResponseSchema,
  AlertPageSchema,
  AlertSchema,
  BreakRequestViewSchema,
  CONSENT_VERSION,
  HeartbeatResultSchema,
  WorkdayStateSchema,
  type Alert,
  type WorkdayState,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { shortDaySweepDue } from '../jobs/workday';
import type { AppEvents } from '../lib/events';
import { autoCloseSessions } from '../services/session.service';
import { runWorkdayChecks, sweepShortDays } from '../services/workday.service';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

/**
 * Phase 16. The harness clock starts on Sunday 2026-10-18 10:30 IST (no day rules on Sundays),
 * so each test moves to Monday 2026-10-19 10:30 IST first.
 */
describe('breaks, extra-break requests and working-hours alerts (Phase 16)', () => {
  let h: Harness;
  let notices: AppEvents['workday:notice'][];
  const RAHUL = 'rahul@example.com'; // office worker, Development
  const PRIYA = 'priya@example.com'; // editor, sub-admin of Development
  const FARID = 'farid@example.com'; // field worker, Development (counts from Start day)
  let rahulId: string;
  let faridId: string;

  beforeEach(async () => {
    h = await createHarness();
    rahulId = (await h.registerEmployee({ email: RAHUL })).userId;
    const priya = await h.registerEmployee({
      email: PRIYA,
      body: { name: 'Priya Patel', jobRoleId: h.role('editor').id },
    });
    faridId = (
      await h.registerEmployee({
        email: FARID,
        invite: { workType: 'FIELD' },
        body: { name: 'Farid Khan' },
      })
    ).userId;
    const owner = await h.ownerToken();
    const depts = (
      await h.app.inject({ method: 'GET', url: '/api/v1/departments', headers: bearer(owner) })
    ).json<{ data: { id: string; name: string }[] }>().data;
    const dev = depts.find((d) => d.name === 'Development');
    if (!dev) throw new Error('no Development');
    const grant = await h.app.inject({
      method: 'PUT',
      url: `/api/v1/employees/${priya.userId}/sub-admin`,
      headers: bearer(owner),
      payload: { departmentIds: [dev.id] },
    });
    expect(grant.statusCode, grant.body).toBe(200);
    notices = [];
    h.app.serviceContext.bus.on('workday:notice', (e) => notices.push(e));
    h.clock.advanceMinutes(24 * 60); // Monday 10:30 IST
  });

  /** A fresh token each time: the tests move the clock past the 15 min access-token life. */
  const call = async (method: HTTPMethods, url: string, who: string, payload?: unknown) => {
    const token = who === 'owner' ? await h.ownerToken() : await h.login(who, EMPLOYEE_PASSWORD);
    return h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  };
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);
  const code = (res: { json: <U>() => U }) => res.json<{ error: { code: string } }>().error.code;
  const state = async (who = RAHUL): Promise<WorkdayState> =>
    data(await call('GET', '/api/v1/me/workday', who), WorkdayStateSchema);
  const start = async (who = RAHUL) => {
    const res = await call('POST', '/api/v1/sessions/start', who);
    expect(res.statusCode, res.body).toBe(200);
  };
  const stop = (body?: object, who = RAHUL) => call('POST', '/api/v1/sessions/stop', who, body);
  const checks = () => runWorkdayChecks(h.app.serviceContext);
  const ownerAlerts = async (): Promise<Alert[]> =>
    data(await call('GET', '/api/v1/alerts?status=all', 'owner'), AlertPageSchema).items;
  const teamAlerts = async (): Promise<Alert[]> =>
    data(await call('GET', '/api/v1/team/alerts?status=all', PRIYA), AlertPageSchema).items;
  const workdayAlerts = (alerts: Alert[], kind: string) =>
    alerts.filter((a) => a.kind === 'WORKDAY' && a.workdayKind === kind);

  /** Lunch, tea, tea (each resumed at once): the day's breaks are over. */
  async function useAllBreaks() {
    await start();
    for (const kind of ['LUNCH', 'TEA', 'TEA']) {
      expect((await stop({ breakKind: kind })).statusCode).toBe(200);
      h.clock.advanceMinutes(kind === 'LUNCH' ? 30 : 15);
      await start();
    }
  }

  describe('break choices', () => {
    it('offers Lunch and Tea, each once / twice, with the real length counted', async () => {
      await start();
      const before = await state();
      expect(before).toMatchObject({
        rulesOn: true,
        offReason: null,
        choices: ['LUNCH', 'TEA'],
        breaksOver: false,
        breakLeftSec: 3600,
        currentBreak: null,
      });

      expect((await stop({ breakKind: 'LUNCH' })).statusCode).toBe(200);
      const onLunch = await state();
      expect(onLunch.choices).toEqual([]);
      expect(onLunch.currentBreak).toMatchObject({ kind: 'LUNCH' });
      expect(
        Date.parse(onLunch.currentBreak?.plannedEndAt ?? '') -
          Date.parse(onLunch.currentBreak?.startedAt ?? ''),
      ).toBe(30 * 60_000);

      // Back after 25 minutes: 35 left, Tea still fits.
      h.clock.advanceMinutes(25);
      await start();
      const afterLunch = await state();
      expect(afterLunch).toMatchObject({
        lunchTaken: true,
        choices: ['TEA'],
        breakUsedSec: 25 * 60,
        breakLeftSec: 35 * 60,
        currentBreak: null,
      });

      // Lunch again is refused, and the session stays open.
      const again = await stop({ breakKind: 'LUNCH' });
      expect(again.statusCode).toBe(409);
      expect(code(again)).toBe('BREAK_NOT_AVAILABLE');
      expect(await h.db.workSession.count({ where: { userId: rahulId, endedAt: null } })).toBe(1);

      for (let i = 0; i < 2; i += 1) {
        expect((await stop({ breakKind: 'TEA' })).statusCode).toBe(200);
        h.clock.advanceMinutes(15);
        await start();
      }
      const done = await state();
      expect(done).toMatchObject({ teasTaken: 2, choices: [], breaksOver: true });
      expect(await h.db.workBreak.count({ where: { userId: rahulId } })).toBe(3);
    });

    it('a long lunch leaves too little for a tea: the breaks are over', async () => {
      await start();
      await stop({ breakKind: 'LUNCH' });
      h.clock.advanceMinutes(50);
      await start();
      expect(await state()).toMatchObject({ breakLeftSec: 600, choices: [], breaksOver: true });
    });

    it("an older agent's plain Stop is a plain break while a choice fits, refused after", async () => {
      await start();
      const plain = await stop();
      expect(plain.statusCode).toBe(200);
      const row = await h.db.workBreak.findFirstOrThrow({ where: { userId: rahulId } });
      // Planned as the longest choice that fits, so the reminder and overrun alert still come.
      expect(row).toMatchObject({ kind: 'UNSPECIFIED', plannedMin: 30 });
      h.clock.advanceMinutes(55);
      await start();
      // 5 minutes left: no choice fits.
      const refused = await stop();
      expect(refused.statusCode).toBe(409);
      expect(code(refused)).toBe('BREAK_NEEDS_APPROVAL');
      expect(refused.json<{ error: { message: string } }>().error.message).toContain(
        'Your breaks for today are over',
      );
    });

    it('End day ends a running break; Resume ends it too', async () => {
      await start();
      await stop({ breakKind: 'TEA' });
      h.clock.advanceMinutes(10);
      await start();
      let row = await h.db.workBreak.findFirstOrThrow({ where: { userId: rahulId } });
      expect(row.endedAt?.toISOString()).toBe(h.clock.now().toISOString());
      await stop({ breakKind: 'TEA' });
      h.clock.advanceMinutes(5);
      expect((await call('POST', '/api/v1/sessions/end-day', RAHUL)).statusCode).toBe(200);
      row = await h.db.workBreak.findFirstOrThrow({
        where: { userId: rahulId },
        orderBy: { startedAt: 'desc' },
      });
      expect(row.endedAt?.toISOString()).toBe(h.clock.now().toISOString());
    });
  });

  describe('extra break requests', () => {
    it('only after the breaks are over and while working; the owner approves; taken once', async () => {
      await start();
      const early = await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 20 });
      expect(code(early)).toBe('BREAK_CHOICES_LEFT');

      await stop({ breakKind: 'LUNCH' });
      h.clock.advanceMinutes(30);
      await start();
      await stop({ breakKind: 'TEA' });
      h.clock.advanceMinutes(15);
      await start();
      await stop({ breakKind: 'TEA' });
      h.clock.advanceMinutes(15);
      // On a break: not working, so no request.
      const onBreak = await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 20 });
      expect(code(onBreak)).toBe('NOT_WORKING');
      await start();

      // Out of range minutes are refused.
      expect(
        (await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 90 })).statusCode,
      ).toBe(400);
      const asked = await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 20 });
      expect(asked.statusCode, asked.body).toBe(201);
      const request = data(asked, BreakRequestViewSchema);
      expect(request).toMatchObject({ minutes: 20, status: 'PENDING' });
      expect(code(await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 10 }))).toBe(
        'BREAK_REQUEST_OPEN',
      );
      expect((await state()).request).toMatchObject({ id: request.id, status: 'PENDING' });

      // The owner gets it (with the minutes); the department's sub-admin does not.
      await h.drain();
      const [alert] = workdayAlerts(await ownerAlerts(), 'BREAK_REQUEST');
      expect(alert).toMatchObject({
        employeeId: rahulId,
        workdayMinutes: 20,
        notified: true,
        breakRequest: { id: request.id, minutes: 20, status: 'PENDING' },
      });
      expect(workdayAlerts(await teamAlerts(), 'BREAK_REQUEST')).toHaveLength(0);
      if (!alert) throw new Error('no alert');

      // Without an answer it cannot be taken; Acknowledge does not answer it.
      expect(code(await stop({ breakKind: 'EXTRA' }))).toBe('BREAK_NEEDS_APPROVAL');
      expect(code(await call('PATCH', `/api/v1/alerts/${alert.id}/ack`, 'owner'))).toBe(
        'BREAK_REQUEST_PENDING',
      );
      const ackAll = await call('POST', '/api/v1/alerts/ack-all', 'owner', {
        upTo: h.clock.now().toISOString(),
      });
      expect(ackAll.statusCode).toBe(200);
      expect((await h.db.alert.findUniqueOrThrow({ where: { id: alert.id } })).ownerAckAt).toBe(
        null,
      );

      // Only the owner answers.
      const url = `/api/v1/break-requests/${request.id}/approve`;
      expect((await call('POST', url, RAHUL)).statusCode).toBe(403);
      expect((await call('POST', url, PRIYA)).statusCode).toBe(403);
      const approved = await call('POST', url, 'owner');
      expect(approved.statusCode, approved.body).toBe(200);
      expect(data(approved, AlertSchema)).toMatchObject({
        ownerAckAt: h.clock.now().toISOString(),
        breakRequest: { status: 'APPROVED', decidedByName: 'Test Owner' },
      });
      expect(notices).toContainEqual(
        expect.objectContaining({ userId: rahulId, kind: 'BREAK_APPROVED', minutes: 20 }),
      );
      expect(code(await call('POST', url, 'owner'))).toBe('BREAK_REQUEST_CLOSED');
      const audit = await h.db.auditLog.findFirst({ where: { action: 'break_request.approved' } });
      expect(audit?.entityId).toBe(request.id);

      const approvedState = await state();
      expect(approvedState.request?.status).toBe('APPROVED');
      expect(approvedState.notices.map((n) => n.kind)).toContain('BREAK_APPROVED');

      // Taken once, with its own reminder length.
      expect((await stop({ breakKind: 'EXTRA' })).statusCode).toBe(200);
      const extra = await h.db.workBreak.findFirstOrThrow({ where: { kind: 'EXTRA' } });
      expect(extra.plannedMin).toBe(20);
      expect(
        await h.db.breakRequest.findUniqueOrThrow({ where: { id: request.id } }),
      ).toMatchObject({ status: 'USED', breakId: extra.id });
      h.clock.advanceMinutes(20);
      await start();
      expect(code(await stop({ breakKind: 'EXTRA' }))).toBe('BREAK_NEEDS_APPROVAL');
    });

    it('rejected: the employee is told and cannot take it', async () => {
      await useAllBreaks();
      const request = data(
        await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 15 }),
        BreakRequestViewSchema,
      );
      const res = await call('POST', `/api/v1/break-requests/${request.id}/reject`, 'owner');
      expect(res.statusCode).toBe(200);
      expect(data(res, AlertSchema).breakRequest?.status).toBe('REJECTED');
      expect(notices).toContainEqual(
        expect.objectContaining({ userId: rahulId, kind: 'BREAK_REJECTED' }),
      );
      expect(code(await stop({ breakKind: 'EXTRA' }))).toBe('BREAK_NEEDS_APPROVAL');
      // They may ask again.
      expect(
        (await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 5 })).statusCode,
      ).toBe(201);
    });

    it("yesterday's request cannot be approved after midnight: it expires", async () => {
      await useAllBreaks();
      const asked = data(
        await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 20 }),
        BreakRequestViewSchema,
      );
      h.clock.advanceMinutes(12 * 60 + 31); // Tuesday 00:01, before the job ran
      const late = await call('POST', `/api/v1/break-requests/${asked.id}/approve`, 'owner');
      expect(late.statusCode).toBe(409);
      expect(code(late)).toBe('BREAK_REQUEST_CLOSED');
      expect((await h.db.breakRequest.findUniqueOrThrow({ where: { id: asked.id } })).status).toBe(
        'EXPIRED',
      );
      expect(notices.filter((n) => n.kind === 'BREAK_APPROVED')).toEqual([]);
      // Approve and reject take no input.
      expect(
        (await call('POST', `/api/v1/break-requests/${asked.id}/reject`, 'owner', { x: 1 }))
          .statusCode,
      ).toBe(400);
    });

    it('the employee can cancel; End day expires an open request', async () => {
      await useAllBreaks();
      const first = data(
        await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 10 }),
        BreakRequestViewSchema,
      );
      // Someone else's request is not found.
      expect(
        (await call('DELETE', `/api/v1/me/break-requests/${first.id}`, PRIYA)).statusCode,
      ).toBe(404);
      const cancelled = await call('DELETE', `/api/v1/me/break-requests/${first.id}`, RAHUL);
      expect(data(cancelled, BreakRequestViewSchema).status).toBe('CANCELLED');
      expect(code(await call('POST', `/api/v1/break-requests/${first.id}/approve`, 'owner'))).toBe(
        'BREAK_REQUEST_CLOSED',
      );
      const firstAlert = await h.db.alert.findFirstOrThrow({
        where: { breakRequest: { id: first.id } },
      });
      expect(firstAlert.ownerAckAt).not.toBeNull();

      const second = data(
        await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 10 }),
        BreakRequestViewSchema,
      );
      await call('POST', '/api/v1/sessions/end-day', RAHUL);
      expect((await h.db.breakRequest.findUniqueOrThrow({ where: { id: second.id } })).status).toBe(
        'EXPIRED',
      );
      expect(code(await call('POST', `/api/v1/break-requests/${second.id}/approve`, 'owner'))).toBe(
        'BREAK_REQUEST_CLOSED',
      );
      // Cancel and expiry are audited (minutes only).
      expect(
        await h.db.auditLog.count({
          where: { action: 'break_request.cancelled', entityId: first.id },
        }),
      ).toBe(1);
      expect(
        await h.db.auditLog.count({
          where: { action: 'break_request.expired', entityId: second.id },
        }),
      ).toBe(1);
    });

    it('an approved request not used by midnight expires', async () => {
      await useAllBreaks();
      const request = data(
        await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 10 }),
        BreakRequestViewSchema,
      );
      await call('POST', `/api/v1/break-requests/${request.id}/approve`, 'owner');
      h.clock.advanceMinutes(14 * 60); // Tuesday 00:30
      const result = await checks();
      expect(result.requestsExpired).toBe(1);
      expect(
        (await h.db.breakRequest.findUniqueOrThrow({ where: { id: request.id } })).status,
      ).toBe('EXPIRED');
    });
  });

  describe('reminders and alerts', () => {
    it('reminds at the end of the break and alerts owner and sub-admin 5 minutes later, once', async () => {
      await start();
      await stop({ breakKind: 'TEA' });
      h.clock.advanceMinutes(14);
      expect(await checks()).toMatchObject({ reminded: 0, overrun: 0 });
      h.clock.advanceMinutes(1);
      expect(await checks()).toMatchObject({ reminded: 1, overrun: 0 });
      expect(notices).toContainEqual(
        expect.objectContaining({ userId: rahulId, kind: 'BREAK_TIME_UP', minutes: 15 }),
      );
      expect((await state()).notices.map((n) => n.kind)).toEqual(['BREAK_TIME_UP']);
      expect(await checks()).toMatchObject({ reminded: 0, overrun: 0 });
      h.clock.advanceMinutes(5);
      expect(await checks()).toMatchObject({ reminded: 0, overrun: 1 });
      expect(await checks()).toMatchObject({ overrun: 0 });
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_OVERRUN')).toHaveLength(1);
      expect(workdayAlerts(await teamAlerts(), 'BREAK_OVERRUN')).toEqual([
        expect.objectContaining({ employeeId: rahulId, workdayMinutes: 15 }),
      ]);
    });

    it('no reminder when the employee is back in time', async () => {
      await start();
      await stop({ breakKind: 'LUNCH' });
      h.clock.advanceMinutes(29);
      await start();
      h.clock.advanceMinutes(10);
      expect(await checks()).toMatchObject({ reminded: 0, overrun: 0 });
    });

    it('"8 hours done" once, then DAY_OVER_9H for employee and owner once', async () => {
      await start(FARID); // field worker: counts from Start day
      h.clock.advanceMinutes(8 * 60 - 1);
      expect(await checks()).toMatchObject({ eightHours: 0, overNine: 0 });
      h.clock.advanceMinutes(1);
      expect(await checks()).toMatchObject({ eightHours: 1, overNine: 0 });
      expect(notices).toEqual([
        expect.objectContaining({ userId: faridId, kind: 'EIGHT_HOURS', minutes: 480 }),
      ]);
      expect(await checks()).toMatchObject({ eightHours: 0 });

      // 9 hours since Start day (on a break counts: the day is not ended).
      await stop({}, FARID);
      h.clock.advanceMinutes(60);
      expect(await checks()).toMatchObject({ overNine: 1 });
      expect(await checks()).toMatchObject({ overNine: 0 });
      // The plain break gets its reminder too (planned as Lunch, the longest choice that fits).
      expect(notices.map((n) => n.kind)).toEqual(['EIGHT_HOURS', 'BREAK_TIME_UP', 'DAY_OVER_9H']);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'DAY_OVER_9H')).toEqual([
        expect.objectContaining({ employeeId: faridId, workdayMinutes: 480 }),
      ]);
      expect(workdayAlerts(await teamAlerts(), 'DAY_OVER_9H')).toHaveLength(1);
      // Over 8 hours: End day is not short.
      await call('POST', '/api/v1/sessions/end-day', FARID);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'DAY_SHORT')).toHaveLength(0);
    });

    it('no 9 h alert after End day', async () => {
      await start(FARID);
      h.clock.advanceMinutes(8 * 60 + 30);
      await call('POST', '/api/v1/sessions/end-day', FARID);
      h.clock.advanceMinutes(60);
      expect(await checks()).toMatchObject({ overNine: 0 });
    });

    it('DAY_SHORT at the first End day under 8 hours, once a day', async () => {
      await start(FARID);
      h.clock.advanceMinutes(120);
      await call('POST', '/api/v1/sessions/end-day', FARID);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'DAY_SHORT')).toEqual([
        expect.objectContaining({ employeeId: faridId, workdayMinutes: 120 }),
      ]);
      expect(workdayAlerts(await teamAlerts(), 'DAY_SHORT')).toHaveLength(1);
      // Start work again and end again: no second alert.
      await start(FARID);
      h.clock.advanceMinutes(30);
      await call('POST', '/api/v1/sessions/end-day', FARID);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'DAY_SHORT')).toHaveLength(1);
    });

    it('work past midnight: no 9 h alert the next morning (code review 2026-12-10)', async () => {
      h.clock.advanceMinutes(9 * 60 + 30); // Monday 20:00
      await start(FARID);
      h.clock.advanceMinutes(4 * 60 + 30); // Tuesday 00:30
      await stop({}, FARID);
      h.clock.advanceMinutes(8 * 60 + 30); // Tuesday 09:00, nothing started today
      expect(await checks()).toMatchObject({ overNine: 0, eightHours: 0 });
      expect(notices.filter((n) => n.kind === 'DAY_OVER_9H')).toEqual([]);
    });

    it('End day after midnight: no short day for today, and the 00:05 sweep waits', async () => {
      h.clock.advanceMinutes(9 * 60 + 30); // Monday 20:00
      await start(FARID);
      h.clock.advanceMinutes(4 * 60 + 5); // Tuesday 00:05, still working
      expect(await sweepShortDays(h.app.serviceContext, '2026-10-19')).toBe(0);
      h.clock.advanceMinutes(25);
      await call('POST', '/api/v1/sessions/end-day', FARID);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'DAY_SHORT')).toEqual([]);
    });

    it('00:05 sweep: DAY_SHORT for a worked day that was never ended, once', async () => {
      await start(FARID);
      h.clock.advanceMinutes(180);
      await stop({}, FARID); // a break, never ended
      await start(RAHUL);
      h.clock.advanceMinutes(30);
      await call('POST', '/api/v1/sessions/end-day', RAHUL); // ended: alerted at End day
      h.clock.advanceMinutes(10 * 60 + 5); // Tuesday 00:05
      expect(shortDaySweepDue(new Date('2026-10-19T18:34:00.000Z'), null)).toBeNull(); // 00:04
      expect(shortDaySweepDue(h.clock.now(), null)).toBe('2026-10-19');
      expect(shortDaySweepDue(h.clock.now(), '2026-10-19')).toBeNull();
      expect(await sweepShortDays(h.app.serviceContext, '2026-10-19')).toBe(1);
      expect(await sweepShortDays(h.app.serviceContext, '2026-10-19')).toBe(0);
      await h.drain();
      const short = workdayAlerts(await ownerAlerts(), 'DAY_SHORT');
      expect(short.map((a) => [a.employeeId, a.workdayMinutes]).sort()).toEqual(
        [
          [faridId, 180],
          [rahulId, 0],
        ].sort(),
      );
      // The break left open over midnight is closed at midnight.
      expect((await checks()).breaksClosed).toBe(1);
      const brk = await h.db.workBreak.findFirstOrThrow({ where: { userId: faridId } });
      expect(brk.endedAt?.toISOString()).toBe('2026-10-19T18:30:00.000Z');
    });
  });

  describe('days without rules', () => {
    it('Sunday: plain break, no choices, nothing stored', async () => {
      h.clock.advanceMinutes(6 * 24 * 60); // Sunday 2026-10-25
      await start();
      expect(await state()).toMatchObject({
        rulesOn: false,
        offReason: 'SUNDAY',
        choices: [],
        breaksOver: false,
      });
      expect((await stop()).statusCode).toBe(200);
      expect(await h.db.workBreak.count()).toBe(0);
    });

    it('a holiday, paid leave and freelancers have no rules and no alerts', async () => {
      // Holiday today for everyone.
      const holiday = await call('POST', '/api/v1/holidays', 'owner', {
        day: '2026-10-19',
        name: 'Test holiday',
      });
      expect(holiday.statusCode).toBe(201);
      expect(await state()).toMatchObject({
        rulesOn: false,
        offReason: 'HOLIDAY',
        holidayName: 'Test holiday',
      });
      await start(FARID);
      h.clock.advanceMinutes(9 * 60 + 5);
      expect(await checks()).toMatchObject({ eightHours: 0, overNine: 0 });
      await call('POST', '/api/v1/sessions/end-day', FARID);
      expect(
        (await ownerAlerts()).filter((a) => a.kind === 'WORKDAY' && a.employeeId === faridId),
      ).toHaveLength(0);
      expect(await sweepShortDays(h.app.serviceContext, '2026-10-19')).toBe(0);

      // Paid leave on Tuesday for Rahul.
      h.clock.advanceMinutes(24 * 60);
      await call('POST', `/api/v1/employees/${rahulId}/paid-leave`, 'owner', {
        from: '2026-10-20',
        to: '2026-10-20',
      });
      expect(await state()).toMatchObject({ rulesOn: false, offReason: 'PAID_LEAVE' });
      await start();
      expect((await stop({ breakKind: 'LUNCH' })).statusCode).toBe(200);
      expect(await h.db.workBreak.count({ where: { userId: rahulId } })).toBe(0);
    });

    it('freelancers: no rules', async () => {
      await h.registerEmployee({ email: 'farah@example.com', invite: { workType: 'FREELANCER' } });
      expect(await state('farah@example.com')).toMatchObject({
        rulesOn: false,
        offReason: 'FREELANCER',
      });
      expect(
        code(await call('POST', '/api/v1/me/break-requests', 'farah@example.com', { minutes: 5 })),
      ).toBe('NO_BREAK_RULES');
    });

    it('the owner has no working day', async () => {
      expect((await call('GET', '/api/v1/me/workday', 'owner')).statusCode).toBe(403);
    });
  });

  describe('leaving: quit, sign-out, a silent agent (decided 2026-12-11)', () => {
    /** Signs Rahul in on a desktop agent; returns its auth header and a heartbeat sender. */
    async function agent(installId = '4f1c2d3e-5a6b-4c7d-8e9f-0a1b2c3d4e5f') {
      const login = await h.app.inject({
        method: 'POST',
        url: '/api/v1/agent/login',
        payload: {
          email: RAHUL,
          password: EMPLOYEE_PASSWORD,
          consentVersion: CONSENT_VERSION,
          device: {
            installId,
            os: 'windows',
            osVersion: '10',
            hostname: 'RAHUL-PC',
            agentVersion: '0.9.0',
          },
        },
      });
      expect(login.statusCode, login.body).toBe(200);
      const headers = bearer(
        AgentLoginResponseSchema.parse(login.json<{ data: unknown }>().data).deviceToken,
      );
      const beat = (at: Date[]) =>
        h.app.inject({
          method: 'POST',
          url: '/api/v1/agent/heartbeat',
          headers,
          payload: { heartbeats: at.map((t) => ({ at: t.toISOString(), state: 'ACTIVE' })) },
        });
      return { headers, beat };
    }
    const breaks = () =>
      h.db.workBreak.findMany({ where: { userId: rahulId }, orderBy: { startedAt: 'asc' } });
    const minutesAgo = (m: number) => new Date(h.clock.now().getTime() - m * 60_000);

    it('quit with a Tea left: a Tea break; then a 15-min Away break when only Lunch fits', async () => {
      await start();
      expect((await stop({ breakKind: 'AWAY' })).statusCode).toBe(200);
      expect((await state()).currentBreak).toMatchObject({ kind: 'TEA', awayReason: 'QUIT' });
      h.clock.advanceMinutes(15);
      await start();
      await stop({ breakKind: 'TEA' });
      h.clock.advanceMinutes(10);
      await start();
      // Lunch still fits (35 min left), no Tea is left: Away, 15 min, no alert.
      expect((await stop({ breakKind: 'AWAY', awayReason: 'SIGN_OUT' })).statusCode).toBe(200);
      const away = await state();
      expect(away.currentBreak).toMatchObject({ kind: 'AWAY', awayReason: 'SIGN_OUT' });
      expect(
        Date.parse(away.currentBreak?.plannedEndAt ?? '') -
          Date.parse(away.currentBreak?.startedAt ?? ''),
      ).toBe(15 * 60_000);
      expect(away.teasTaken).toBe(2);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toHaveLength(0);
    });

    it('with the breaks over: an Away break, and the owner and sub-admin are told once', async () => {
      await useAllBreaks();
      expect((await stop({ breakKind: 'AWAY' })).statusCode).toBe(200);
      expect((await state()).currentBreak).toMatchObject({ kind: 'AWAY', awayReason: 'QUIT' });
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toEqual([
        expect.objectContaining({ employeeId: rahulId, workdayMinutes: 15 }),
      ]);
      expect(workdayAlerts(await teamAlerts(), 'BREAK_UNAPPROVED')).toHaveLength(1);
      // Stop again while on the break: nothing open, nothing new.
      expect((await stop({ breakKind: 'AWAY' })).statusCode).toBe(200);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toHaveLength(1);
    });

    it('an approved extra break is used when they leave', async () => {
      await useAllBreaks();
      const asked = await call('POST', '/api/v1/me/break-requests', RAHUL, { minutes: 20 });
      const request = data(asked, BreakRequestViewSchema);
      await call('POST', `/api/v1/break-requests/${request.id}/approve`, 'owner');
      expect((await stop({ breakKind: 'AWAY' })).statusCode).toBe(200);
      expect((await state()).currentBreak).toMatchObject({ kind: 'EXTRA', awayReason: 'QUIT' });
      expect(
        (await h.db.breakRequest.findUniqueOrThrow({ where: { id: request.id } })).status,
      ).toBe('USED');
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toHaveLength(0);
    });

    it('web sign-out: the time away is a break', async () => {
      const login = await h.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: RAHUL, password: EMPLOYEE_PASSWORD },
      });
      const cookie = login.cookies.find((c) => c.name === 'lk_refresh');
      if (!cookie) throw new Error('no refresh cookie');
      await start();
      h.clock.advanceMinutes(30);
      const out = await h.app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        cookies: { lk_refresh: cookie.value },
      });
      expect(out.statusCode).toBe(200);
      expect(await breaks()).toEqual([
        expect.objectContaining({ kind: 'TEA', awayReason: 'SIGN_OUT', startedAt: h.clock.now() }),
      ]);
    });

    it('agent sign-out with the breaks over: an Away break and BREAK_UNAPPROVED', async () => {
      await useAllBreaks();
      const { headers } = await agent();
      const out = await h.app.inject({ method: 'POST', url: '/api/v1/agent/logout', headers });
      expect(out.statusCode, out.body).toBe(200);
      expect((await breaks()).at(-1)).toMatchObject({ kind: 'AWAY', awayReason: 'SIGN_OUT' });
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toHaveLength(1);
    });

    it('a silent agent: a break from its last heartbeat, no BREAK_UNAPPROVED', async () => {
      await useAllBreaks();
      const { beat } = await agent();
      await beat([h.clock.now()]);
      const last = h.clock.now();
      h.clock.advanceMinutes(4);
      expect((await autoCloseSessions(h.app.serviceContext)).autoClosed).toBe(1);
      expect((await breaks()).at(-1)).toMatchObject({
        kind: 'AWAY',
        awayReason: 'AGENT_SILENT',
        startedAt: last,
        endedAt: null,
      });
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toHaveLength(0);
    });

    it('a silent agent that was only offline: its saved heartbeats remove the break and its alert', async () => {
      await start();
      const { beat } = await agent();
      await beat([h.clock.now()]);
      // Offline for 25 minutes: auto-closed after 3, a Tea from the last heartbeat, which runs
      // over (reminder at 15, BREAK_OVERRUN at 20).
      for (let m = 0; m < 25; m += 1) {
        h.clock.advanceMinutes(1);
        await autoCloseSessions(h.app.serviceContext);
        await checks();
      }
      expect((await breaks())[0]).toMatchObject({ kind: 'TEA', awayReason: 'AGENT_SILENT' });
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_OVERRUN')).toHaveLength(1);

      // Back online: the queue sends a heartbeat every minute of those 25.
      const res = await beat(Array.from({ length: 26 }, (_, i) => minutesAgo(25 - i)));
      expect(res.statusCode, res.body).toBe(200);
      expect(await breaks()).toEqual([]);
      expect(await h.db.workSession.count({ where: { userId: rahulId, endedAt: null } })).toBe(1);
      const overrun = workdayAlerts(await ownerAlerts(), 'BREAK_OVERRUN');
      expect(overrun[0]?.ownerAckAt).not.toBeNull();
      expect((await state()).teasTaken).toBe(0);
      const audit = await h.db.auditLog.findMany({
        where: { action: 'work_break.removed_agent_offline', entityId: rahulId },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]?.meta).toMatchObject({ overrunAlertClosed: true });
    });

    it('a Start / Stop AWAY loop beeps the owner once a day; later ones are stored quietly', async () => {
      await useAllBreaks();
      await stop({ breakKind: 'AWAY' });
      h.clock.advanceMinutes(5);
      await start();
      await stop({ breakKind: 'AWAY' });
      await h.drain();
      const alerts = workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED');
      expect(alerts.map((a) => a.notified).sort()).toEqual([false, true]);
    });

    it('a silent break taken with the breaks over is reported when they come back', async () => {
      await useAllBreaks();
      const { beat } = await agent();
      await beat([h.clock.now()]);
      h.clock.advanceMinutes(4);
      await autoCloseSessions(h.app.serviceContext);
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toHaveLength(0);
      // The agent was quit or crashed: no saved heartbeats; they press Start again.
      h.clock.advanceMinutes(10);
      await start();
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_UNAPPROVED')).toEqual([
        expect.objectContaining({ employeeId: rahulId, notified: true }),
      ]);
    });

    it('a silent break moved by saved heartbeats is due again from its new start', async () => {
      await start();
      const { beat } = await agent();
      await beat([h.clock.now()]);
      for (let m = 0; m < 25; m += 1) {
        h.clock.advanceMinutes(1);
        await autoCloseSessions(h.app.serviceContext);
        await checks();
      }
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_OVERRUN')).toHaveLength(1);
      // Worked offline for 15 more minutes, then the laptop slept: the heartbeats stop 10
      // minutes ago, so the session closes again there and the break starts then.
      const res = await beat(Array.from({ length: 16 }, (_, i) => minutesAgo(25 - i)));
      expect(res.statusCode, res.body).toBe(200);
      const moved = await breaks();
      expect(moved).toEqual([
        expect.objectContaining({
          awayReason: 'AGENT_SILENT',
          startedAt: minutesAgo(10),
          remindedAt: null,
          overrunAlertedAt: null,
          overrunAlertId: null,
        }),
      ]);
      expect(workdayAlerts(await ownerAlerts(), 'BREAK_OVERRUN')[0]?.ownerAckAt).not.toBeNull();
    });

    it('no break on a day without rules', async () => {
      h.clock.advanceMinutes(6 * 24 * 60); // Sunday
      await start();
      expect((await stop({ breakKind: 'AWAY' })).statusCode).toBe(200);
      const { beat } = await agent();
      await start();
      await beat([h.clock.now()]);
      h.clock.advanceMinutes(4);
      await autoCloseSessions(h.app.serviceContext);
      expect(await breaks()).toEqual([]);
    });
  });

  describe('the 9-hour clock: End day pauses it (decided 2026-12-11)', () => {
    it('Start work again after End day carries on from where the day stopped', async () => {
      await start(FARID); // Monday 10:30
      h.clock.advanceMinutes(7 * 60); // 17:30
      await call('POST', '/api/v1/sessions/end-day', FARID);
      h.clock.advanceMinutes(3 * 60); // 20:30: 10 h since Start day, 7 h at work
      await start(FARID);
      expect(await checks()).toMatchObject({ overNine: 0 });
      h.clock.advanceMinutes(2 * 60 - 1);
      expect(await checks()).toMatchObject({ overNine: 0 });
      h.clock.advanceMinutes(1); // 9 h at work
      expect(await checks()).toMatchObject({ overNine: 1 });
      await h.drain();
      expect(workdayAlerts(await ownerAlerts(), 'DAY_OVER_9H')).toHaveLength(1);
    });
  });

  it('the desktop agent gets the day in its config and heartbeat answers', async () => {
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email: RAHUL,
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'windows',
          osVersion: '10',
          hostname: 'RAHUL-PC',
          agentVersion: '0.9.0',
        },
      },
    });
    const { deviceToken, config } = AgentLoginResponseSchema.parse(
      login.json<{ data: unknown }>().data,
    );
    expect(config.workday).toMatchObject({ rulesOn: true, choices: ['LUNCH', 'TEA'] });
    const device = bearer(deviceToken);
    await h.app.inject({ method: 'POST', url: '/api/v1/sessions/start', headers: device });
    const beat = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/heartbeat',
      headers: device,
      payload: { heartbeats: [{ at: h.clock.now().toISOString(), state: 'ACTIVE' }] },
    });
    const result = HeartbeatResultSchema.parse(beat.json<{ data: unknown }>().data);
    expect(result.workday).toMatchObject({ rulesOn: true, choices: ['LUNCH', 'TEA'] });
    // A plain Stop from an older agent (no body) is a plain break.
    await h.app.inject({ method: 'POST', url: '/api/v1/sessions/stop', headers: device });
    const after = AgentConfigSchema.parse(
      (await h.app.inject({ method: 'GET', url: '/api/v1/agent/config', headers: device })).json<{
        data: unknown;
      }>().data,
    );
    expect(after.workday?.currentBreak).toMatchObject({
      kind: 'UNSPECIFIED',
      plannedEndAt: new Date(h.clock.now().getTime() + 30 * 60_000).toISOString(),
    });
  });
});
