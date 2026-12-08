import { describe, expect, it } from 'vitest';
import { AgentConfigSchema } from './agent';
import { describeAlert } from './alerts';
import { OwnerSocketEvents } from './realtime';
import {
  BlockedAttemptItemSchema,
  BlockedAttemptQuerySchema,
  CreateAllowlistEntryBodySchema,
  hostMatchesDomain,
  isBundleId,
  isIpLiteral,
  istDate,
  normalizeDomain,
  normalizeHost,
  PatchAllowlistEntryBodySchema,
  RestrictionPatchBodySchema,
  RestrictionReportBodySchema,
  TamperEventItemSchema,
} from './restriction';

const ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-12-08T10:00:00.000Z';

describe('normalizeDomain (what the owner types)', () => {
  it.each([
    ['github.com', 'github.com'],
    ['GitHub.COM', 'github.com'],
    ['https://github.com/org/repo?x=1#y', 'github.com'],
    ['*.github.com', 'github.com'],
    ['.github.com', 'github.com'],
    ['github.com:443', 'github.com'],
    ['github.com.', 'github.com'],
    ['user@github.com', 'github.com'],
    ['  api.github.com  ', 'api.github.com'],
    ['bücher.example', 'xn--bcher-kva.example'],
    ['foo_bar.example.com', 'foo_bar.example.com'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it.each([
    '',
    'localhost',
    'com',
    '93.184.216.34',
    '[::1]',
    '0x7f.1',
    'exa mple.com',
    '-bad.com',
    'bad-.com',
    'a..b.com',
    'example.123',
    `${'a'.repeat(64)}.com`,
  ])('refuses %j', (input) => {
    expect(normalizeDomain(input)).toBeNull();
  });
});

describe('normalizeHost (what the proxy sees)', () => {
  it('lowercases, drops the trailing dot and turns international names into punycode', () => {
    expect(normalizeHost('API.GitHub.com.')).toBe('api.github.com');
    expect(normalizeHost('bücher.example')).toBe('xn--bcher-kva.example');
    expect(normalizeHost('localhost')).toBe('localhost');
  });
  it('keeps IP addresses as they are', () => {
    expect(normalizeHost('10.0.0.5')).toBe('10.0.0.5');
    expect(normalizeHost('[::1]')).toBe('[::1]');
  });
  it('refuses names the URL parser would reinterpret, and junk', () => {
    expect(normalizeHost('0x7f.1')).toBeNull();
    expect(normalizeHost('2130706433')).toBeNull();
    expect(normalizeHost('a%2fb.com')).toBeNull();
    expect(normalizeHost('')).toBeNull();
  });
  it('recognises IP literals', () => {
    expect(isIpLiteral('1.2.3.4')).toBe(true);
    expect(isIpLiteral('::1')).toBe(true);
    expect(isIpLiteral('github.com')).toBe(false);
  });
});

describe('hostMatchesDomain', () => {
  it('matches the domain and its subdomains only', () => {
    expect(hostMatchesDomain('github.com', 'github.com')).toBe(true);
    expect(hostMatchesDomain('api.github.com', 'github.com')).toBe(true);
    expect(hostMatchesDomain('evilgithub.com', 'github.com')).toBe(false);
    expect(hostMatchesDomain('github.com.evil.com', 'github.com')).toBe(false);
  });
});

describe('bundle ids', () => {
  it('accepts real-looking ids and refuses others', () => {
    expect(isBundleId('com.microsoft.VSCode')).toBe(true);
    expect(isBundleId('com.github.GitHubClient')).toBe(true);
    expect(isBundleId('VSCode')).toBe(false);
    expect(isBundleId('com.example..app')).toBe(false);
    expect(isBundleId('com.example app')).toBe(false);
  });
});

describe('allowlist bodies', () => {
  it('normalises a domain entry', () => {
    expect(
      CreateAllowlistEntryBodySchema.parse({
        kind: 'DOMAIN',
        value: 'https://GitHub.com/x',
        label: ' GitHub ',
      }),
    ).toEqual({ kind: 'DOMAIN', value: 'github.com', label: 'GitHub' });
  });
  it('checks an app entry is a bundle id', () => {
    expect(
      CreateAllowlistEntryBodySchema.safeParse({ kind: 'APP', value: 'VS Code', label: 'VS Code' })
        .success,
    ).toBe(false);
    expect(
      CreateAllowlistEntryBodySchema.safeParse({
        kind: 'APP',
        value: 'com.microsoft.VSCode',
        label: 'VS Code',
      }).success,
    ).toBe(true);
  });
  it('refuses a bad domain, extra fields and unsafe labels', () => {
    expect(
      CreateAllowlistEntryBodySchema.safeParse({ kind: 'DOMAIN', value: '1.2.3.4', label: 'x' })
        .success,
    ).toBe(false);
    expect(
      CreateAllowlistEntryBodySchema.safeParse({
        kind: 'DOMAIN',
        value: 'github.com',
        label: 'x',
        enabled: true,
      }).success,
    ).toBe(false);
    expect(
      CreateAllowlistEntryBodySchema.safeParse({
        kind: 'DOMAIN',
        value: 'github.com',
        label: 'Git‮hub',
      }).success,
    ).toBe(false);
  });
  it('patch needs something to change', () => {
    expect(PatchAllowlistEntryBodySchema.safeParse({}).success).toBe(false);
    expect(PatchAllowlistEntryBodySchema.safeParse({ enabled: false }).success).toBe(true);
  });
  it('mode is one of three', () => {
    expect(RestrictionPatchBodySchema.safeParse({ mode: 'ENFORCE' }).success).toBe(true);
    expect(RestrictionPatchBodySchema.safeParse({ mode: 'BLOCK' }).success).toBe(false);
  });
  it('blocked-attempt query defaults to 7 days', () => {
    expect(BlockedAttemptQuerySchema.parse({})).toEqual({ days: 7 });
    expect(BlockedAttemptQuerySchema.safeParse({ days: '365' }).success).toBe(false);
  });
});

describe('agent report', () => {
  const status = {
    platform: 'macos',
    companySetup: true,
    userListed: true,
    dryRun: false,
    state: 'ENFORCING',
    proxyOk: true,
  } as const;
  const attempt = {
    day: '2026-12-08',
    kind: 'DOMAIN',
    value: 'example.org',
    blocked: true,
    count: 3,
    firstAt: NOW,
    lastAt: NOW,
  } as const;

  it('defaults to no events', () => {
    expect(RestrictionReportBodySchema.parse({ status })).toEqual({
      status,
      tamper: [],
      attempts: [],
    });
  });
  it('accepts tamper events and attempts', () => {
    expect(
      RestrictionReportBodySchema.safeParse({
        status,
        tamper: [{ localId: ID, kind: 'PROXY_CHANGED', at: NOW, detail: 'Web proxy off' }],
        attempts: [attempt, { ...attempt, kind: 'APP', value: 'com.spotify.client' }],
      }).success,
    ).toBe(true);
  });
  it('the agent cannot raise a device mismatch itself', () => {
    expect(
      TamperEventItemSchema.safeParse({ localId: ID, kind: 'DEVICE_MISMATCH', at: NOW }).success,
    ).toBe(false);
  });
  it('refuses odd values, too many items and unknown fields', () => {
    expect(BlockedAttemptItemSchema.safeParse({ ...attempt, value: 'a b' }).success).toBe(false);
    expect(BlockedAttemptItemSchema.safeParse({ ...attempt, value: '<script>' }).success).toBe(
      false,
    );
    expect(BlockedAttemptItemSchema.safeParse({ ...attempt, count: 0 }).success).toBe(false);
    expect(
      RestrictionReportBodySchema.safeParse({
        status,
        attempts: Array.from({ length: 201 }, () => attempt),
      }).success,
    ).toBe(false);
    expect(RestrictionReportBodySchema.safeParse({ status: { ...status, extra: 1 } }).success).toBe(
      false,
    );
  });
});

describe('istDate', () => {
  it('uses the India calendar day', () => {
    expect(istDate(new Date('2026-12-08T18:29:59Z'))).toBe('2026-12-08');
    expect(istDate(new Date('2026-12-08T18:30:00Z'))).toBe('2026-12-09');
  });
});

describe('alerts and config', () => {
  it('describes a tamper alert with the name and a short label', () => {
    expect(
      describeAlert({
        kind: 'TAMPER',
        employeeName: 'Rahul',
        idleReason: null,
        message: 'Web proxy off',
        tamperKind: 'PROXY_CHANGED',
      }),
    ).toBe('Rahul: website blocking settings were changed');
  });
  it('has a tamper socket event', () => {
    expect(
      OwnerSocketEvents['tamper:alert'].safeParse({
        alertId: ID,
        userId: ID,
        name: 'Rahul',
        tamperKind: 'DEVICE_MISMATCH',
        at: NOW,
      }).success,
    ).toBe(true);
  });
  it('agent config carries the policy or null', () => {
    const shape = AgentConfigSchema.shape.restriction;
    expect(shape.safeParse(null).success).toBe(true);
    expect(
      shape.safeParse({ mode: 'LEARN', apps: ['com.google.Chrome'], domains: ['github.com'] })
        .success,
    ).toBe(true);
  });
});
