import {
  AgentConfigSchema,
  AgentFaceTemplateSchema,
  AgentLoginResponseSchema,
  AlertPageSchema,
  ApiErrorSchema,
  CONSENT_VERSION,
  EmployeeSchema,
  faceDistance,
  type FaceTemplate,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { testDescriptor, testJpeg, testPhotoBase64, testTemplate } from '../test/face-fixtures';
import { bearer, createHarness, EMPLOYEE_PASSWORD, type Harness } from '../test/helpers';

const REJECTED = {
  error: {
    code: 'FACE_REJECTED',
    message: 'Registration could not be completed. Please ask the owner for help.',
  },
};

/** The same person in another photo: a small change to every number. */
const samePerson = (seed: number): FaceTemplate => ({
  ...testTemplate(seed),
  descriptors: [testDescriptor(seed, 0.05)],
});

describe('face fixtures', () => {
  it('model a match and a stranger on either side of the threshold', () => {
    expect(faceDistance(testDescriptor(5), testDescriptor(5, 0.05))).toBeLessThan(0.2);
    expect(faceDistance(testDescriptor(5), testDescriptor(6))).toBeGreaterThan(1);
  });
});

describe('face enrollment and duplicate check', () => {
  let h: Harness;
  let owner: string;
  let first: Awaited<ReturnType<Harness['registerEmployee']>>;

  beforeEach(async () => {
    h = await createHarness({ env: { FACE_ENROLLMENT_REQUIRED: 'true' } });
    first = await h.registerEmployee({
      body: { faceTemplate: testTemplate(5), profilePhoto: testPhotoBase64() },
    });
    owner = first.ownerToken;
  });

  async function claimNew() {
    const { code } = await h.invite(owner);
    return h.claimToken(code);
  }

  it('refuses the same face with one generic message, cancels the code and alerts the owner', async () => {
    const token = await claimNew();
    const res = await h.complete(
      h.completeBody(token, {
        email: 'second@example.com',
        faceTemplate: samePerson(5),
        profilePhoto: testPhotoBase64(),
      }),
    );
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual(REJECTED);
    // Nothing saved; the invite cannot be used again.
    expect(await h.db.user.count({ where: { email: 'second@example.com' } })).toBe(0);
    const code = await h.db.accessCode.findFirstOrThrow({ where: { status: 'REVOKED' } });
    expect(code.purpose).toBe('INVITE');
    const retry = await h.complete(
      h.completeBody(token, {
        email: 'second@example.com',
        faceTemplate: testTemplate(6),
        profilePhoto: testPhotoBase64(),
      }),
    );
    expect(retry.json<{ error: { code: string } }>().error.code).toBe('INVALID_CODE');
    // The owner hears about it; the audit row names the matched employee.
    expect(h.events.alerts.map((a) => a.kind)).toEqual(['DUPLICATE_FACE']);
    expect(h.events.alerts[0]?.message).toContain('Rahul Sharma');
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'registration.duplicate_face' },
    });
    expect(audit.meta).toMatchObject({ matchedUserId: first.userId });
  });

  it('a duplicate of either look counts (glasses look)', async () => {
    const token = await claimNew();
    const res = await h.complete(
      h.completeBody(token, {
        email: 'second@example.com',
        faceTemplate: {
          ...testTemplate(40),
          descriptors: [testDescriptor(40), testDescriptor(5, 0.05)],
        },
        profilePhoto: testPhotoBase64(),
      }),
    );
    expect(res.json()).toEqual(REJECTED);
  });

  it('a different face registers', async () => {
    const token = await claimNew();
    const res = await h.complete(
      h.completeBody(token, {
        email: 'second@example.com',
        faceTemplate: testTemplate(6),
        profilePhoto: testPhotoBase64(),
      }),
    );
    expect(res.statusCode, res.body).toBe(201);
    expect(h.events.alerts).toEqual([]);
  });

  it('a deactivated employee no longer blocks the face (their template is deleted)', async () => {
    await h.app.inject({
      method: 'POST',
      url: `/api/v1/employees/${first.userId}/deactivate`,
      headers: bearer(owner),
    });
    const token = await claimNew();
    const res = await h.complete(
      h.completeBody(token, {
        email: 'second@example.com',
        faceTemplate: samePerson(5),
        profilePhoto: testPhotoBase64(),
      }),
    );
    expect(res.statusCode).toBe(201);
  });

  it('refuses a template of another model version and a photo that is not a small JPEG', async () => {
    const token = await claimNew();
    const outdated = await h.complete(
      h.completeBody(token, {
        email: 'second@example.com',
        faceTemplate: { ...testTemplate(6), modelVersion: 'face-api-0.1' },
        profilePhoto: testPhotoBase64(),
      }),
    );
    expect(ApiErrorSchema.parse(outdated.json()).error.code).toBe('FACE_MODEL_OUTDATED');
    for (const photo of [
      testPhotoBase64(640, 480),
      Buffer.from('not a picture at all').toString('base64'),
    ]) {
      const res = await h.complete(
        h.completeBody(token, {
          email: 'second@example.com',
          faceTemplate: testTemplate(6),
          profilePhoto: photo,
        }),
      );
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('BAD_PHOTO');
    }
    // The code is still usable after a fixable mistake.
    const ok = await h.complete(
      h.completeBody(token, {
        email: 'second@example.com',
        faceTemplate: testTemplate(6),
        profilePhoto: testPhotoBase64(),
      }),
    );
    expect(ok.statusCode).toBe(201);
  });

  it('a template without the photo is refused', async () => {
    const token = await claimNew();
    const res = await h.complete(
      h.completeBody(token, { email: 'second@example.com', faceTemplate: testTemplate(6) }),
    );
    expect(res.statusCode).toBe(400);
  });

  describe('re-scan', () => {
    let second: Awaited<ReturnType<Harness['registerEmployee']>>;
    beforeEach(async () => {
      second = await h.registerEmployee({
        email: 'priya@example.com',
        body: { faceTemplate: testTemplate(7), profilePhoto: testPhotoBase64() },
      });
    });

    async function rescanCode(userId: string) {
      const res = await h.app.inject({
        method: 'POST',
        url: `/api/v1/codes/face-rescan/${userId}`,
        headers: bearer(owner),
      });
      return res.json<{ data: { code: string } }>().data.code;
    }

    const upload = (code: string, template: FaceTemplate) =>
      h.app.inject({
        method: 'POST',
        url: '/api/v1/me/face-template',
        headers: bearer(second.accessToken),
        payload: { code, template, profilePhoto: testPhotoBase64(200, 200) },
      });

    it("refuses another employee's face; the code is used up and the old face stays", async () => {
      const before = await h.db.user.findUniqueOrThrow({ where: { id: second.userId } });
      const code = await rescanCode(second.userId);
      const res = await upload(code, samePerson(5));
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual(REJECTED);
      const after = await h.db.user.findUniqueOrThrow({ where: { id: second.userId } });
      expect(
        Buffer.from(after.faceTemplate ?? []).equals(Buffer.from(before.faceTemplate ?? [])),
      ).toBe(true);
      expect(h.events.alerts.map((a) => a.kind)).toEqual(['DUPLICATE_FACE']);
      expect((await upload(code, testTemplate(8))).statusCode).toBe(400);
    });

    it('their own face again is fine (they are not their own duplicate)', async () => {
      const code = await rescanCode(second.userId);
      expect((await upload(code, samePerson(7))).statusCode).toBe(200);
    });

    it('replaces the photo', async () => {
      const code = await rescanCode(second.userId);
      await upload(code, testTemplate(9));
      const photo = await h.app.inject({
        method: 'GET',
        url: `/api/v1/employees/${second.userId}/photo`,
        headers: bearer(owner),
      });
      expect(photo.rawPayload.equals(Buffer.from(testJpeg(200, 200)))).toBe(true);
    });
  });
});

describe('profile photo endpoint', () => {
  let h: Harness;
  let employee: Awaited<ReturnType<Harness['registerEmployee']>>;
  beforeEach(async () => {
    h = await createHarness();
    employee = await h.registerEmployee({
      body: { faceTemplate: testTemplate(11), profilePhoto: testPhotoBase64(300, 300) },
    });
  });

  const photo = (token: string, id = employee.userId) =>
    h.app.inject({ method: 'GET', url: `/api/v1/employees/${id}/photo`, headers: bearer(token) });

  it('serves the decrypted JPEG to the owner only, uncached', async () => {
    const res = await photo(employee.ownerToken);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('no-store, private');
    expect(res.rawPayload.equals(Buffer.from(testJpeg(300, 300)))).toBe(true);
    expect((await photo(employee.accessToken)).statusCode).toBe(403);
    const view = await h.app.inject({
      method: 'GET',
      url: `/api/v1/employees/${employee.userId}`,
      headers: bearer(employee.ownerToken),
    });
    expect(EmployeeSchema.parse(view.json<{ data: unknown }>().data)).toMatchObject({
      faceEnrolled: true,
      faceModelCurrent: true,
      hasProfilePhoto: true,
    });
  });

  it('404 when there is none; deactivation deletes it', async () => {
    const other = await h.registerEmployee({ email: 'no-face@example.com' });
    expect((await photo(employee.ownerToken, other.userId)).statusCode).toBe(404);

    await h.app.inject({
      method: 'POST',
      url: `/api/v1/employees/${employee.userId}/deactivate`,
      headers: bearer(employee.ownerToken),
    });
    expect((await photo(employee.ownerToken)).statusCode).toBe(404);
    expect(await h.db.profilePhoto.count()).toBe(0);
    const user = await h.db.user.findUniqueOrThrow({ where: { id: employee.userId } });
    expect(user).toMatchObject({ faceTemplate: null, profilePhotoAt: null });
    const audit = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'employee.deactivated' },
    });
    expect(audit.meta).toMatchObject({ faceTemplateDeleted: true, profilePhotoDeleted: true });
  });
});

describe('agent: own face template, face config and the employee acknowledgement', () => {
  let h: Harness;
  let employee: Awaited<ReturnType<Harness['registerEmployee']>>;
  let deviceToken: string;

  beforeEach(async () => {
    h = await createHarness();
    employee = await h.registerEmployee({
      body: { faceTemplate: testTemplate(21, 2), profilePhoto: testPhotoBase64() },
    });
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/agent/login',
      payload: {
        email: employee.email,
        password: EMPLOYEE_PASSWORD,
        consentVersion: CONSENT_VERSION,
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'windows',
          osVersion: '10.0.26200',
          hostname: 'RAHUL-LAPTOP',
          agentVersion: '0.9.0',
        },
      },
    });
    deviceToken = AgentLoginResponseSchema.parse(res.json<{ data: unknown }>().data).deviceToken;
  });

  const call = (method: HTTPMethods, url: string, token = deviceToken, payload?: object) =>
    h.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });

  it("returns the employee's own template (both looks)", async () => {
    const res = await call('GET', '/api/v1/agent/face-template');
    const template = AgentFaceTemplateSchema.parse(res.json<{ data: unknown }>().data);
    expect(template?.descriptors).toHaveLength(2);
    expect(template?.descriptors[0]?.[3]).toBeCloseTo(testDescriptor(21)[3] ?? NaN, 5);
    // A browser (web access token) never gets it: the agent's device token only.
    expect(
      (await call('GET', '/api/v1/agent/face-template', employee.accessToken)).statusCode,
    ).toBe(401);
    // The owner has no template of their own and cannot use agent routes.
    expect((await call('GET', '/api/v1/agent/face-template', employee.ownerToken)).statusCode).toBe(
      403,
    );
  });

  it('config carries the face settings; a re-scan changes configRev and templateRev', async () => {
    const before = AgentConfigSchema.parse(
      (await call('GET', '/api/v1/agent/config')).json<{ data: unknown }>().data,
    );
    expect(before.face).toMatchObject({ enrolled: true, matchThreshold: 0.75 });
    expect(before.backgroundWork.cpuPercent).toBe(40);
    expect(before.backgroundWork.processNames).toContain('ffmpeg');

    h.clock.advanceMs(60_000);
    const codeRes = await h.app.inject({
      method: 'POST',
      url: `/api/v1/codes/face-rescan/${employee.userId}`,
      headers: bearer(employee.ownerToken),
    });
    const { code } = codeRes.json<{ data: { code: string } }>().data;
    const up = await h.app.inject({
      method: 'POST',
      url: '/api/v1/me/face-template',
      headers: bearer(employee.accessToken),
      payload: { code, template: testTemplate(22), profilePhoto: testPhotoBase64() },
    });
    expect(up.statusCode, up.body).toBe(200);

    const after = AgentConfigSchema.parse(
      (await call('GET', '/api/v1/agent/config')).json<{ data: unknown }>().data,
    );
    expect(after.configRev).not.toBe(before.configRev);
    expect(after.face.templateRev).not.toBe(before.face.templateRev);
  });

  it('records the employee acknowledgement on their own idle alert only', async () => {
    await call('POST', '/api/v1/sessions/start');
    const at = h.clock.now().toISOString();
    const ev = await call('POST', '/api/v1/agent/idle-event', deviceToken, {
      at,
      reason: 'NO_FACE',
      score: 0.9,
    });
    const { alertId } = ev.json<{ data: { alertId: string } }>().data;

    const other = await h.registerEmployee({ email: 'priya@example.com' });
    const stranger = await call(
      'POST',
      `/api/v1/agent/idle-events/${alertId}/ack`,
      other.accessToken,
      {
        at,
      },
    );
    expect(stranger.statusCode).toBe(404);

    expect(
      (await call('POST', `/api/v1/agent/idle-events/${alertId}/ack`, deviceToken, { at }))
        .statusCode,
    ).toBe(200);
    h.clock.advanceMs(5000);
    await call('POST', `/api/v1/agent/idle-events/${alertId}/ack`, deviceToken, {
      at: h.clock.now().toISOString(),
    });
    const list = await h.app.inject({
      method: 'GET',
      url: '/api/v1/alerts',
      headers: bearer(employee.ownerToken),
    });
    const alert = AlertPageSchema.parse(list.json<{ data: unknown }>().data).items[0];
    // The first acknowledgement is kept.
    expect(alert?.employeeAckAt).toBe(at);
  });

  it('a screen-locked event is labelled, and an ack can travel with a queued event', async () => {
    const at = h.clock.now().toISOString();
    await call('POST', '/api/v1/agent/idle-event', deviceToken, {
      at,
      reason: 'NO_ACTIVITY',
      screenLocked: true,
      employeeAckAt: at,
    });
    const row = await h.db.alert.findFirstOrThrow({ where: { userId: employee.userId } });
    expect(row.message).toBe('screen locked');
    // An answer time before the alert is moved up to the alert's time.
    h.clock.advanceMs(60_000);
    const later = h.clock.now().toISOString();
    await call('POST', '/api/v1/agent/idle-event', deviceToken, {
      at: later,
      reason: 'NO_FACE',
      employeeAckAt: at,
    });
    const second = await h.db.alert.findFirstOrThrow({ where: { idleReason: 'NO_FACE' } });
    expect(second.employeeAckAt?.toISOString()).toBe(later);
    expect(row.employeeAckAt?.toISOString()).toBe(at);
  });
});
