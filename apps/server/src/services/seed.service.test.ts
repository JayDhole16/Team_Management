import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_ALLOWED_APPS,
  DEFAULT_ALLOWED_DOMAINS,
  DEFAULT_ALLOWED_WINDOWS_APPS,
} from '../lib/default-allowlist';
import { createDataAccess } from '../repositories';
import { resetDb, testPrisma } from '../test/helpers';
import { runSeed } from './seed.service';

const input = {
  ownerEmail: 'Boss@Example.com',
  ownerName: 'Boss',
  ownerPassword: 'Tiger-Window-Rain-91',
};
const now = new Date('2026-10-18T05:00:00Z');

describe('runSeed', () => {
  beforeEach(resetDb);

  it('can run twice safely: 6 job roles and exactly 1 owner', async () => {
    const data = createDataAccess(testPrisma());
    expect(await runSeed(data, input, now)).toEqual({
      jobRoles: 6,
      departments: 'created',
      allowlist: 'created',
      windowsApps: 'added',
      ownLaptops: 'turned-on',
      owner: 'created',
    });
    expect(await runSeed(data, input, now)).toEqual({
      jobRoles: 6,
      departments: 'exists',
      allowlist: 'exists',
      windowsApps: 'exists',
      ownLaptops: 'unchanged',
      owner: 'exists',
    });
    const db = testPrisma();
    expect(await db.jobRole.count()).toBe(6);
    expect(await db.user.findMany({ where: { role: 'OWNER' } })).toEqual([
      expect.objectContaining({ email: 'boss@example.com', deviceMode: null }),
    ]);
  });

  it('adds the default allowlist once, with mode On; a removed default is never added back', async () => {
    const data = createDataAccess(testPrisma());
    await runSeed(data, input, now);
    const db = testPrisma();
    expect(await db.allowlistEntry.count({ where: { kind: 'APP' } })).toBe(
      DEFAULT_ALLOWED_APPS.length,
    );
    expect(await db.allowlistEntry.count({ where: { kind: 'DOMAIN' } })).toBe(
      DEFAULT_ALLOWED_DOMAINS.length,
    );
    expect(await db.restrictionSettings.findFirst()).toMatchObject({ mode: 'ENFORCE' });
    await db.allowlistEntry.deleteMany({ where: { value: 'github.com' } });
    await runSeed(data, input, now);
    expect(await db.allowlistEntry.count({ where: { value: 'github.com' } })).toBe(0);
  });

  it('adds the default Windows apps once, also on an install seeded before Phase 10b', async () => {
    const data = createDataAccess(testPrisma());
    await runSeed(data, input, now);
    const db = testPrisma();
    expect(await db.allowlistEntry.count({ where: { kind: 'WIN_APP' } })).toBe(
      DEFAULT_ALLOWED_WINDOWS_APPS.length,
    );
    expect(await db.restrictionSettings.findFirst()).toMatchObject({
      ownMode: 'ENFORCE',
      windowsDefaultsAdded: true,
    });
    // A removed one is never added back.
    await db.allowlistEntry.deleteMany({ where: { value: 'chrome.exe' } });
    await runSeed(data, input, now);
    expect(await db.allowlistEntry.count({ where: { value: 'chrome.exe' } })).toBe(0);

    // An install from Phase 10 (settings row, no Windows apps yet): they are added, and a Mac
    // default the owner removed stays removed.
    await db.allowlistEntry.deleteMany({ where: { kind: 'WIN_APP' } });
    await db.allowlistEntry.deleteMany({ where: { value: 'github.com' } });
    await db.restrictionSettings.update({
      where: { id: 1 },
      data: { windowsDefaultsAdded: false },
    });
    const again = await runSeed(data, input, now);
    expect(again.allowlist).toBe('exists');
    expect(await db.allowlistEntry.count({ where: { kind: 'WIN_APP' } })).toBe(
      DEFAULT_ALLOWED_WINDOWS_APPS.length,
    );
    expect(await db.allowlistEntry.count({ where: { value: 'github.com' } })).toBe(0);
  });

  it('turns Own laptops On once only: an owner who switched it Off keeps it Off', async () => {
    const data = createDataAccess(testPrisma());
    await runSeed(data, input, now);
    const db = testPrisma();
    await db.restrictionSettings.update({ where: { id: 1 }, data: { ownMode: 'OFF' } });
    await runSeed(data, input, now);
    expect(await db.restrictionSettings.findFirst()).toMatchObject({ ownMode: 'OFF' });
  });

  it('leaves Own laptops Off on an older install whose website list is empty', async () => {
    const data = createDataAccess(testPrisma());
    await runSeed(data, input, now);
    const db = testPrisma();
    // A Phase 10 install: no Windows apps yet, and the owner switched every website off.
    await db.allowlistEntry.deleteMany({ where: { kind: 'WIN_APP' } });
    await db.allowlistEntry.updateMany({ where: { kind: 'DOMAIN' }, data: { enabled: false } });
    await db.restrictionSettings.update({
      where: { id: 1 },
      data: { ownMode: 'OFF', windowsDefaultsAdded: false },
    });
    expect(await runSeed(data, input, now)).toMatchObject({
      windowsApps: 'added',
      ownLaptops: 'unchanged',
    });
    expect(await db.restrictionSettings.findFirst()).toMatchObject({
      ownMode: 'OFF',
      windowsDefaultsAdded: true,
    });
    expect(await db.allowlistEntry.count({ where: { kind: 'WIN_APP' } })).toBe(
      DEFAULT_ALLOWED_WINDOWS_APPS.length,
    );
  });

  it('never overwrites an existing owner password', async () => {
    const data = createDataAccess(testPrisma());
    await runSeed(data, input, now);
    const before = await testPrisma().user.findFirstOrThrow({ where: { role: 'OWNER' } });
    await runSeed(data, { ...input, ownerPassword: 'Other-Strong-Pass-55' }, now);
    const after = await testPrisma().user.findFirstOrThrow({ where: { role: 'OWNER' } });
    expect(after.passwordHash).toBe(before.passwordHash);
  });

  it('does not create a second owner when OWNER_EMAIL changes', async () => {
    const data = createDataAccess(testPrisma());
    await runSeed(data, input, now);
    const result = await runSeed(data, { ...input, ownerEmail: 'new@example.com' }, now);
    expect(result.owner).toBe('skipped-other-owner-exists');
    expect(await testPrisma().user.count({ where: { role: 'OWNER' } })).toBe(1);
  });

  it.each(['change-me-now', 'password123', 'Boss-is-the-best-1'])(
    'refuses a weak or placeholder owner password (%s) without echoing it',
    async (ownerPassword) => {
      const data = createDataAccess(testPrisma());
      const attempt = runSeed(data, { ...input, ownerPassword }, now);
      await expect(attempt).rejects.toThrow(/OWNER_PASSWORD/);
      await expect(attempt).rejects.not.toThrow(ownerPassword);
      expect(await testPrisma().user.count()).toBe(0);
    },
  );
});
