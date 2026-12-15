import { describe, expect, it } from 'vitest';
import { InviteBodySchema } from './codes';
import {
  CHAT_MIN_CONSENT,
  CONSENT_HISTORY,
  CONSENT_TEXT,
  CONSENT_VERSION,
  consentAtLeast,
  LOCATION_MIN_CONSENT,
  OWN_LAPTOP_MIN_CONSENT,
  TRACKING_MIN_CONSENT,
} from './consent';
import {
  CheckInBodySchema,
  FieldLocationSchema,
  FieldVisitsQuerySchema,
  SessionStartBodySchema,
  TRACK_BATCH_MAX,
  TrackBodySchema,
} from './field';
import { TASK_PRICE_MAX, TaskPriceBodySchema, WorkingOnBodySchema } from './tasks';

const ID = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';

describe('invite work type (Phase 15)', () => {
  it('defaults to an office worker that needs a device type', () => {
    expect(InviteBodySchema.safeParse({ deviceMode: 'PERSONAL' }).success).toBe(true);
    expect(InviteBodySchema.safeParse({}).success).toBe(false);
    expect(InviteBodySchema.safeParse({ workType: 'OFFICE' }).success).toBe(false);
    expect(InviteBodySchema.safeParse({ workType: 'FREELANCER' }).success).toBe(false);
    expect(
      InviteBodySchema.safeParse({ workType: 'FREELANCER', deviceMode: 'COMPANY_MACBOOK' }).success,
    ).toBe(true);
  });

  it('gives a field worker no device type', () => {
    expect(InviteBodySchema.safeParse({ workType: 'FIELD' }).success).toBe(true);
    const withDevice = InviteBodySchema.safeParse({ workType: 'FIELD', deviceMode: 'PERSONAL' });
    expect(withDevice.success).toBe(false);
    expect(withDevice.error?.issues[0]?.message).toBe('A field worker has no device type');
    expect(InviteBodySchema.safeParse({ workType: 'REMOTE', deviceMode: 'PERSONAL' }).success).toBe(
      false,
    );
  });
});

describe('field location', () => {
  it('accepts a real position or the reason there is none', () => {
    expect(
      FieldLocationSchema.safeParse({ status: 'OK', lat: 19.07, lng: 72.87, accuracyM: 30 })
        .success,
    ).toBe(true);
    for (const status of ['DENIED', 'UNAVAILABLE', 'TIMEOUT']) {
      expect(FieldLocationSchema.safeParse({ status }).success).toBe(true);
    }
  });

  it('refuses out-of-range values, extra keys and NOT_SENT from the client', () => {
    const ok = { status: 'OK', lat: 19.07, lng: 72.87, accuracyM: 30 };
    expect(FieldLocationSchema.safeParse({ ...ok, lat: 90.1 }).success).toBe(false);
    expect(FieldLocationSchema.safeParse({ ...ok, lng: -180.5 }).success).toBe(false);
    expect(FieldLocationSchema.safeParse({ ...ok, accuracyM: -1 }).success).toBe(false);
    expect(FieldLocationSchema.safeParse({ ...ok, accuracyM: 100_001 }).success).toBe(false);
    expect(FieldLocationSchema.safeParse({ status: 'OK', lat: 19, lng: 72 }).success).toBe(false);
    expect(FieldLocationSchema.safeParse({ ...ok, altitude: 10 }).success).toBe(false);
    expect(FieldLocationSchema.safeParse({ status: 'DENIED', lat: 19 }).success).toBe(false);
    // NOT_SENT is the server's own mark for a request without a location.
    expect(FieldLocationSchema.safeParse({ status: 'NOT_SENT' }).success).toBe(false);
  });

  it('keeps the Start day body optional and strict', () => {
    expect(SessionStartBodySchema.safeParse({}).success).toBe(true);
    expect(SessionStartBodySchema.safeParse({ location: { status: 'TIMEOUT' } }).success).toBe(
      true,
    );
    expect(SessionStartBodySchema.safeParse({ deviceId: ID }).success).toBe(false);
  });

  it('needs a location to check in and limits the place name', () => {
    expect(CheckInBodySchema.safeParse({}).success).toBe(false);
    expect(
      CheckInBodySchema.safeParse({ location: { status: 'DENIED' }, placeName: 'Sharma Traders' })
        .success,
    ).toBe(true);
    expect(
      CheckInBodySchema.safeParse({ location: { status: 'DENIED' }, placeName: 'x'.repeat(81) })
        .success,
    ).toBe(false);
  });

  it('asks the visits page for one employee and one month', () => {
    expect(FieldVisitsQuerySchema.safeParse({ userId: ID, month: '2026-12' }).success).toBe(true);
    expect(FieldVisitsQuerySchema.safeParse({ userId: ID, month: '2026-13' }).success).toBe(false);
    expect(FieldVisitsQuerySchema.safeParse({ month: '2026-12' }).success).toBe(false);
  });
});

describe('consent versions', () => {
  it('is ordered, with v8 (chat) the current one', () => {
    expect(CONSENT_HISTORY.at(-1)).toBe(CONSENT_VERSION);
    expect(CONSENT_VERSION).toBe('2026-12-v8');
    expect(consentAtLeast('2026-12-v7', CHAT_MIN_CONSENT)).toBe(false);
    expect(consentAtLeast('2026-12-v8', CHAT_MIN_CONSENT)).toBe(true);
    expect(consentAtLeast('2026-12-v8', TRACKING_MIN_CONSENT)).toBe(true);
  });

  it('says the owner can read every chat', () => {
    expect(CONSENT_TEXT).toContain('the owner can read every chat');
    expect(CONSENT_TEXT).toContain('Messages are never used by the AI.');
  });

  it('tracks the route only for people who accepted v7', () => {
    expect(consentAtLeast('2026-12-v6', TRACKING_MIN_CONSENT)).toBe(false);
    expect(consentAtLeast('2026-12-v7', TRACKING_MIN_CONSENT)).toBe(true);
    expect(consentAtLeast('2026-12-v7', LOCATION_MIN_CONSENT)).toBe(true);
  });

  it('keeps own-laptop blocking for people who accepted v5', () => {
    expect(consentAtLeast('2026-12-v5', OWN_LAPTOP_MIN_CONSENT)).toBe(true);
    expect(consentAtLeast('2026-12-v6', OWN_LAPTOP_MIN_CONSENT)).toBe(true);
    expect(consentAtLeast('2026-12-v4', OWN_LAPTOP_MIN_CONSENT)).toBe(false);
    expect(consentAtLeast('2026-12-v5', LOCATION_MIN_CONSENT)).toBe(false);
    expect(consentAtLeast('2026-12-v6', LOCATION_MIN_CONSENT)).toBe(true);
    expect(consentAtLeast('made-up', OWN_LAPTOP_MIN_CONSENT)).toBe(false);
  });

  it('tells field workers about the location and names the sub-admins', () => {
    const text = CONSENT_TEXT;
    expect(text).toContain('about every 50 metres');
    expect(text).toContain('It stops on a break');
    expect(text).toContain('it never runs in the background');
    expect(text).toContain('You see your own km and route');
    expect(text).toContain('the sub-admin of your department see your locations, visits and route');
    expect(text).toContain('never face data or the profile photo');
    expect(text).toContain("does not apply to freelancers' computers");
  });
});

describe('freelancer tasks', () => {
  it('takes whole rupees up to 1 crore, or no price', () => {
    expect(TaskPriceBodySchema.safeParse({ price: 0 }).success).toBe(true);
    expect(TaskPriceBodySchema.safeParse({ price: TASK_PRICE_MAX }).success).toBe(true);
    expect(TaskPriceBodySchema.safeParse({ price: null }).success).toBe(true);
    expect(TaskPriceBodySchema.safeParse({ price: TASK_PRICE_MAX + 1 }).success).toBe(false);
    expect(TaskPriceBodySchema.safeParse({ price: 99.5 }).success).toBe(false);
    expect(TaskPriceBodySchema.safeParse({ price: -1 }).success).toBe(false);
    expect(TaskPriceBodySchema.safeParse({ price: '500' }).success).toBe(false);
    expect(TaskPriceBodySchema.safeParse({}).success).toBe(false);
  });

  it('picks one task or none', () => {
    expect(WorkingOnBodySchema.safeParse({ taskId: ID }).success).toBe(true);
    expect(WorkingOnBodySchema.safeParse({ taskId: null }).success).toBe(true);
    expect(WorkingOnBodySchema.safeParse({ taskId: 'logo' }).success).toBe(false);
    expect(WorkingOnBodySchema.safeParse({}).success).toBe(false);
  });
});

describe('route tracking (2026-12-11)', () => {
  const point = { at: '2026-12-11T05:00:00.000Z', lat: 19.05, lng: 72.84, accuracyM: 12 };
  it(`takes 1 to ${TRACK_BATCH_MAX} points with a time, a position and an accuracy`, () => {
    expect(TrackBodySchema.safeParse({ points: [point] }).success).toBe(true);
    expect(TrackBodySchema.safeParse({ points: [] }).success).toBe(false);
    expect(
      TrackBodySchema.safeParse({
        points: Array.from({ length: TRACK_BATCH_MAX + 1 }, () => point),
      }).success,
    ).toBe(false);
    expect(TrackBodySchema.safeParse({ points: [{ ...point, lat: 91 }] }).success).toBe(false);
    expect(TrackBodySchema.safeParse({ points: [{ ...point, at: 'yesterday' }] }).success).toBe(
      false,
    );
    expect(TrackBodySchema.safeParse({ points: [{ ...point, speed: 3 }] }).success).toBe(false);
  });
});
