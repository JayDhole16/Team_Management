import { checkPassword, EmailSchema, PASSWORD_PROBLEM_MESSAGES } from '@lk/shared';
import { dateOnlyToDb, istDateString } from '../lib/clock';
import { hashPassword } from '../lib/passwords';
import type { DataAccess } from '../repositories';
import {
  DEFAULT_ALLOWED_APPS,
  DEFAULT_ALLOWED_DOMAINS,
  DEFAULT_ALLOWED_WINDOWS_APPS,
} from '../lib/default-allowlist';
import { seedDepartments } from './department.service';
import { DEFAULT_JOB_ROLES } from './job-role.service';

export interface SeedInput {
  ownerEmail: string | undefined;
  ownerName: string | undefined;
  ownerPassword: string | undefined;
}

export interface SeedResult {
  jobRoles: number;
  /** Phase 13: the starting departments with their job roles, only when there is none yet. */
  departments: 'created' | 'exists';
  /** Restricted mode: settings and the starting allowlist, created only once, so entries the
   *  owner removed are never added back. */
  allowlist: 'created' | 'exists';
  /** The default Windows apps: added once per install. */
  windowsApps: 'added' | 'exists';
  /** Own laptops switched On in that same once-only step (not when a list is empty). */
  ownLaptops: 'turned-on' | 'unchanged';
  owner: 'created' | 'exists' | 'skipped-other-owner-exists';
}

/**
 * Idempotent: job roles are upserted by key; the owner is created only if missing and an
 * existing owner's password is never overwritten. Error messages never echo the password.
 */
export async function runSeed(data: DataAccess, input: SeedInput, now: Date): Promise<SeedResult> {
  const email = EmailSchema.safeParse(input.ownerEmail ?? '');
  if (!email.success) throw new Error('OWNER_EMAIL in .env is missing or not a valid email');
  const name = input.ownerName?.trim() || 'Owner';
  const password = input.ownerPassword ?? '';
  if (password.toLowerCase().startsWith('change-me')) {
    throw new Error('OWNER_PASSWORD in .env is still the placeholder. Set a real password.');
  }
  const problem = checkPassword(password, email.data);
  if (problem) {
    throw new Error(
      `OWNER_PASSWORD in .env is not acceptable: ${PASSWORD_PROBLEM_MESSAGES[problem]}`,
    );
  }

  for (const role of DEFAULT_JOB_ROLES) await data.repos.jobRoles.upsertByKey(role.key, role.label);
  const departments = await data.transaction((repos) => seedDepartments(repos));
  const base = {
    jobRoles: DEFAULT_JOB_ROLES.length,
    departments,
    ...(await seedRestriction(data)),
  };

  const existing = await data.repos.users.findByEmail(email.data);
  if (existing) {
    if (existing.role !== 'OWNER') throw new Error('OWNER_EMAIL belongs to an employee account');
    return { ...base, owner: 'exists' };
  }
  if ((await data.repos.users.countByRole('OWNER')) > 0) {
    return { ...base, owner: 'skipped-other-owner-exists' };
  }

  const passwordHash = await hashPassword(password);
  await data.transaction(async (repos) => {
    const owner = await repos.users.create({
      email: email.data,
      name,
      passwordHash,
      role: 'OWNER',
      status: 'ACTIVE',
      joiningDate: dateOnlyToDb(istDateString(now)),
      createdAt: now,
    });
    await repos.audit.record({
      actorUserId: owner.id,
      action: 'owner.seeded',
      entity: 'user',
      entityId: owner.id,
      at: now,
    });
  });
  return { ...base, owner: 'created' };
}

/**
 * Mode On plus the starting allowlist, only when the settings row does not exist yet. On from
 * the start, no learn period (decided 2026-12-08); a Mac still blocks only once its admin setup
 * ran with --enforce and only during a work session.
 *
 * The default Windows apps are added once per install, also on an install seeded before Phase
 * 10b; a default the owner removes is never added back. In the same once-only step the Own
 * laptops switch is turned On (decided 2026-12-09: consent v5 is approved), but only when the
 * Mac app, Windows app and website lists all have an enabled entry, as the switch itself
 * requires. Later seeds never turn it On again, so an owner who switched it Off keeps it Off.
 * Employees still get own-laptop rules only after accepting consent v5.
 */
async function seedRestriction(
  data: DataAccess,
): Promise<Pick<SeedResult, 'allowlist' | 'windowsApps' | 'ownLaptops'>> {
  return data.transaction(async (repos) => {
    const created = await repos.restriction.createSettingsIfMissing('ENFORCE');
    if (created) {
      await repos.restriction.createEntries([
        ...DEFAULT_ALLOWED_APPS.map((e) => ({ kind: 'APP' as const, ...e })),
        ...DEFAULT_ALLOWED_DOMAINS.map((e) => ({ kind: 'DOMAIN' as const, ...e })),
      ]);
    }
    const allowlist = created ? 'created' : 'exists';
    if (!(await repos.restriction.claimWindowsDefaults())) {
      return { allowlist, windowsApps: 'exists', ownLaptops: 'unchanged' };
    }
    await repos.restriction.createEntries(
      DEFAULT_ALLOWED_WINDOWS_APPS.map((e) => ({ kind: 'WIN_APP' as const, ...e })),
    );
    for (const kind of ['APP', 'WIN_APP', 'DOMAIN'] as const) {
      if ((await repos.restriction.countEnabled(kind)) === 0) {
        return { allowlist, windowsApps: 'added', ownLaptops: 'unchanged' };
      }
    }
    await repos.restriction.turnOwnLaptopsOn();
    return { allowlist, windowsApps: 'added', ownLaptops: 'turned-on' };
  });
}
