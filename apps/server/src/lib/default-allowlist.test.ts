import { CreateAllowlistEntryBodySchema, normalizeDomain, normalizeExeName } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALLOWED_APPS,
  DEFAULT_ALLOWED_DOMAINS,
  DEFAULT_ALLOWED_WINDOWS_APPS,
} from './default-allowlist';

describe('default allowlist', () => {
  it('every entry is one the owner could have typed on the Access rules page', () => {
    for (const e of DEFAULT_ALLOWED_APPS) {
      expect(CreateAllowlistEntryBodySchema.safeParse({ kind: 'APP', ...e }).success, e.value).toBe(
        true,
      );
    }
    for (const e of DEFAULT_ALLOWED_DOMAINS) {
      expect(
        CreateAllowlistEntryBodySchema.safeParse({ kind: 'DOMAIN', ...e }).success,
        e.value,
      ).toBe(true);
      // Stored as typed: already in the normalised form the agent compares with.
      expect(normalizeDomain(e.value)).toBe(e.value);
    }
  });

  it('has no duplicates', () => {
    const apps = DEFAULT_ALLOWED_APPS.map((e) => e.value);
    const domains = DEFAULT_ALLOWED_DOMAINS.map((e) => e.value);
    expect(new Set(apps).size).toBe(apps.length);
    expect(new Set(domains).size).toBe(domains.length);
  });

  it('allows Google search, not every Google service', () => {
    const domains = DEFAULT_ALLOWED_DOMAINS.map((e) => e.value);
    expect(domains).toEqual(expect.arrayContaining(['www.google.com', 'www.google.co.in']));
    expect(domains).not.toContain('google.com');
    expect(DEFAULT_ALLOWED_APPS.map((e) => e.value)).toEqual(
      expect.arrayContaining(['com.microsoft.Excel', 'com.microsoft.Powerpoint']),
    );
  });

  it('every Windows app is a valid entry in its stored form, without duplicates', () => {
    for (const { publisher, ...e } of DEFAULT_ALLOWED_WINDOWS_APPS) {
      const body = { kind: 'WIN_APP', ...e, ...(publisher ? { publisher } : {}) };
      expect(CreateAllowlistEntryBodySchema.safeParse(body).success, e.value).toBe(true);
      expect(normalizeExeName(e.value)).toBe(e.value);
    }
    const names = DEFAULT_ALLOWED_WINDOWS_APPS.map((e) => e.value);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(['code.exe', 'excel.exe', 'powerpnt.exe']));
  });
});
