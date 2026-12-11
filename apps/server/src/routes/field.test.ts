import {
  AgentLoginResponseSchema,
  CONSENT_VERSION,
  FIELD_START_END_MAX_PER_DAY,
  FieldVisitsSchema,
  FieldWorkerOptionSchema,
  LiveListSchema,
  MyConsentSchema,
  MyFieldDaySchema,
  MyTravelSchema,
  TRACK_BATCH_MAX,
  TRACK_MAX_PER_DAY,
  TrackResultSchema,
  TodayHoursSchema,
  WorkSessionSchema,
  type FieldLocation,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { checkIn as checkInService, pruneFieldPoints } from '../services/field.service';
import { haversineKm, roundKm } from '../services/field-distance';
import { autoCloseSessions, startSession } from '../services/session.service';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

// Mumbai: the office, a client and another client (straight-line distances in field-distance).
const OFFICE = { lat: 18.9398, lng: 72.8355 };
const CLIENT_A = { lat: 18.922, lng: 72.8347 };
const CLIENT_B = { lat: 19.0544, lng: 72.8406 };
const at = (p: { lat: number; lng: number }): FieldLocation => ({
  status: 'OK',
  ...p,
  accuracyM: 25,
});

/** Phase 15: field workers (website only, location at three moments, owner-only visits). */
describe('field workers (Phase 15)', () => {
  let h: Harness;
  let owner: string;
  let field: { userId: string; accessToken: string };

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({
      method,
      url,
      headers: bearer(token),
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
  const start = (token: string, body?: unknown) =>
    call('POST', '/api/v1/sessions/start', token, body);
  const endDay = (token: string, body?: unknown) =>
    call('POST', '/api/v1/sessions/end-day', token, body);
  const checkIn = (token: string, body: unknown) =>
    call('POST', '/api/v1/field/check-in', token, body);
  const visits = async (month = '2026-10') => {
    const res = await call(
      'GET',
      `/api/v1/field/visits?userId=${field.userId}&month=${month}`,
      owner,
    );
    expect(res.statusCode, res.body).toBe(200);
    return FieldVisitsSchema.parse(res.json<{ data: unknown }>().data);
  };
  /** Moves the clock; access tokens last 15 minutes, so everyone signs in again. */
  const jump = async (minutes: number) => {
    h.clock.advanceMinutes(minutes);
    owner = await h.ownerToken();
    field.accessToken = await h.login('farhan@example.com', EMPLOYEE_PASSWORD);
  };
  const today = async (token: string) => {
    const res = await call('GET', '/api/v1/reports/hours/today', token);
    expect(res.statusCode, res.body).toBe(200);
    return TodayHoursSchema.parse(res.json<{ data: unknown }>().data);
  };

  beforeEach(async () => {
    h = await createHarness({ captureLogs: true });
    field = await h.registerEmployee({
      email: 'farhan@example.com',
      invite: { workType: 'FIELD' },
      body: { name: 'Farhan Ali' },
    });
    owner = await h.ownerToken();
  });

  it('registers as a field worker with no device type to choose', async () => {
    const me = await call('GET', '/api/v1/auth/me', field.accessToken);
    expect(me.json<{ data: { workType: string; deviceMode: string } }>().data).toMatchObject({
      workType: 'FIELD',
      deviceMode: 'PERSONAL',
    });
  });

  it('counts hours from Start day without the agent and stores the three moments', async () => {
    const res = await start(field.accessToken, { location: at(OFFICE) });
    expect(res.statusCode, res.body).toBe(200);
    const session = WorkSessionSchema.parse(res.json<{ data: unknown }>().data);
    // No desktop agent: counted from the start.
    expect(session.countedFrom).toBe(session.startedAt);

    await jump(60);
    expect((await today(field.accessToken)).todaySec).toBe(3600);

    const first = await checkIn(field.accessToken, {
      location: at(CLIENT_A),
      placeName: 'Sharma Traders',
    });
    expect(first.statusCode, first.body).toBe(201);
    // The worker's own view: time and place name, never coordinates.
    expect(Object.keys(first.json<{ data: object }>().data).sort()).toEqual(
      ['at', 'id', 'kind', 'located', 'placeName'].sort(),
    );

    // A break and Resume: no Start point (the page sends a tracked fix instead, below).
    await call('POST', '/api/v1/sessions/stop', field.accessToken);
    await jump(30);
    // Check-in on a break is fine.
    const second = await checkIn(field.accessToken, { location: at(CLIENT_B) });
    expect(second.statusCode, second.body).toBe(201);
    expect((await start(field.accessToken, { location: at(CLIENT_B) })).statusCode).toBe(200);
    // The page sends a fresh fix right after Resume.
    const fix = await call('POST', '/api/v1/field/track', field.accessToken, {
      points: [{ at: h.clock.now().toISOString(), ...CLIENT_B, accuracyM: 15 }],
    });
    expect(TrackResultSchema.parse(fix.json<{ data: unknown }>().data).stored).toBe(1);
    await jump(30);
    const ended = await endDay(field.accessToken, { location: at(OFFICE) });
    expect(ended.statusCode, ended.body).toBe(200);

    // 60 min before the check-in + 30 min after Resume (the break does not count).
    expect((await today(field.accessToken)).todaySec).toBe(90 * 60);

    const mine = await call('GET', '/api/v1/field/today', field.accessToken);
    const myDay = MyFieldDaySchema.parse(mine.json<{ data: unknown }>().data);
    expect(myDay.points.map((p) => p.kind)).toEqual(['START', 'CHECK_IN', 'CHECK_IN', 'END']);
    expect(myDay.points[1]?.placeName).toBe('Sharma Traders');
    expect(JSON.stringify(myDay)).not.toContain('lat');

    const month = await visits();
    expect(month.days).toHaveLength(1);
    const day = month.days[0];
    expect(day?.date).toBe('2026-10-18');
    expect(day?.points.map((p) => p.kind)).toEqual(['START', 'CHECK_IN', 'CHECK_IN', 'END']);
    expect(day?.points[1]).toMatchObject({ status: 'OK', ...CLIENT_A, accuracyM: 25 });
    expect(day?.trackedPoints).toBe(1);
    // Travel during the break (to Client B) is not counted (2026-12-11): the office to Client A
    // before the break, then Client B (the fix after Resume) back to the office.
    const km = roundKm(haversineKm(OFFICE, CLIENT_A) + haversineKm(CLIENT_B, OFFICE));
    expect(day?.km).toBe(km);
    expect(month.totalKm).toBe(km);

    // Coordinates are never written to the logs.
    expect(h.logs.join('\n')).not.toContain(String(CLIENT_A.lat));
  });

  it('starts the day when location is denied, and marks the point', async () => {
    expect((await start(field.accessToken, { location: { status: 'DENIED' } })).statusCode).toBe(
      200,
    );
    h.clock.advanceMinutes(5);
    // No body at all (e.g. an old page): stored as not sent.
    expect((await endDay(field.accessToken)).statusCode).toBe(200);
    const day = (await visits()).days[0];
    expect(day?.points.map((p) => [p.kind, p.status, p.lat])).toEqual([
      ['START', 'DENIED', null],
      ['END', 'NOT_SENT', null],
    ]);
    expect(day?.km).toBe(0);
    expect((await today(field.accessToken)).todaySec).toBe(300);
  });

  it('records a new START at "Start work again" after End day', async () => {
    await start(field.accessToken, { location: at(OFFICE) });
    await jump(10);
    await endDay(field.accessToken, { location: at(OFFICE) });
    await jump(10);
    await start(field.accessToken, { location: at(CLIENT_A) });
    const kinds = (await visits()).days[0]?.points.map((p) => p.kind);
    expect(kinds).toEqual(['START', 'END', 'START']);
  });

  it('leaves inaccurate points and impossible jumps out of the km', async () => {
    await start(field.accessToken, { location: at(OFFICE) });
    await jump(30);
    // A poor reading (900 m): kept and shown, not used for km.
    await checkIn(field.accessToken, { location: { status: 'OK', ...CLIENT_B, accuracyM: 900 } });
    await jump(1);
    await checkIn(field.accessToken, { location: at(CLIENT_B) });
    await jump(1);
    // About 12.7 km back in one minute: a jump, not counted.
    await endDay(field.accessToken, { location: at(OFFICE) });
    const day = (await visits()).days[0];
    expect(day?.points.map((p) => [p.kind, p.kmNote])).toEqual([
      ['START', null],
      ['CHECK_IN', 'LOW_ACCURACY'],
      ['CHECK_IN', null],
      ['END', 'TOO_FAST'],
    ]);
    expect(day?.km).toBe(roundKm(haversineKm(OFFICE, CLIENT_B)));
  });

  it('stores one END point when End day arrives twice at once', async () => {
    await start(field.accessToken, { location: at(OFFICE) });
    await jump(10);
    const both = await Promise.all([
      endDay(field.accessToken, { location: at(CLIENT_A) }),
      endDay(field.accessToken, { location: at(CLIENT_B) }),
    ]);
    expect(both.map((r) => r.statusCode)).toEqual([200, 200]);
    expect((await visits()).days[0]?.points.map((p) => p.kind)).toEqual(['START', 'END']);
  });

  it('stores at most 10 Start day and End day points a day; the day still works', async () => {
    for (let round = 0; round < 6; round += 1) {
      expect((await start(field.accessToken, { location: at(OFFICE) })).statusCode).toBe(200);
      h.clock.advanceMinutes(1);
      expect((await endDay(field.accessToken, { location: at(CLIENT_A) })).statusCode).toBe(200);
      h.clock.advanceMinutes(1);
    }
    expect((await visits()).days[0]?.points).toHaveLength(FIELD_START_END_MAX_PER_DAY);
    // All six rounds counted.
    expect((await today(field.accessToken)).todaySec).toBe(6 * 60);
  });

  it('decides on the work type stored now, not the one read at sign-in', async () => {
    const ctx = h.app.serviceContext;
    const stored = await h.db.user.findUniqueOrThrow({ where: { id: field.userId } });
    // Signed in as an office worker, made a field worker before the start ran.
    const signedInAsOffice = { ...stored, workType: 'OFFICE' as const };
    await expect(startSession(ctx, signedInAsOffice, 'device-in-flight')).rejects.toMatchObject({
      code: 'AGENT_FIELD_ACCOUNT',
    });
    await startSession(ctx, signedInAsOffice, null);
    const session = await h.db.workSession.findFirstOrThrow({ where: { userId: field.userId } });
    expect(session.countedFrom?.toISOString()).toBe(session.startedAt.toISOString());
    expect((await visits()).days[0]?.points.map((p) => [p.kind, p.status])).toEqual([
      ['START', 'NOT_SENT'],
    ]);

    // The other way: signed in as a field worker, made an office worker since.
    const rahul = await h.registerEmployee({ email: 'rahul@example.com' });
    const office = await h.db.user.findUniqueOrThrow({ where: { id: rahul.userId } });
    const signedInAsField = { ...office, workType: 'FIELD' as const };
    await expect(
      startSession(ctx, signedInAsField, null, { location: at(OFFICE) }),
    ).rejects.toMatchObject({ code: 'LOCATION_NOT_ALLOWED' });
    await expect(
      checkInService(ctx, signedInAsField, { location: at(OFFICE) }),
    ).rejects.toMatchObject({ code: 'NOT_FIELD_WORKER' });
    expect(await h.db.fieldPoint.count({ where: { userId: rahul.userId } })).toBe(0);
  });

  it('allows check-ins only between Start day and End day, at most one a minute', async () => {
    const before = await checkIn(field.accessToken, { location: at(OFFICE) });
    expect(before.statusCode).toBe(409);
    expect(before.json<{ error: { code: string } }>().error.code).toBe('DAY_NOT_ACTIVE');

    await start(field.accessToken, { location: at(OFFICE) });
    expect((await checkIn(field.accessToken, { location: at(CLIENT_A) })).statusCode).toBe(201);
    const soon = await checkIn(field.accessToken, { location: at(CLIENT_A) });
    expect(soon.statusCode).toBe(429);
    h.clock.advanceMinutes(1);
    expect((await checkIn(field.accessToken, { location: at(CLIENT_B) })).statusCode).toBe(201);

    await endDay(field.accessToken, { location: at(OFFICE) });
    h.clock.advanceMinutes(5);
    expect((await checkIn(field.accessToken, { location: at(OFFICE) })).statusCode).toBe(409);
  });

  it('refuses a bad location and a too long place name', async () => {
    await start(field.accessToken);
    const bad = await checkIn(field.accessToken, {
      location: { status: 'OK', lat: 91, lng: 0, accuracyM: 5 },
    });
    expect(bad.statusCode).toBe(400);
    const long = await checkIn(field.accessToken, {
      location: at(OFFICE),
      placeName: 'x'.repeat(81),
    });
    expect(long.statusCode).toBe(400);
  });

  it('keeps location away from everyone else', async () => {
    const office = await h.registerEmployee({ email: 'rahul@example.com' });
    // An office worker: no location accepted, no check-in.
    const located = await start(office.accessToken, { location: at(OFFICE) });
    expect(located.statusCode).toBe(400);
    expect(located.json<{ error: { code: string } }>().error.code).toBe('LOCATION_NOT_ALLOWED');
    expect((await start(office.accessToken)).statusCode).toBe(200);
    expect((await endDay(office.accessToken, { location: at(OFFICE) })).statusCode).toBe(400);
    const notField = await checkIn(office.accessToken, { location: at(OFFICE) });
    expect(notField.statusCode).toBe(403);
    expect((await call('GET', '/api/v1/field/today', office.accessToken)).statusCode).toBe(403);
    expect(await h.db.fieldPoint.count({ where: { userId: office.userId } })).toBe(0);

    // The visits (coordinates): employees get 403; a sub-admin of another department 404.
    const url = `/api/v1/field/visits?userId=${field.userId}&month=2026-10`;
    expect((await call('GET', url, field.accessToken)).statusCode).toBe(403);
    const fieldRow = await h.db.user.findUniqueOrThrow({
      where: { id: field.userId },
      include: { jobRole: true },
    });
    const other = await h.db.department.findFirstOrThrow({
      where: { id: { not: fieldRow.jobRole?.departmentId ?? '' } },
    });
    await call('PUT', `/api/v1/employees/${office.userId}/sub-admin`, owner, {
      departmentIds: [other.id],
    });
    expect((await call('GET', url, office.accessToken)).statusCode).toBe(404);
    expect(
      (await call('GET', '/api/v1/me/field/travel?month=2026-10', office.accessToken)).statusCode,
    ).toBe(403);
    const track = await call('POST', '/api/v1/field/track', office.accessToken, {
      points: [{ at: h.clock.now().toISOString(), ...OFFICE, accuracyM: 10 }],
    });
    expect(track.statusCode).toBe(403);
    // Unknown employee.
    const unknown =
      '/api/v1/field/visits?userId=6f1c1b7e-2a7e-4c1e-9a51-0c6f2b8d4e11&month=2026-10';
    expect((await call('GET', unknown, owner)).statusCode).toBe(404);
  });

  it('tracks the route while working: only inside work sessions, never on a break', async () => {
    const t0 = h.clock.now().getTime();
    const iso = (min: number) => new Date(t0 + min * 60_000).toISOString();
    const track = (points: { at: string; lat: number; lng: number; accuracyM: number }[]) =>
      call('POST', '/api/v1/field/track', field.accessToken, { points });
    expect((await start(field.accessToken, { location: at(OFFICE) })).statusCode).toBe(200);
    await jump(30);

    const sent = await track([
      { at: iso(10), ...CLIENT_A, accuracyM: 12 },
      { at: iso(25), ...CLIENT_B, accuracyM: 12 },
      // Before Start day (no session), too old, and in the future: dropped.
      { at: iso(-5), ...CLIENT_B, accuracyM: 12 },
      { at: iso(-200), ...CLIENT_B, accuracyM: 12 },
      { at: iso(33), ...CLIENT_B, accuracyM: 12 },
    ]);
    expect(sent.statusCode, sent.body).toBe(200);
    const result = TrackResultSchema.parse(sent.json<{ data: unknown }>().data);
    expect(result.stored).toBe(2);
    const sofar = roundKm(haversineKm(OFFICE, CLIENT_A) + haversineKm(CLIENT_A, CLIENT_B));
    expect(result.todayKm).toBe(sofar);
    // The same batch again (a retry): nothing new.
    expect(
      TrackResultSchema.parse(
        (await track([{ at: iso(25), ...CLIENT_B, accuracyM: 12 }])).json<{ data: unknown }>().data,
      ).stored,
    ).toBe(0);

    // On a break nothing is kept; travel during it is not counted.
    await call('POST', '/api/v1/sessions/stop', field.accessToken);
    await jump(10);
    const onBreak = await track([{ at: h.clock.now().toISOString(), ...OFFICE, accuracyM: 12 }]);
    expect(TrackResultSchema.parse(onBreak.json<{ data: unknown }>().data).stored).toBe(0);
    expect((await start(field.accessToken)).statusCode).toBe(200);
    await jump(20);
    const after = await track([
      { at: iso(41), ...OFFICE, accuracyM: 12 },
      { at: iso(55), ...CLIENT_A, accuracyM: 12 },
    ]);
    const km = roundKm(sofar + haversineKm(OFFICE, CLIENT_A));
    expect(TrackResultSchema.parse(after.json<{ data: unknown }>().data)).toEqual({
      stored: 2,
      todayKm: km,
    });

    // The worker's own views: today's km, the month with a route link, no coordinates listed.
    const mine = MyFieldDaySchema.parse(
      (await call('GET', '/api/v1/field/today', field.accessToken)).json<{ data: unknown }>().data,
    );
    expect(mine.km).toBe(km);
    expect(mine.points.map((p) => p.kind)).toEqual(['START']);
    const travel = await call('GET', '/api/v1/me/field/travel?month=2026-10', field.accessToken);
    expect(travel.statusCode, travel.body).toBe(200);
    const month = MyTravelSchema.parse(travel.json<{ data: unknown }>().data);
    expect(month.totalKm).toBe(km);
    expect(month.days).toHaveLength(1);
    expect(month.days[0]?.routeUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);

    // The owner sees the count of tracked points, not hundreds of rows.
    const day = (await visits()).days[0];
    expect(day?.trackedPoints).toBe(4);
    expect(day?.points.map((p) => p.kind)).toEqual(['START']);
    expect(day?.km).toBe(km);
    expect(h.logs.join('\n')).not.toContain(String(CLIENT_B.lat));
  });

  it('limits tracking: consent v7, batch size and a daily cap', async () => {
    expect((await start(field.accessToken, { location: at(OFFICE) })).statusCode).toBe(200);
    const point = { at: h.clock.now().toISOString(), ...CLIENT_A, accuracyM: 10 };
    const tooMany = await call('POST', '/api/v1/field/track', field.accessToken, {
      points: Array.from({ length: TRACK_BATCH_MAX + 1 }, () => point),
    });
    expect(tooMany.statusCode).toBe(400);

    // The spacing rules hold on the server too: 5 s after the last kept point, or 20 m away.
    await jump(5);
    const first = await call('POST', '/api/v1/field/track', field.accessToken, {
      points: [
        { ...point, at: new Date(h.clock.now().getTime() - 120_000).toISOString() },
        {
          ...point,
          at: new Date(h.clock.now().getTime() - 115_000).toISOString(),
          lat: CLIENT_A.lat + 0.01,
        },
        {
          ...point,
          at: new Date(h.clock.now().getTime() - 90_000).toISOString(),
          lat: CLIENT_A.lat + 0.0002,
        },
        { ...point, at: new Date(h.clock.now().getTime() - 60_000).toISOString(), accuracyM: 150 },
      ],
    });
    expect(TrackResultSchema.parse(first.json<{ data: unknown }>().data).stored).toBe(1);
    // The day is full: later points are dropped.
    const session = await h.db.workSession.findFirstOrThrow({ where: { userId: field.userId } });
    await h.db.fieldPoint.createMany({
      data: Array.from({ length: TRACK_MAX_PER_DAY }, (_, i) => ({
        userId: field.userId,
        sessionId: session.id,
        kind: 'TRACK' as const,
        at: new Date(h.clock.now().getTime() - 60_000 + i),
        day: new Date('2026-10-18T00:00:00.000Z'),
        locationStatus: 'OK' as const,
        lat: OFFICE.lat,
        lng: OFFICE.lng,
        accuracyM: 10,
      })),
    });
    const full = await call('POST', '/api/v1/field/track', field.accessToken, { points: [point] });
    expect(TrackResultSchema.parse(full.json<{ data: unknown }>().data).stored).toBe(0);

    // Only v6 accepted (before tracking was explained): refused.
    await h.db.consentRecord.deleteMany({ where: { userId: field.userId } });
    await h.db.consentRecord.create({
      data: { userId: field.userId, consentVersion: '2026-12-v6', acceptedAt: h.clock.now() },
    });
    const old = await call('POST', '/api/v1/field/track', field.accessToken, { points: [point] });
    expect(old.statusCode).toBe(409);
    expect(old.json<{ error: { code: string } }>().error.code).toBe('CONSENT_REQUIRED');

    // A phone (or a script) sending far too often is stopped.
    for (let i = 0; i < 100; i++) h.app.serviceContext.limiters.track.recordFailure(field.userId);
    const flood = await call('POST', '/api/v1/field/track', field.accessToken, { points: [point] });
    expect(flood.statusCode).toBe(429);
  });

  it("shows a sub-admin their departments' field workers and visits", async () => {
    const development = await h.db.department.findFirstOrThrow({ where: { name: 'Development' } });
    const role = await h.db.jobRole.findFirstOrThrow({ where: { departmentId: development.id } });
    const patch = await call('PATCH', `/api/v1/employees/${field.userId}`, owner, {
      jobRoleId: role.id,
    });
    expect(patch.statusCode, patch.body).toBe(200);
    const lead = await h.registerEmployee({ email: 'priya@example.com', body: { name: 'Priya' } });
    await call('PUT', `/api/v1/employees/${lead.userId}/sub-admin`, owner, {
      departmentIds: [development.id],
    });
    expect((await start(field.accessToken, { location: at(OFFICE) })).statusCode).toBe(200);

    const workers = await call('GET', '/api/v1/team/field-workers', lead.accessToken);
    expect(workers.statusCode, workers.body).toBe(200);
    expect(z.array(FieldWorkerOptionSchema).parse(workers.json<{ data: unknown }>().data)).toEqual([
      { id: field.userId, name: 'Farhan Ali' },
    ]);
    const res = await call(
      'GET',
      `/api/v1/field/visits?userId=${field.userId}&month=2026-10`,
      lead.accessToken,
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(
      FieldVisitsSchema.parse(res.json<{ data: unknown }>().data).days[0]?.points[0],
    ).toMatchObject({ kind: 'START', ...OFFICE });
    // A plain employee has no team pages.
    expect((await call('GET', '/api/v1/team/field-workers', field.accessToken)).statusCode).toBe(
      403,
    );

    // Locations from before the worker accepted v7 stay with the owner: v6 said only the owner
    // sees them.
    await h.db.consentRecord.updateMany({
      where: { userId: field.userId, consentVersion: CONSENT_VERSION },
      data: { acceptedAt: new Date(h.clock.now().getTime() + 60_000) },
    });
    const later = await call(
      'GET',
      `/api/v1/field/visits?userId=${field.userId}&month=2026-10`,
      lead.accessToken,
    );
    expect(FieldVisitsSchema.parse(later.json<{ data: unknown }>().data).days).toEqual([]);
    // Only v6 accepted: not listed, and the visits answer 404 like someone outside the team.
    await h.db.consentRecord.deleteMany({ where: { userId: field.userId } });
    await h.db.consentRecord.create({
      data: { userId: field.userId, consentVersion: '2026-12-v6', acceptedAt: h.clock.now() },
    });
    const none = await call('GET', '/api/v1/team/field-workers', lead.accessToken);
    expect(none.json<{ data: unknown[] }>().data).toEqual([]);
    expect(
      (
        await call(
          'GET',
          `/api/v1/field/visits?userId=${field.userId}&month=2026-10`,
          lead.accessToken,
        )
      ).statusCode,
    ).toBe(404);
    // The owner still sees everything.
    expect((await visits()).days[0]?.points[0]?.kind).toBe('START');
  });

  it('has no desktop agent: sign-in, heartbeats and idle events are refused', async () => {
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email: 'farhan@example.com',
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'windows',
          osVersion: '10',
          hostname: 'PC',
          agentVersion: '0.8.0',
        },
      },
    });
    expect(login.statusCode).toBe(403);
    expect(login.json<{ error: { code: string; message: string } }>().error).toMatchObject({
      code: 'AGENT_FIELD_ACCOUNT',
      message: 'Field workers use the Leaders Key website on their phone, not the desktop agent.',
    });

    await start(field.accessToken);
    const hb = await call('POST', '/api/v1/agent/heartbeat', field.accessToken, {
      heartbeats: [{ at: h.clock.now().toISOString(), state: 'ACTIVE' }],
    });
    expect(hb.statusCode).toBe(403);
    const idle = await call('POST', '/api/v1/agent/idle-event', field.accessToken, {
      at: h.clock.now().toISOString(),
      reason: 'NO_FACE',
    });
    expect(idle.statusCode).toBe(403);
    expect(await h.db.alert.count({ where: { userId: field.userId } })).toBe(0);
  });

  it('signs out the agent when the owner makes someone a field worker', async () => {
    const office = await h.registerEmployee({ email: 'rahul@example.com' });
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email: 'rahul@example.com',
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'windows',
          osVersion: '10',
          hostname: 'PC',
          agentVersion: '0.8.0',
        },
      },
    });
    const { deviceToken } = AgentLoginResponseSchema.parse(login.json<{ data: unknown }>().data);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(200);

    const patch = await call('PATCH', `/api/v1/employees/${office.userId}`, owner, {
      workType: 'FIELD',
    });
    expect(patch.statusCode, patch.body).toBe(200);
    expect((await call('GET', '/api/v1/agent/config', deviceToken)).statusCode).toBe(401);
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'employee.updated', entityId: office.userId },
    });
    expect(audit.meta).toMatchObject({
      changes: { workType: { from: 'OFFICE', to: 'FIELD' } },
      agentsSignedOut: 1,
    });
  });

  it('asks a field worker for the location consent before Start day', async () => {
    // Accepted only v5 (before Phase 15).
    await h.db.consentRecord.deleteMany({ where: { userId: field.userId } });
    await h.db.consentRecord.create({
      data: { userId: field.userId, consentVersion: '2026-12-v5', acceptedAt: h.clock.now() },
    });
    const refused = await start(field.accessToken, { location: at(OFFICE) });
    expect(refused.statusCode).toBe(409);
    expect(refused.json<{ error: { code: string } }>().error.code).toBe('CONSENT_REQUIRED');
    expect(await h.db.workSession.count({ where: { userId: field.userId } })).toBe(0);

    const before = await call('GET', '/api/v1/me/consent', field.accessToken);
    expect(MyConsentSchema.parse(before.json<{ data: unknown }>().data)).toMatchObject({
      version: CONSENT_VERSION,
      accepted: false,
    });
    const old = await call('POST', '/api/v1/me/consent', field.accessToken, {
      version: '2026-12-v5',
      accepted: true,
    });
    expect(old.statusCode).toBe(409);
    const ok = await call('POST', '/api/v1/me/consent', field.accessToken, {
      version: CONSENT_VERSION,
      accepted: true,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(MyConsentSchema.parse(ok.json<{ data: unknown }>().data).accepted).toBe(true);
    // Accepting twice keeps one record.
    await call('POST', '/api/v1/me/consent', field.accessToken, {
      version: CONSENT_VERSION,
      accepted: true,
    });
    expect(
      await h.db.consentRecord.count({
        where: { userId: field.userId, consentVersion: CONSENT_VERSION },
      }),
    ).toBe(1);
    expect((await start(field.accessToken, { location: at(OFFICE) })).statusCode).toBe(200);
  });

  it('shows a field worker on the live board as working, without the agent warning', async () => {
    await start(field.accessToken, { location: at(OFFICE) });
    await jump(10);
    const res = await call('GET', '/api/v1/live', owner);
    const live = LiveListSchema.parse(res.json<{ data: unknown }>().data);
    const card = live.employees.find((e) => e.userId === field.userId);
    expect(card).toMatchObject({ workType: 'FIELD', status: 'WORKING', todaySec: 600 });
    expect(card?.session?.countedFrom).toBe(card?.session?.startedAt);
  });

  it('still closes a field day that is never ended after 12 hours', async () => {
    await start(field.accessToken, { location: at(OFFICE) });
    h.clock.advanceMinutes(12 * 60 + 1);
    const closed = await autoCloseSessions(h.app.serviceContext);
    expect(closed.maxDuration).toBe(1);
    const session = await h.db.workSession.findFirstOrThrow({ where: { userId: field.userId } });
    expect(session.endReason).toBe('MAX_DURATION');
  });

  it('drops tracked points after the end that the 12-hour close sets', async () => {
    await start(field.accessToken, { location: at(OFFICE) });
    const session = await h.db.workSession.findFirstOrThrow({ where: { userId: field.userId } });
    const track = (hours: number) => ({
      userId: field.userId,
      sessionId: session.id,
      kind: 'TRACK' as const,
      at: new Date(session.startedAt.getTime() + hours * 3_600_000),
      day: new Date('2026-10-18T00:00:00.000Z'),
      locationStatus: 'OK' as const,
      lat: CLIENT_A.lat,
      lng: CLIENT_A.lng,
      accuracyM: 10,
    });
    await h.db.fieldPoint.createMany({ data: [track(11), track(12.5)] });
    h.clock.advanceMinutes(13 * 60);
    expect((await autoCloseSessions(h.app.serviceContext)).maxDuration).toBe(1);
    const left = await h.db.fieldPoint.findMany({
      where: { sessionId: session.id, kind: 'TRACK' },
    });
    expect(left.map((p) => p.at)).toEqual([track(11).at]);
  });

  it('deletes points older than 13 months', async () => {
    const point = (day: string) => ({
      userId: field.userId,
      kind: 'CHECK_IN' as const,
      at: new Date(`${day}T06:00:00.000Z`),
      day: new Date(`${day}T00:00:00.000Z`),
      locationStatus: 'OK' as const,
      lat: OFFICE.lat,
      lng: OFFICE.lng,
      accuracyM: 10,
    });
    // The clock is 2026-10-18: 13 months back is 2025-09-18.
    await h.db.fieldPoint.createMany({
      data: [point('2025-09-17'), point('2025-09-18'), point('2026-10-01')],
    });
    expect(await pruneFieldPoints(h.app.serviceContext)).toBe(1);
    const left = await h.db.fieldPoint.findMany({ orderBy: { day: 'asc' } });
    expect(left.map((p) => p.day.toISOString().slice(0, 10))).toEqual(['2025-09-18', '2026-10-01']);
  });
});
