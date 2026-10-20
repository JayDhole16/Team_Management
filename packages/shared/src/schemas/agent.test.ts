import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent';
import { AgentLoginBodySchema, compareVersions, SemverSchema } from './agent';
import { SessionChangedEventSchema } from './realtime';

const body = {
  email: 'Rahul@Example.com',
  password: 'Strong-Employee-Pw-42',
  consentVersion: CONSENT_VERSION,
  device: {
    installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
    os: 'macos',
    osVersion: '15.4',
    hostname: 'Rahuls-MacBook-Air.local',
    agentVersion: '0.8.0',
  },
};

describe('agent schemas', () => {
  it('compares versions numerically, a pre-release before its release', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBe(1);
    expect(compareVersions('0.8.0', '1.0.0')).toBe(-1);
  });

  it('accepts versions like 1.2.3 only', () => {
    expect(SemverSchema.safeParse('1.2.3').success).toBe(true);
    expect(SemverSchema.safeParse('1.2.3-beta.1').success).toBe(true);
    for (const v of ['1.2', 'v1.2.3', '1.2.3; rm -rf', '']) {
      expect(SemverSchema.safeParse(v).success, v).toBe(false);
    }
  });

  it('agent login: lowercases the email, refuses extra fields and unknown OS', () => {
    expect(AgentLoginBodySchema.parse(body).email).toBe('rahul@example.com');
    expect(AgentLoginBodySchema.safeParse({ ...body, deviceMode: 'PERSONAL' }).success).toBe(false);
    expect(
      AgentLoginBodySchema.safeParse({ ...body, device: { ...body.device, os: 'linux' } }).success,
    ).toBe(false);
    expect(
      AgentLoginBodySchema.safeParse({ ...body, device: { ...body.device, extra: 1 } }).success,
    ).toBe(false);
  });

  it('session:changed carries only a time', () => {
    expect(
      SessionChangedEventSchema.parse({ at: '2026-10-20T05:00:00.000Z', userId: 'x' }),
    ).toEqual({ at: '2026-10-20T05:00:00.000Z' });
  });
});
