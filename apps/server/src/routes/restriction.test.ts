import { randomUUID } from 'node:crypto';
import {
  AgentConfigSchema,
  AgentLoginResponseSchema,
  AllowlistEntrySchema,
  ApiErrorSchema,
  BlockedAttemptGroupSchema,
  CONSENT_VERSION,
  DeviceViewSchema,
  HeartbeatResultSchema,
  RestrictionSettingsSchema,
  type RestrictionReportInput,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ATTEMPT_ROWS_PER_DEVICE_DAY, pruneRestrictionLogs } from '../services/restriction.service';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

const MAC_STATUS = {
  platform: 'macos',
  companySetup: true,
  userListed: true,
  dryRun: false,
  state: 'LEARN',
  proxyOk: true,
} as const;

describe('restricted mode', () => {
  let h: Harness;
  let owner: string;

  beforeEach(async () => {
    h = await createHarness();
    owner = await h.ownerToken();
  });

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({
      method,
      url,
      headers: bearer(token),
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
  const data = <T>(res: { json: <J>() => J }, schema: z.ZodType<T>): T =>
    schema.parse(res.json<{ data: unknown }>().data);

  async function employeeWithAgent(
    opts: {
      email?: string;
      name?: string;
      deviceMode?: 'COMPANY_MACBOOK' | 'PERSONAL';
      os?: 'macos' | 'windows';
    } = {},
  ) {
    const email = opts.email ?? 'rahul@example.com';
    const employee = await h.registerEmployee({
      email,
      invite: { deviceMode: opts.deviceMode ?? 'COMPANY_MACBOOK' },
      ...(opts.name ? { body: { name: opts.name } } : {}),
    });
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email,
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: randomUUID(),
          os: opts.os ?? 'macos',
          osVersion: opts.os === 'windows' ? '10.0.26200' : '15.4',
          hostname: 'LK-MAC-01',
          agentVersion: '0.10.0',
        },
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const login = AgentLoginResponseSchema.parse(res.json<{ data: unknown }>().data);
    return { ...employee, deviceToken: login.deviceToken, config: login.config };
  }

  const report = (token: string, body: RestrictionReportInput) =>
    call('POST', '/api/v1/agent/restriction-report', token, body);

  const settings = async () =>
    data(await call('GET', '/api/v1/restriction', owner), RestrictionSettingsSchema);

  describe('owner settings and allowlist', () => {
    it('starts On with the seeded list', async () => {
      const s = await settings();
      expect(s.mode).toBe('ENFORCE');
      const values = s.entries.map((e) => `${e.kind}:${e.value}`);
      expect(values).toEqual(
        expect.arrayContaining([
          'APP:com.microsoft.VSCode',
          'APP:com.google.Chrome',
          'DOMAIN:github.com',
          'WIN_APP:code.exe',
        ]),
      );
      // Own laptops start On too (decided 2026-12-09, consent v5 approved).
      expect(s.ownMode).toBe('ENFORCE');
      expect(s.ownDevices).toEqual({
        total: 0,
        enforcing: 0,
        logOnly: 0,
        paused: 0,
        off: 0,
        unknown: 0,
      });
      expect(s.devices).toEqual({
        total: 0,
        enforcing: 0,
        logOnly: 0,
        paused: 0,
        notSetUp: 0,
        unknown: 0,
      });
    });

    it('adds a normalised domain, refuses duplicates and bad values, and audits', async () => {
      const res = await call('POST', '/api/v1/allowlist', owner, {
        kind: 'DOMAIN',
        value: 'https://Figma.com/files',
        label: 'Figma',
      });
      expect(res.statusCode, res.body).toBe(201);
      const entry = data(res, AllowlistEntrySchema);
      expect(entry).toMatchObject({ kind: 'DOMAIN', value: 'figma.com', enabled: true });

      const again = await call('POST', '/api/v1/allowlist', owner, {
        kind: 'DOMAIN',
        value: '*.figma.com',
        label: 'Figma again',
      });
      expect(again.statusCode).toBe(409);
      expect(ApiErrorSchema.parse(again.json()).error.code).toBe('ALLOWLIST_EXISTS');

      const badApp = await call('POST', '/api/v1/allowlist', owner, {
        kind: 'APP',
        value: 'Figma',
        label: 'Figma',
      });
      expect(badApp.statusCode).toBe(400);

      const audit = await h.db.auditLog.findMany({ where: { action: 'allowlist.added' } });
      expect(audit).toEqual([
        expect.objectContaining({
          entityId: entry.id,
          meta: { kind: 'DOMAIN', value: 'figma.com' },
        }),
      ]);
    });

    it('renames, disables and removes an entry', async () => {
      const created = data(
        await call('POST', '/api/v1/allowlist', owner, {
          kind: 'APP',
          value: 'com.figma.Desktop',
          label: 'Figma',
        }),
        AllowlistEntrySchema,
      );
      const patched = data(
        await call('PATCH', `/api/v1/allowlist/${created.id}`, owner, {
          label: 'Figma Desktop',
          enabled: false,
        }),
        AllowlistEntrySchema,
      );
      expect(patched).toMatchObject({ label: 'Figma Desktop', enabled: false });
      expect((await call('DELETE', `/api/v1/allowlist/${created.id}`, owner)).statusCode).toBe(200);
      expect((await call('DELETE', `/api/v1/allowlist/${created.id}`, owner)).statusCode).toBe(404);
      const actions = (await h.db.auditLog.findMany({ orderBy: { at: 'asc' } })).map(
        (a) => a.action,
      );
      expect(actions).toEqual(
        expect.arrayContaining(['allowlist.added', 'allowlist.updated', 'allowlist.removed']),
      );
    });

    it('switches to learn and back on, and refuses On with an empty list', async () => {
      const learn = await call('PATCH', '/api/v1/restriction', owner, { mode: 'LEARN' });
      expect(data(learn, RestrictionSettingsSchema).mode).toBe('LEARN');
      const on = await call('PATCH', '/api/v1/restriction', owner, { mode: 'ENFORCE' });
      expect(on.statusCode, on.body).toBe(200);
      expect(data(on, RestrictionSettingsSchema).mode).toBe('ENFORCE');
      expect(
        (
          await h.db.auditLog.findMany({
            where: { action: 'restriction.mode_changed' },
            orderBy: { at: 'asc' },
          })
        ).map((a) => a.meta),
      ).toEqual([
        { from: 'ENFORCE', to: 'LEARN' },
        { from: 'LEARN', to: 'ENFORCE' },
      ]);

      await call('PATCH', '/api/v1/restriction', owner, { mode: 'LEARN' });
      await h.db.allowlistEntry.updateMany({ where: { kind: 'DOMAIN' }, data: { enabled: false } });
      const refused = await call('PATCH', '/api/v1/restriction', owner, { mode: 'ENFORCE' });
      expect(refused.statusCode).toBe(409);
      expect(ApiErrorSchema.parse(refused.json()).error.code).toBe('ALLOWLIST_EMPTY');
    });

    it('while blocking is on, the last enabled app cannot be switched off or removed', async () => {
      const apps = await h.db.allowlistEntry.findMany({ where: { kind: 'APP' } });
      const [keep, ...rest] = apps;
      if (!keep) throw new Error('seed has apps');
      await h.db.allowlistEntry.updateMany({
        where: { id: { in: rest.map((a) => a.id) } },
        data: { enabled: false },
      });
      await call('PATCH', '/api/v1/restriction', owner, { mode: 'ENFORCE' });
      const off = await call('PATCH', `/api/v1/allowlist/${keep.id}`, owner, { enabled: false });
      expect(off.statusCode).toBe(409);
      const del = await call('DELETE', `/api/v1/allowlist/${keep.id}`, owner);
      expect(del.statusCode).toBe(409);
      // A disabled one can still go.
      const other = rest[0];
      if (!other) throw new Error('seed has several apps');
      expect((await call('DELETE', `/api/v1/allowlist/${other.id}`, owner)).statusCode).toBe(200);
    });
  });

  describe('agent config (CLAUDE.md rule 5)', () => {
    it('a company MacBook employee on macOS gets the enabled rules', async () => {
      const { config } = await employeeWithAgent();
      expect(config.restriction).toMatchObject({ mode: 'ENFORCE' });
      expect(config.restriction?.apps).toContain('com.google.Chrome');
      expect(config.restriction?.domains).toContain('github.com');
    });

    it.each([
      ['COMPANY_MACBOOK', 'windows'],
      ['PERSONAL', 'macos'],
      ['PERSONAL', 'windows'],
    ] as const)(
      'a %s employee on %s gets the list too, with own laptops On',
      async (deviceMode, os) => {
        const { config } = await employeeWithAgent({ deviceMode, os });
        expect(config.restriction).toMatchObject({ mode: 'ENFORCE', ownMode: 'ENFORCE' });
        expect(config.restriction?.windowsApps).toContainEqual({
          name: 'code.exe',
          publisher: 'Microsoft Corporation',
        });
      },
    );

    it('an allowlist or mode change shows up in the next heartbeat reply', async () => {
      const agent = await employeeWithAgent();
      const beat = async () =>
        data(
          await call('POST', '/api/v1/agent/heartbeat', agent.deviceToken, {
            heartbeats: [{ at: h.clock.now().toISOString(), state: 'ACTIVE' }],
          }),
          HeartbeatResultSchema,
        ).configRev;
      expect(await beat()).toBe(agent.config.configRev);

      await call('POST', '/api/v1/allowlist', owner, {
        kind: 'DOMAIN',
        value: 'figma.com',
        label: 'Figma',
      });
      const afterAdd = await beat();
      expect(afterAdd).not.toBe(agent.config.configRev);
      const config = data(
        await call('GET', '/api/v1/agent/config', agent.deviceToken),
        AgentConfigSchema,
      );
      expect(config.configRev).toBe(afterAdd);
      expect(config.restriction?.domains).toContain('figma.com');

      await call('PATCH', '/api/v1/restriction', owner, { mode: 'LEARN' });
      expect(await beat()).not.toBe(afterAdd);
    });
  });

  describe('agent report', () => {
    it('needs the device token and stores the status on the device', async () => {
      const agent = await employeeWithAgent();
      const web = await report(agent.accessToken, { status: MAC_STATUS });
      expect(web.statusCode).toBe(401);

      const res = await report(agent.deviceToken, {
        status: { ...MAC_STATUS, state: 'ENFORCING' },
      });
      expect(res.statusCode, res.body).toBe(200);
      const devices = z.array(DeviceViewSchema).parse(
        (await call('GET', `/api/v1/employees/${agent.userId}/devices`, owner)).json<{
          data: unknown;
        }>().data,
      );
      expect(devices[0]).toMatchObject({ companySetup: true, restrictionState: 'ENFORCING' });
      expect((await settings()).devices).toEqual({
        total: 1,
        enforcing: 1,
        logOnly: 0,
        paused: 0,
        notSetUp: 0,
        unknown: 0,
      });
      expect(h.events.alertsCreated).toHaveLength(0);

      // Stop pressed (a break): the agent reports PAUSED and the owner sees it.
      const paused = await report(agent.deviceToken, {
        status: { ...MAC_STATUS, state: 'PAUSED' },
      });
      expect(paused.statusCode, paused.body).toBe(200);
      expect((await settings()).devices).toMatchObject({ total: 1, enforcing: 0, paused: 1 });
    });

    it('a company MacBook account on Windows raises one device-mismatch alert a day', async () => {
      const agent = await employeeWithAgent({ os: 'windows' });
      const status = {
        platform: 'windows',
        companySetup: false,
        userListed: false,
        dryRun: false,
        state: 'NOT_APPLICABLE',
        proxyOk: null,
      } as const;
      await report(agent.deviceToken, { status });
      await report(agent.deviceToken, { status });
      expect(h.events.alertsCreated).toHaveLength(1);
      expect(h.events.alertsCreated[0]?.alert).toMatchObject({
        kind: 'TAMPER',
        tamperKind: 'DEVICE_MISMATCH',
        employeeId: agent.userId,
        deviceId: agent.config.deviceId,
        message: 'Signed in on a Windows computer',
        notified: true,
      });
      expect(await h.db.tamperEvent.count()).toBe(1);

      // Acknowledged, but still within a day: quiet.
      const alertId = h.events.alertsCreated[0]?.alert.id ?? '';
      await call('PATCH', `/api/v1/alerts/${alertId}/ack`, owner);
      h.clock.advanceMinutes(60);
      await report(agent.deviceToken, { status });
      expect(h.events.alertsCreated).toHaveLength(1);
      // A day later it alerts again.
      h.clock.advanceMinutes(24 * 60);
      await report(agent.deviceToken, { status });
      expect(h.events.alertsCreated).toHaveLength(2);
    });

    it.each([
      [
        { companySetup: false, state: 'NOT_APPLICABLE' },
        'Signed in on a Mac without the company MacBook setup',
      ],
      [
        { userListed: false, state: 'NOT_APPLICABLE' },
        'Signed in from another macOS account on the company MacBook',
      ],
    ] as const)(
      'a Mac that is not the set-up company account is a mismatch (%o)',
      async (change, message) => {
        const agent = await employeeWithAgent();
        await report(agent.deviceToken, { status: { ...MAC_STATUS, ...change } });
        expect(h.events.alertsCreated.map((e) => e.alert.message)).toEqual([message]);
      },
    );

    it('a personal-device employee never gets a mismatch', async () => {
      const agent = await employeeWithAgent({ deviceMode: 'PERSONAL', os: 'windows' });
      await report(agent.deviceToken, {
        status: {
          platform: 'windows',
          companySetup: false,
          userListed: false,
          dryRun: false,
          state: 'NOT_APPLICABLE',
          proxyOk: null,
        },
      });
      expect(h.events.alertsCreated).toHaveLength(0);
    });

    it('a personal-device employee on the restricted account of a set-up Mac is reported', async () => {
      const agent = await employeeWithAgent({ deviceMode: 'PERSONAL' });
      await report(agent.deviceToken, {
        status: { ...MAC_STATUS, state: 'NOT_APPLICABLE', proxyOk: null },
      });
      expect(h.events.alertsCreated).toHaveLength(1);
      expect(h.events.alertsCreated[0]?.alert).toMatchObject({
        tamperKind: 'DEVICE_MISMATCH',
        message: 'Signed in on a company MacBook, but this team member is not set to Company MacBook',
      });
    });

    it('stores blocked attempts only from a set-up company MacBook account (any employee)', async () => {
      const now = h.clock.now().toISOString();
      const attempts = [
        {
          day: '2026-10-18',
          kind: 'DOMAIN' as const,
          value: 'youtube.com',
          blocked: false,
          count: 3,
          firstAt: now,
          lastAt: now,
        },
      ];
      const onWindows = await employeeWithAgent({ os: 'windows', email: 'b@example.com' });
      await report(onWindows.deviceToken, {
        status: { ...MAC_STATUS, platform: 'windows' },
        attempts,
      });
      const otherAccount = await employeeWithAgent({ email: 'c@example.com' });
      await report(otherAccount.deviceToken, {
        status: { ...MAC_STATUS, userListed: false },
        attempts,
      });
      // A Mac without the setup that reports the company rules (it cannot run them).
      const noSetup = await employeeWithAgent({ email: 'e@example.com' });
      await report(noSetup.deviceToken, {
        status: { ...MAC_STATUS, companySetup: false, userListed: false },
        attempts,
      });
      expect(await h.db.blockedAttempt.count()).toBe(0);
      const real = await employeeWithAgent({ email: 'd@example.com' });
      await report(real.deviceToken, { status: MAC_STATUS, attempts });
      expect(await h.db.blockedAttempt.count()).toBe(1);
      // Since 10b every employee is restricted on the set-up account (and the mismatch is
      // still reported): a personal-device employee there counts too.
      const personal = await employeeWithAgent({ deviceMode: 'PERSONAL', email: 'a@example.com' });
      await report(personal.deviceToken, { status: MAC_STATUS, attempts });
      expect(await h.db.blockedAttempt.count()).toBe(2);
    });

    it('keeps at most 300 different items per computer and day; known ones still count up', async () => {
      const agent = await employeeWithAgent();
      const now = h.clock.now().toISOString();
      const batch = (from: number, count = 1) =>
        Array.from({ length: 200 }, (_, i) => ({
          day: '2026-10-18',
          kind: 'DOMAIN' as const,
          value: `site${from + i}.example`,
          blocked: false,
          count,
          firstAt: now,
          lastAt: now,
        }));
      await report(agent.deviceToken, { status: MAC_STATUS, attempts: batch(0) });
      await report(agent.deviceToken, { status: MAC_STATUS, attempts: batch(200) });
      expect(await h.db.blockedAttempt.count()).toBe(ATTEMPT_ROWS_PER_DEVICE_DAY);
      await report(agent.deviceToken, { status: MAC_STATUS, attempts: batch(0, 5) });
      const first = await h.db.blockedAttempt.findFirst({ where: { value: 'site0.example' } });
      expect(first?.count).toBe(5);
      expect(await h.db.blockedAttempt.count()).toBe(ATTEMPT_ROWS_PER_DEVICE_DAY);
    });

    it('stores tamper events once, folds repeats for 15 minutes and keeps late ones quiet', async () => {
      const agent = await employeeWithAgent({ name: 'Priya Patel', email: 'priya@example.com' });
      const event = {
        localId: randomUUID(),
        kind: 'PROXY_CHANGED' as const,
        at: h.clock.now().toISOString(),
        detail: 'Web proxy was turned off',
      };
      await report(agent.deviceToken, { status: MAC_STATUS, tamper: [event] });
      // A retry of the same report.
      await report(agent.deviceToken, { status: MAC_STATUS, tamper: [event] });
      expect(await h.db.tamperEvent.count()).toBe(1);
      expect(h.events.alertsCreated).toHaveLength(1);
      expect(h.events.alertsCreated[0]?.alert).toMatchObject({
        kind: 'TAMPER',
        tamperKind: 'PROXY_CHANGED',
        employeeName: 'Priya Patel',
        message: 'Web proxy was turned off',
        notified: true,
      });

      // Another incident 5 minutes later is logged but folded into the open alert.
      h.clock.advanceMinutes(5);
      const second = { ...event, localId: randomUUID(), at: h.clock.now().toISOString() };
      await report(agent.deviceToken, { status: MAC_STATUS, tamper: [second] });
      expect(await h.db.tamperEvent.count()).toBe(2);
      expect(h.events.alertsCreated).toHaveLength(1);

      // After 15 minutes a new alert.
      h.clock.advanceMinutes(16);
      const third = { ...event, localId: randomUUID(), at: h.clock.now().toISOString() };
      await report(agent.deviceToken, { status: MAC_STATUS, tamper: [third] });
      expect(h.events.alertsCreated).toHaveLength(2);

      // From the offline queue (an hour or a day old): stored without a beep. Older than 30
      // days: ignored.
      const late = {
        localId: randomUUID(),
        kind: 'SETUP_REMOVED' as const,
        at: new Date(h.clock.now().getTime() - 60 * 60_000).toISOString(),
      };
      const dayOld = {
        localId: randomUUID(),
        kind: 'APP_NOT_CLOSED' as const,
        at: new Date(h.clock.now().getTime() - 25 * 60 * 60_000).toISOString(),
      };
      const ancient = {
        localId: randomUUID(),
        kind: 'PROXY_PORT_TAKEN' as const,
        at: new Date(h.clock.now().getTime() - 31 * 24 * 60 * 60_000).toISOString(),
      };
      await report(agent.deviceToken, { status: MAC_STATUS, tamper: [late, dayOld, ancient] });
      expect(h.events.alertsCreated).toHaveLength(4);
      expect(h.events.alertsCreated[2]?.alert).toMatchObject({
        tamperKind: 'SETUP_REMOVED',
        notified: false,
      });
      expect(h.events.alertsCreated[3]?.alert).toMatchObject({
        tamperKind: 'APP_NOT_CLOSED',
        notified: false,
      });
      expect(await h.db.tamperEvent.count()).toBe(5);

      owner = await h.ownerToken(); // the clock moved past the access token's 15 minutes
      const tamperAlerts = await call('GET', '/api/v1/alerts?kind=TAMPER', owner);
      expect(tamperAlerts.statusCode, tamperAlerts.body).toBe(200);
      expect(tamperAlerts.json<{ data: { items: unknown[] } }>().data.items).toHaveLength(4);
    });

    it('adds up blocked attempts without double counting a retry', async () => {
      const rahul = await employeeWithAgent();
      const priya = await employeeWithAgent({ email: 'priya@example.com', name: 'Priya Patel' });
      const now = h.clock.now().toISOString();
      const day = '2026-10-18';
      const attempt = (value: string, count: number, extra: Record<string, unknown> = {}) => ({
        day,
        kind: 'DOMAIN' as const,
        value,
        blocked: false,
        count,
        firstAt: now,
        lastAt: now,
        ...extra,
      });
      await report(rahul.deviceToken, {
        status: MAC_STATUS,
        attempts: [
          attempt('YouTube.com', 3),
          attempt('api.github.com', 1),
          {
            ...attempt('com.spotify.client', 2),
            kind: 'APP' as const,
            label: 'Spotify',
          },
        ],
      });
      // Retried with the same totals, then a higher total.
      await report(rahul.deviceToken, {
        status: MAC_STATUS,
        attempts: [attempt('youtube.com', 3)],
      });
      await report(rahul.deviceToken, {
        status: MAC_STATUS,
        attempts: [attempt('youtube.com', 5)],
      });
      await report(priya.deviceToken, {
        status: MAC_STATUS,
        attempts: [attempt('youtube.com', 2)],
      });

      const groups = z
        .array(BlockedAttemptGroupSchema)
        .parse(
          (await call('GET', '/api/v1/blocked-attempts', owner)).json<{ data: unknown }>().data,
        );
      const youtube = groups.find((g) => g.value === 'youtube.com');
      expect(youtube).toMatchObject({ count: 7, blocked: false, allowed: false, label: null });
      expect(youtube?.employees.map((e) => e.name).sort()).toEqual(['Priya Patel', 'Rahul Sharma']);
      // github.com is on the list, so a subdomain counts as already allowed.
      expect(groups.find((g) => g.value === 'api.github.com')?.allowed).toBe(true);
      expect(groups.find((g) => g.value === 'com.spotify.client')).toMatchObject({
        kind: 'APP',
        label: 'Spotify',
      });

      const onlyPriya = z.array(BlockedAttemptGroupSchema).parse(
        (await call('GET', `/api/v1/blocked-attempts?employeeId=${priya.userId}`, owner)).json<{
          data: unknown;
        }>().data,
      );
      expect(onlyPriya.map((g) => [g.value, g.count])).toEqual([['youtube.com', 2]]);
    });

    it('drops attempts outside the kept window and caps report volume', async () => {
      const agent = await employeeWithAgent();
      const now = h.clock.now().toISOString();
      await report(agent.deviceToken, {
        status: MAC_STATUS,
        attempts: [
          {
            day: '2025-01-01',
            kind: 'DOMAIN',
            value: 'old.example',
            blocked: true,
            count: 1,
            firstAt: now,
            lastAt: now,
          },
        ],
      });
      expect(await h.db.blockedAttempt.count()).toBe(0);

      for (let i = 0; i < 59; i++) await report(agent.deviceToken, { status: MAC_STATUS });
      const limited = await report(agent.deviceToken, { status: MAC_STATUS });
      expect(limited.statusCode).toBe(429);
    });

    it('never logs app or website names', async () => {
      h = await createHarness({ captureLogs: true });
      owner = await h.ownerToken();
      const agent = await employeeWithAgent();
      const now = h.clock.now().toISOString();
      await report(agent.deviceToken, {
        status: MAC_STATUS,
        tamper: [{ localId: randomUUID(), kind: 'APP_NOT_CLOSED', at: now, detail: 'SecretApp' }],
        attempts: [
          {
            day: '2026-10-18',
            kind: 'DOMAIN',
            value: 'secret-site.example',
            blocked: true,
            count: 1,
            firstAt: now,
            lastAt: now,
          },
        ],
      });
      await call('GET', '/api/v1/blocked-attempts', owner);
      const logs = h.logs.join('\n');
      expect(logs).not.toContain('secret-site.example');
      expect(logs).not.toContain('SecretApp');
    });
  });

  describe('own laptops (Phase 10b)', () => {
    const WIN_STATUS = {
      platform: 'windows',
      scope: 'OWN',
      companySetup: false,
      userListed: false,
      dryRun: false,
      state: 'ENFORCING',
      proxyOk: true,
    } as const;
    const patchModes = (body: Record<string, unknown>) =>
      call('PATCH', '/api/v1/restriction', owner, body);

    it('the own-laptop switch is audited, needs every list, and guards the last Windows app', async () => {
      const learn = await patchModes({ ownMode: 'LEARN' });
      expect(learn.statusCode, learn.body).toBe(200);
      expect(data(learn, RestrictionSettingsSchema)).toMatchObject({
        mode: 'ENFORCE',
        ownMode: 'LEARN',
      });
      expect((await patchModes({})).statusCode).toBe(400);

      // No enabled Windows app: On is refused (every Windows program would be closed).
      await h.db.allowlistEntry.updateMany({
        where: { kind: 'WIN_APP' },
        data: { enabled: false },
      });
      const refused = await patchModes({ ownMode: 'ENFORCE' });
      expect(refused.statusCode).toBe(409);
      expect(ApiErrorSchema.parse(refused.json()).error.code).toBe('ALLOWLIST_EMPTY');
      const code = await h.db.allowlistEntry.findFirstOrThrow({ where: { value: 'code.exe' } });
      await call('PATCH', `/api/v1/allowlist/${code.id}`, owner, { enabled: true });
      const on = await patchModes({ ownMode: 'ENFORCE' });
      expect(on.statusCode, on.body).toBe(200);

      // While own laptops are On, the last enabled Windows app stays.
      expect(
        (await call('PATCH', `/api/v1/allowlist/${code.id}`, owner, { enabled: false })).statusCode,
      ).toBe(409);
      expect((await call('DELETE', `/api/v1/allowlist/${code.id}`, owner)).statusCode).toBe(409);
      // Off again: it may go.
      await patchModes({ ownMode: 'OFF' });
      expect((await call('DELETE', `/api/v1/allowlist/${code.id}`, owner)).statusCode).toBe(200);

      expect(
        (
          await h.db.auditLog.findMany({
            where: { action: 'restriction.own_mode_changed' },
            orderBy: { at: 'asc' },
          })
        ).map((a) => a.meta),
      ).toEqual([
        { from: 'ENFORCE', to: 'LEARN' },
        { from: 'LEARN', to: 'ENFORCE' },
        { from: 'ENFORCE', to: 'OFF' },
      ]);
    });

    it('adds a Windows app with a publisher, edits the publisher, and refuses it elsewhere', async () => {
      const res = await call('POST', '/api/v1/allowlist', owner, {
        kind: 'WIN_APP',
        value: 'C:\\Users\\x\\AppData\\Local\\Figma\\Figma.exe',
        label: 'Figma',
        publisher: 'Figma, Inc.',
      });
      expect(res.statusCode, res.body).toBe(201);
      const entry = data(res, AllowlistEntrySchema);
      expect(entry).toMatchObject({
        kind: 'WIN_APP',
        value: 'figma.exe',
        publisher: 'Figma, Inc.',
      });
      const audit = await h.db.auditLog.findFirstOrThrow({ where: { entityId: entry.id } });
      expect(audit.meta).toEqual({ kind: 'WIN_APP', value: 'figma.exe', publisher: 'Figma, Inc.' });

      const cleared = await call('PATCH', `/api/v1/allowlist/${entry.id}`, owner, {
        publisher: null,
      });
      expect(data(cleared, AllowlistEntrySchema).publisher).toBeNull();

      const domain = await h.db.allowlistEntry.findFirstOrThrow({ where: { kind: 'DOMAIN' } });
      expect(
        (await call('PATCH', `/api/v1/allowlist/${domain.id}`, owner, { publisher: 'X' }))
          .statusCode,
      ).toBe(400);
      expect(
        (
          await call('POST', '/api/v1/allowlist', owner, {
            kind: 'APP',
            value: 'com.figma.Desktop',
            label: 'Figma',
            publisher: 'Figma, Inc.',
          })
        ).statusCode,
      ).toBe(400);
    });

    it('agents get the stricter of both switches, and Off without the current consent', async () => {
      const agent = await employeeWithAgent({ deviceMode: 'PERSONAL', os: 'windows' });
      const own = async () =>
        data(await call('GET', '/api/v1/agent/config', agent.deviceToken), AgentConfigSchema)
          .restriction?.ownMode;
      expect(await own()).toBe('ENFORCE');
      await patchModes({ ownMode: 'OFF' });
      expect(await own()).toBe('OFF');
      await patchModes({ ownMode: 'ENFORCE' });
      expect(await own()).toBe('ENFORCE');
      await patchModes({ mode: 'LEARN' });
      expect(await own()).toBe('LEARN');
      await patchModes({ mode: 'OFF' });
      expect(await own()).toBe('OFF');
      await patchModes({ mode: 'ENFORCE' });
      expect(await own()).toBe('ENFORCE');
      // Accepted only an older consent: nothing on this laptop until the new one is accepted.
      await h.db.consentRecord.deleteMany({ where: { userId: agent.userId } });
      expect(await own()).toBe('OFF');
    });

    it('a switch change shows up in the next heartbeat reply', async () => {
      const agent = await employeeWithAgent({ deviceMode: 'PERSONAL', os: 'windows' });
      const beat = async () =>
        data(
          await call('POST', '/api/v1/agent/heartbeat', agent.deviceToken, {
            heartbeats: [{ at: h.clock.now().toISOString(), state: 'ACTIVE' }],
          }),
          HeartbeatResultSchema,
        ).configRev;
      expect(await beat()).toBe(agent.config.configRev);
      await patchModes({ ownMode: 'LEARN' });
      expect(await beat()).not.toBe(agent.config.configRev);
    });

    it('stores own-laptop attempts with the publisher only while own laptops are not Off', async () => {
      const agent = await employeeWithAgent({ deviceMode: 'PERSONAL', os: 'windows' });
      const now = h.clock.now().toISOString();
      const win = (value: string, publisher?: string) => ({
        day: '2026-10-18',
        kind: 'WIN_APP' as const,
        value,
        label: value.replace('.exe', ''),
        ...(publisher ? { publisher } : {}),
        blocked: true,
        count: 1,
        firstAt: now,
        lastAt: now,
      });
      const attempts = [
        win('spotify.exe', 'Spotify AB'),
        win('code.exe', 'Microsoft Corporation'),
        win('code.exe', 'Someone Else'),
        { ...win('x.exe'), kind: 'APP' as const, value: 'com.spotify.client' },
        { ...win('x.exe'), kind: 'DOMAIN' as const, value: 'youtube.com', label: undefined },
      ];
      // Off: nothing stored, no mismatch for a personal laptop.
      await patchModes({ ownMode: 'OFF' });
      await report(agent.deviceToken, { status: WIN_STATUS, attempts });
      expect(await h.db.blockedAttempt.count()).toBe(0);

      await patchModes({ ownMode: 'LEARN' });
      const res = await report(agent.deviceToken, { status: WIN_STATUS, attempts });
      expect(res.statusCode, res.body).toBe(200);
      // spotify.exe, code.exe (both publishers on one row) and youtube.com; a Mac app id from
      // a Windows laptop is dropped.
      expect(await h.db.blockedAttempt.count()).toBe(3);
      const groups = z
        .array(BlockedAttemptGroupSchema)
        .parse(
          (await call('GET', '/api/v1/blocked-attempts', owner)).json<{ data: unknown }>().data,
        );
      expect(groups.find((g) => g.value === 'spotify.exe')).toMatchObject({
        kind: 'WIN_APP',
        label: 'spotify',
        publisher: 'Spotify AB',
        allowed: false,
      });
      expect(groups.find((g) => g.value === 'youtube.com')).toMatchObject({ kind: 'DOMAIN' });
      expect(h.events.alertsCreated).toHaveLength(0);

      const devices = z.array(DeviceViewSchema).parse(
        (await call('GET', `/api/v1/employees/${agent.userId}/devices`, owner)).json<{
          data: unknown;
        }>().data,
      );
      expect(devices[0]).toMatchObject({ restrictionScope: 'OWN', restrictionState: 'ENFORCING' });
      expect((await settings()).ownDevices).toEqual({
        total: 1,
        enforcing: 1,
        logOnly: 0,
        paused: 0,
        off: 0,
        unknown: 0,
      });
    });

    it('a Windows program counts as allowed only with the listed publisher', async () => {
      await patchModes({ ownMode: 'LEARN' });
      const agent = await employeeWithAgent({ deviceMode: 'PERSONAL', os: 'windows' });
      const now = h.clock.now().toISOString();
      const attempt = (day: string, publisher?: string) => ({
        day,
        kind: 'WIN_APP' as const,
        value: 'code.exe',
        label: 'Code',
        ...(publisher ? { publisher } : {}),
        blocked: false,
        count: 1,
        firstAt: now,
        lastAt: now,
      });
      await report(agent.deviceToken, {
        status: { ...WIN_STATUS, state: 'LEARN' },
        attempts: [attempt('2026-10-17', 'Someone Else')],
      });
      let groups = z
        .array(BlockedAttemptGroupSchema)
        .parse(
          (await call('GET', '/api/v1/blocked-attempts', owner)).json<{ data: unknown }>().data,
        );
      expect(groups.find((g) => g.value === 'code.exe')).toMatchObject({
        publisher: 'Someone Else',
        allowed: false,
      });
      // The owner drops the publisher check: now allowed.
      const code = await h.db.allowlistEntry.findFirstOrThrow({ where: { value: 'code.exe' } });
      await call('PATCH', `/api/v1/allowlist/${code.id}`, owner, { publisher: null });
      groups = z
        .array(BlockedAttemptGroupSchema)
        .parse(
          (await call('GET', '/api/v1/blocked-attempts', owner)).json<{ data: unknown }>().data,
        );
      expect(groups.find((g) => g.value === 'code.exe')?.allowed).toBe(true);
    });

    it('an agent closed during a work session alerts the owner', async () => {
      await patchModes({ ownMode: 'ENFORCE' });
      const agent = await employeeWithAgent({
        deviceMode: 'PERSONAL',
        os: 'windows',
        name: 'Priya Patel',
        email: 'priya@example.com',
      });
      const res = await report(agent.deviceToken, {
        status: { ...WIN_STATUS, state: 'PAUSED' },
        tamper: [
          {
            localId: randomUUID(),
            kind: 'AGENT_CLOSED',
            at: h.clock.now().toISOString(),
            detail: 'Quit from the tray',
          },
        ],
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(h.events.alertsCreated).toHaveLength(1);
      expect(h.events.alertsCreated[0]?.alert).toMatchObject({
        kind: 'TAMPER',
        tamperKind: 'AGENT_CLOSED',
        employeeName: 'Priya Patel',
        message: 'Quit from the tray',
        notified: true,
      });
    });

    it('never logs Windows program names', async () => {
      h = await createHarness({ captureLogs: true });
      owner = await h.ownerToken();
      await patchModes({ ownMode: 'LEARN' });
      const agent = await employeeWithAgent({ deviceMode: 'PERSONAL', os: 'windows' });
      const now = h.clock.now().toISOString();
      await report(agent.deviceToken, {
        status: WIN_STATUS,
        attempts: [
          {
            day: '2026-10-18',
            kind: 'WIN_APP',
            value: 'secretgame.exe',
            label: 'SecretGame',
            publisher: 'Secret Studio',
            blocked: true,
            count: 1,
            firstAt: now,
            lastAt: now,
          },
        ],
      });
      expect(await h.db.blockedAttempt.count()).toBe(1);
      await call('GET', '/api/v1/blocked-attempts', owner);
      const logs = h.logs.join('\n');
      expect(logs).not.toContain('secretgame');
      expect(logs).not.toContain('Secret Studio');
    });
  });

  it('prunes attempts after 90 days and tamper events after 6 months', async () => {
    const agent = await employeeWithAgent();
    const now = h.clock.now().toISOString();
    await report(agent.deviceToken, {
      status: MAC_STATUS,
      tamper: [{ localId: randomUUID(), kind: 'PROXY_CHANGED', at: now }],
      attempts: [
        {
          day: '2026-10-18',
          kind: 'DOMAIN',
          value: 'example.org',
          blocked: true,
          count: 1,
          firstAt: now,
          lastAt: now,
        },
      ],
    });
    h.clock.advanceMinutes(91 * 24 * 60);
    expect(await pruneRestrictionLogs(h.app.serviceContext)).toEqual({ attempts: 1, tamper: 0 });
    h.clock.advanceMinutes(100 * 24 * 60);
    expect(await pruneRestrictionLogs(h.app.serviceContext)).toEqual({ attempts: 0, tamper: 1 });
  });
});
