import {
  ALERT_RETENTION_MONTHS,
  BLOCKED_ATTEMPT_RETENTION_DAYS,
  consentAtLeast,
  OWN_LAPTOP_MIN_CONSENT,
  effectiveOwnMode,
  hostMatchesDomain,
  IDLE_ALERT_LATE_AFTER_MS,
  istDate,
  RestrictionScopeSchema,
  RestrictionStateSchema,
  samePublisher,
  type AgentRestrictionPolicy,
  type AllowlistEntry,
  type BlockedAttemptGroup,
  type BlockedAttemptQuery,
  type CreateAllowlistEntryBody,
  type OwnLaptopSummary,
  type PatchAllowlistEntryBody,
  type RestrictionDeviceSummary,
  type RestrictionMode,
  type RestrictionPatchBody,
  type RestrictionReportBody,
  type RestrictionReportResult,
  type RestrictionSettings,
  type RestrictionStatus,
  type TamperKind,
} from '@lk/shared';
import type {
  AllowlistEntry as AllowlistRow,
  AllowlistKind,
  Device,
  User,
} from '../generated/prisma/client';
import { dateOnlyToDb, monthsBefore } from '../lib/clock';
import { badRequest, conflict, notFound, rateLimited } from '../lib/errors';
import { isUniqueViolation, type Repos } from '../repositories';
import { deviceTokenAlive } from './agent.service';
import type { ServiceContext } from './context';
import { toAlert } from './mappers';

/**
 * Restricted mode (PRD A-6, A-7, O-9; ARCHITECTURE section 9; Phases 10 and 10b). The server
 * holds the owner's two switches (company MacBooks, own laptops) and the shared list, hands them
 * to every employee's agent on macOS or Windows, and stores what agents report (status, tamper
 * events, blocked attempts). It never trusts an agent's report for access decisions.
 */

/** Without a settings row (before the seed) the mode is Learn: nothing is ever blocked. */
const DEFAULT_MODE: RestrictionMode = 'LEARN';
/**
 * Used only when the settings row is missing (the lists are empty then, so On would close every
 * program). A seeded install starts On (decided 2026-12-09); see seedRestriction.
 */
const DEFAULT_OWN_MODE: RestrictionMode = 'OFF';
const DAY_MS = 24 * 60 * 60_000;
/** A repeat of an open tamper alert of the same kind on the same computer within this window
 *  adds no new alert, beep or push (the raw event is still stored). */
export const TAMPER_ALERT_REPEAT_WINDOW_MS = 15 * 60_000;
/** A device mismatch alerts at most once a day per computer (and never while one is open). */
export const MISMATCH_ALERT_REPEAT_WINDOW_MS = DAY_MS;
const ATTEMPT_GROUPS_MAX = 500;
/** Different apps and websites stored per computer per day; more are dropped (a flood from a
 *  scripted device token must not fill the table or push real items off the owner's list). */
export const ATTEMPT_ROWS_PER_DEVICE_DAY = 300;
/** Tamper events waiting on a laptop that was offline are still taken this long after. */
const TAMPER_MAX_AGE_MS = 30 * DAY_MS;

const listEmpty = () =>
  conflict(
    'Blocking needs at least one enabled app and one enabled website. Add them first, or keep learn mode.',
    'ALLOWLIST_EMPTY',
  );
const ownListEmpty = () =>
  conflict(
    'Blocking own laptops needs at least one enabled Mac app, one enabled Windows app and one enabled website. Add them first, or keep "Log only".',
    'ALLOWLIST_EMPTY',
  );

function toAllowlistEntry(row: AllowlistRow): AllowlistEntry {
  return {
    id: row.id,
    kind: row.kind,
    value: row.value,
    label: row.label,
    publisher: row.kind === 'WIN_APP' ? row.publisher : null,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// --- Agent config ---

/**
 * What applies on this employee's own laptops (Phase 10b): the stricter of the two switches,
 * and Off until the employee accepted consent v5 or later (CLAUDE.md rule 5; v6 only added the
 * field workers' location, so v5 is still enough). Always Off for a freelancer (Phase 15).
 */
export async function ownModeFor(
  repos: Repos,
  user: Pick<User, 'id' | 'workType'>,
): Promise<RestrictionMode> {
  if (user.workType === 'FREELANCER') return 'OFF';
  const [settings, versions] = await Promise.all([
    repos.restriction.getSettings(),
    repos.consent.versionsOf(user.id),
  ]);
  if (!versions.some((v) => consentAtLeast(v, OWN_LAPTOP_MIN_CONSENT))) return 'OFF';
  return effectiveOwnMode(settings?.mode ?? DEFAULT_MODE, settings?.ownMode ?? DEFAULT_OWN_MODE);
}

/**
 * CLAUDE.md rule 5 on the server side. Every employee's agent on macOS or Windows gets the list
 * (decided 2026-12-08: own laptops too) with two modes: `mode` for a company MacBook (the agent
 * follows it only on a Mac with the admin setup for its account) and `ownMode` for any other
 * computer. A web token (no device) or another OS gets null. Nothing is ever restricted outside
 * a work session; the agent enforces that.
 *
 * Phase 15: a freelancer is never restricted: both modes are Off. Not null, because a company Mac
 * with the admin setup keeps its website filter running and lets everything through when Off
 * (without the filter that Mac would have no internet).
 */
export async function restrictionPolicyFor(
  repos: Repos,
  user: Pick<User, 'id' | 'workType'>,
  device: Pick<Device, 'os'> | null,
): Promise<AgentRestrictionPolicy | null> {
  if (!device || (device.os !== 'macos' && device.os !== 'windows')) return null;
  const [settings, apps, windowsApps, domains, ownMode] = await Promise.all([
    repos.restriction.getSettings(),
    repos.restriction.listEnabledValues('APP'),
    repos.restriction.listEnabledWindowsApps(),
    repos.restriction.listEnabledValues('DOMAIN'),
    ownModeFor(repos, user),
  ]);
  return {
    mode: user.workType === 'FREELANCER' ? 'OFF' : (settings?.mode ?? DEFAULT_MODE),
    ownMode,
    apps,
    windowsApps: windowsApps.map((w) => ({ name: w.value, publisher: w.publisher })),
    domains,
  };
}

// --- Owner: settings and allowlist ---

type AgentDevice = Device & { user: { deviceMode: User['deviceMode'] } };

/**
 * Signed-in agents, split in two (Phase 10b): company MacBook employees' agents (an own laptop
 * of theirs counts as "not set up" there), and every agent that last reported the own-laptop
 * rules, plus never-reported agents of other employees (unknown).
 */
function summarizeDevices(
  ctx: ServiceContext,
  devices: AgentDevice[],
): { company: RestrictionDeviceSummary; own: OwnLaptopSummary } {
  const now = ctx.clock();
  const company: RestrictionDeviceSummary = {
    total: 0,
    enforcing: 0,
    logOnly: 0,
    paused: 0,
    notSetUp: 0,
    unknown: 0,
  };
  const own: OwnLaptopSummary = {
    total: 0,
    enforcing: 0,
    logOnly: 0,
    paused: 0,
    off: 0,
    unknown: 0,
  };
  for (const device of devices) {
    if (!deviceTokenAlive(ctx, device, now)) continue;
    const parsed = RestrictionStateSchema.safeParse(device.restrictionState);
    const state = parsed.success ? parsed.data : null;
    const scope = RestrictionScopeSchema.safeParse(device.restrictionScope).data ?? null;
    const reportedOwn = state !== null && scope === 'OWN';
    if (device.user.deviceMode === 'COMPANY_MACBOOK') {
      company.total++;
      if (state === null) company.unknown++;
      else if (reportedOwn || state === 'NOT_APPLICABLE') company.notSetUp++;
      else if (state === 'ENFORCING') company.enforcing++;
      else if (state === 'PAUSED') company.paused++;
      else company.logOnly++;
    }
    if (reportedOwn) {
      own.total++;
      if (state === 'ENFORCING') own.enforcing++;
      else if (state === 'LEARN' || state === 'DRY_RUN') own.logOnly++;
      else if (state === 'PAUSED') own.paused++;
      else own.off++;
    } else if (device.user.deviceMode !== 'COMPANY_MACBOOK' && state === null) {
      own.total++;
      own.unknown++;
    }
  }
  return { company, own };
}

export async function getRestrictionSettings(ctx: ServiceContext): Promise<RestrictionSettings> {
  const { repos } = ctx.data;
  const [settings, entries, devices] = await Promise.all([
    repos.restriction.getSettings(),
    repos.restriction.listEntries(),
    repos.devices.listEmployeeAgents(),
  ]);
  const summary = summarizeDevices(ctx, devices);
  return {
    mode: settings?.mode ?? DEFAULT_MODE,
    ownMode: settings?.ownMode ?? DEFAULT_OWN_MODE,
    updatedAt: (settings?.updatedAt ?? new Date(0)).toISOString(),
    entries: entries.map(toAllowlistEntry),
    devices: summary.company,
    ownDevices: summary.own,
  };
}

async function currentModes(
  repos: Repos,
): Promise<{ mode: RestrictionMode; ownMode: RestrictionMode }> {
  const settings = await repos.restriction.getSettings();
  return {
    mode: settings?.mode ?? DEFAULT_MODE,
    ownMode: settings?.ownMode ?? DEFAULT_OWN_MODE,
  };
}

/** Blocking on with nothing allowed would close every app and site: refused (409). */
async function assertListsNotEmpty(repos: Repos): Promise<void> {
  const [apps, domains] = await Promise.all([
    repos.restriction.countEnabled('APP'),
    repos.restriction.countEnabled('DOMAIN'),
  ]);
  if (apps === 0 || domains === 0) throw listEmpty();
}

/** Own laptops run Windows or macOS: blocking them needs a Windows app, a Mac app and a site. */
async function assertOwnListsNotEmpty(repos: Repos): Promise<void> {
  const [apps, windowsApps, domains] = await Promise.all([
    repos.restriction.countEnabled('APP'),
    repos.restriction.countEnabled('WIN_APP'),
    repos.restriction.countEnabled('DOMAIN'),
  ]);
  if (apps === 0 || windowsApps === 0 || domains === 0) throw ownListEmpty();
}

/**
 * While blocking is on, the last enabled item of a kind cannot be switched off or removed:
 * Mac apps and websites while either switch is On, Windows apps while own laptops are On.
 */
async function assertNotLastEnabled(repos: Repos, kind: AllowlistKind): Promise<void> {
  const { mode, ownMode } = await currentModes(repos);
  const guarded =
    kind === 'WIN_APP' ? ownMode === 'ENFORCE' : mode === 'ENFORCE' || ownMode === 'ENFORCE';
  if (!guarded) return;
  if ((await repos.restriction.countEnabled(kind)) <= 1) {
    throw kind === 'WIN_APP' || mode !== 'ENFORCE' ? ownListEmpty() : listEmpty();
  }
}

/** PATCH /restriction: the company-MacBook mode and/or the own-laptop switch, each audited. */
export async function setRestrictionMode(
  ctx: ServiceContext,
  ownerId: string,
  body: RestrictionPatchBody,
): Promise<RestrictionSettings> {
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    await repos.restriction.lockSettings();
    const before = await currentModes(repos);
    if (body.mode === 'ENFORCE') await assertListsNotEmpty(repos);
    if (body.ownMode === 'ENFORCE') await assertOwnListsNotEmpty(repos);
    if (body.mode !== undefined) {
      await repos.restriction.setMode(body.mode, ownerId);
      if (before.mode !== body.mode) {
        await repos.audit.record({
          actorUserId: ownerId,
          action: 'restriction.mode_changed',
          entity: 'restriction_settings',
          entityId: '1',
          meta: { from: before.mode, to: body.mode },
          at: now,
        });
      }
    }
    if (body.ownMode !== undefined) {
      await repos.restriction.setOwnMode(body.ownMode, ownerId);
      if (before.ownMode !== body.ownMode) {
        await repos.audit.record({
          actorUserId: ownerId,
          action: 'restriction.own_mode_changed',
          entity: 'restriction_settings',
          entityId: '1',
          meta: { from: before.ownMode, to: body.ownMode },
          at: now,
        });
      }
    }
  });
  return getRestrictionSettings(ctx);
}

export async function createAllowlistEntry(
  ctx: ServiceContext,
  ownerId: string,
  body: CreateAllowlistEntryBody,
): Promise<AllowlistEntry> {
  const now = ctx.clock();
  try {
    const row = await ctx.data.transaction(async (repos) => {
      await repos.restriction.lockSettings();
      const created = await repos.restriction.createEntry({
        kind: body.kind,
        value: body.value,
        label: body.label,
        publisher: body.kind === 'WIN_APP' ? (body.publisher ?? null) : null,
      });
      await repos.audit.record({
        actorUserId: ownerId,
        action: 'allowlist.added',
        entity: 'allowlist_entry',
        entityId: created.id,
        meta: {
          kind: created.kind,
          value: created.value,
          ...(created.publisher !== null ? { publisher: created.publisher } : {}),
        },
        at: now,
      });
      return created;
    });
    return toAllowlistEntry(row);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw conflict('This app or website is already on the list.', 'ALLOWLIST_EXISTS');
    }
    throw err;
  }
}

export async function updateAllowlistEntry(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  body: PatchAllowlistEntryBody,
): Promise<AllowlistEntry> {
  const now = ctx.clock();
  const row = await ctx.data.transaction(async (repos) => {
    await repos.restriction.lockSettings();
    const entry = await repos.restriction.findEntry(id);
    if (!entry) throw notFound('Allowed app or website');
    if (body.publisher !== undefined && entry.kind !== 'WIN_APP') {
      throw badRequest('Only Windows apps have a publisher.');
    }
    if (body.enabled === false && entry.enabled) await assertNotLastEnabled(repos, entry.kind);
    const changes: Record<string, { from: string | boolean | null; to: string | boolean | null }> =
      {};
    if (body.label !== undefined && body.label !== entry.label) {
      changes.label = { from: entry.label, to: body.label };
    }
    if (body.enabled !== undefined && body.enabled !== entry.enabled) {
      changes.enabled = { from: entry.enabled, to: body.enabled };
    }
    if (body.publisher !== undefined && body.publisher !== entry.publisher) {
      changes.publisher = { from: entry.publisher, to: body.publisher };
    }
    const updated = await repos.restriction.updateEntry(id, body);
    if (Object.keys(changes).length > 0) {
      await repos.audit.record({
        actorUserId: ownerId,
        action: 'allowlist.updated',
        entity: 'allowlist_entry',
        entityId: id,
        meta: { kind: entry.kind, value: entry.value, changes },
        at: now,
      });
    }
    return updated;
  });
  return toAllowlistEntry(row);
}

export async function deleteAllowlistEntry(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<{ ok: true }> {
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    await repos.restriction.lockSettings();
    const entry = await repos.restriction.findEntry(id);
    if (!entry) throw notFound('Allowed app or website');
    if (entry.enabled) await assertNotLastEnabled(repos, entry.kind);
    await repos.restriction.deleteEntry(id);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'allowlist.removed',
      entity: 'allowlist_entry',
      entityId: id,
      meta: { kind: entry.kind, value: entry.value },
      at: now,
    });
  });
  return { ok: true };
}

// --- Owner: blocked attempts ---

function isAllowed(
  kind: AllowlistKind,
  value: string,
  publisher: string | null,
  entries: AllowlistRow[],
): boolean {
  return entries.some((e) => {
    if (!e.enabled || e.kind !== kind) return false;
    if (kind === 'DOMAIN') return hostMatchesDomain(value, e.value);
    if (e.value !== value) return false;
    // A Windows entry with a publisher allows only programs signed by it.
    if (kind === 'WIN_APP' && e.publisher !== null) {
      return publisher !== null && samePublisher(e.publisher, publisher);
    }
    return true;
  });
}

/**
 * What was blocked (or would have been, in learn mode or dry-run) over the last `days` India
 * days, one row per item and blocked/would-be-blocked, newest first. Learn mode's "what to add".
 */
export async function listBlockedAttempts(
  ctx: ServiceContext,
  query: BlockedAttemptQuery,
): Promise<BlockedAttemptGroup[]> {
  const { repos } = ctx.data;
  const now = ctx.clock();
  const fromDay = dateOnlyToDb(istDate(new Date(now.getTime() - (query.days - 1) * DAY_MS)));
  const [rows, entries] = await Promise.all([
    repos.blockedAttempts.listSince(fromDay, query.employeeId),
    repos.restriction.listEntries(),
  ]);
  const groups = new Map<string, BlockedAttemptGroup & { names: Map<string, string> }>();
  for (const row of rows) {
    const key = `${row.kind}\u0000${row.value}\u0000${row.blocked}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        kind: row.kind,
        value: row.value,
        label: row.label,
        publisher: row.kind === 'WIN_APP' ? row.publisher : null,
        blocked: row.blocked,
        count: 0,
        employees: [],
        firstAt: row.firstAt.toISOString(),
        lastAt: row.lastAt.toISOString(),
        allowed: isAllowed(row.kind, row.value, row.publisher, entries),
        names: new Map(),
      };
      groups.set(key, group);
    }
    group.count += row.count;
    group.label ??= row.label;
    if (row.kind === 'WIN_APP' && group.publisher === null && row.publisher !== null) {
      group.publisher = row.publisher;
      group.allowed = isAllowed(row.kind, row.value, row.publisher, entries);
    }
    group.names.set(row.user.id, row.user.name);
    if (row.firstAt.toISOString() < group.firstAt) group.firstAt = row.firstAt.toISOString();
    if (row.lastAt.toISOString() > group.lastAt) group.lastAt = row.lastAt.toISOString();
  }
  return [...groups.values()]
    .sort((a, b) => (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0))
    .slice(0, ATTEMPT_GROUPS_MAX)
    .map(({ names, ...group }) => ({
      ...group,
      employees: [...names].map(([id, name]) => ({ id, name })),
    }));
}

// --- Agent report ---

/**
 * A COMPANY_MACBOOK employee's agent that is not on the company MacBook (another OS, a Mac
 * without the admin setup, or another macOS account). The company-MacBook rules do not apply
 * there (the own-laptop rules do, Phase 10b); the owner is told (ARCHITECTURE section 9). Null
 * when everything matches.
 */
export function deviceMismatch(
  user: Pick<User, 'deviceMode'>,
  device: Pick<Device, 'os'>,
  status: RestrictionStatus,
): string | null {
  if (user.deviceMode !== 'COMPANY_MACBOOK') {
    // A personal-laptop employee signed in on a company MacBook's restricted macOS account: the
    // device type the owner set does not match. The owner must know.
    return status.platform === 'macos' && status.companySetup && status.userListed
      ? 'Signed in on a company MacBook, but this team member is not set to Company MacBook'
      : null;
  }
  if (device.os !== 'macos' || status.platform !== 'macos') {
    return status.platform === 'windows' || device.os === 'windows'
      ? 'Signed in on a Windows computer'
      : 'Signed in on a computer that is not a Mac';
  }
  if (!status.companySetup) return 'Signed in on a Mac without the company MacBook setup';
  if (!status.userListed) return 'Signed in from another macOS account on the company MacBook';
  return null;
}

/**
 * A tamper event's time: kept up to 30 days back (a laptop can be offline for a while), and a
 * time ahead of the server's (a wrong laptop clock) becomes "now". Evidence is never dropped
 * for its timestamp alone; a late one is listed without a beep.
 */
function tamperTime(iso: string, now: Date): Date | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  if (now.getTime() - at.getTime() > TAMPER_MAX_AGE_MS) return null;
  return at > now ? now : at;
}

async function raiseTamper(
  ctx: ServiceContext,
  user: User,
  device: Device,
  event: { kind: TamperKind; localId: string | null; detail: string | null; at: Date },
  now: Date,
): Promise<void> {
  const mismatch = event.kind === 'DEVICE_MISMATCH';
  // The raw event and its alert are written together: if the alert failed after the event was
  // stored, the agent's retry (same local id) would find the event and never raise the alert.
  const row = await ctx.data.transaction(async (repos) => {
    // Folding goes by when the server received the alerts, not by the laptop's clock.
    const fold = mismatch
      ? await repos.alerts.findTamperToFold(
          device.id,
          event.kind,
          new Date(0),
          new Date(now.getTime() - MISMATCH_ALERT_REPEAT_WINDOW_MS),
        )
      : await repos.alerts.findTamperToFold(
          device.id,
          event.kind,
          new Date(now.getTime() - TAMPER_ALERT_REPEAT_WINDOW_MS),
        );
    // The server sees a mismatch on every report: only the alerted ones go into the log.
    if (mismatch && fold) return null;
    const stored = await repos.tamperEvents.createIfNew({
      userId: user.id,
      deviceId: device.id,
      localId: event.localId,
      kind: event.kind,
      detail: event.detail,
      at: event.at,
      receivedAt: now,
    });
    // A retried report (same local id), or a repeat folded into an open alert.
    if (!stored || fold) return null;
    return repos.alerts.create({
      kind: 'TAMPER',
      userId: user.id,
      deviceId: device.id,
      tamperKind: event.kind,
      message: event.detail,
      at: event.at,
      receivedAt: now,
      // Like idle events: one from the agent's offline queue is listed without a beep.
      notified: now.getTime() - event.at.getTime() <= IDLE_ALERT_LATE_AFTER_MS,
    });
  });
  if (row) ctx.bus.emit('alert:created', { alert: toAlert(row) });
}

/**
 * POST /agent/restriction-report (device token only). Stores the agent's restricted-mode
 * status on its device row, raises tamper alerts (folded per computer and kind) and adds up
 * blocked attempts. App names and host names are never logged.
 */
export async function recordRestrictionReport(
  ctx: ServiceContext,
  user: User,
  device: Device,
  body: RestrictionReportBody,
): Promise<RestrictionReportResult> {
  if (ctx.limiters.restrictionReports.isBlocked(device.id)) throw rateLimited();
  // Counted before any await, so parallel requests cannot all slip under the limit.
  ctx.limiters.restrictionReports.recordFailure(device.id);

  const { repos } = ctx.data;
  const now = ctx.clock();
  const scope = body.status.scope ?? 'COMPANY';
  await repos.devices.setRestrictionStatus(device.id, {
    companySetup: body.status.companySetup,
    restrictionState: body.status.state,
    scope,
    at: now,
  });

  const mismatch = deviceMismatch(user, device, body.status);
  if (mismatch) {
    await raiseTamper(
      ctx,
      user,
      device,
      { kind: 'DEVICE_MISMATCH', localId: null, detail: mismatch, at: now },
      now,
    );
  }

  for (const item of body.tamper) {
    const at = tamperTime(item.at, now);
    if (!at) continue;
    await raiseTamper(
      ctx,
      user,
      device,
      { kind: item.kind, localId: item.localId, detail: item.detail ?? null, at },
      now,
    );
  }

  // Blocked attempts count only from a computer that is really restricted: a company MacBook
  // (macOS, the restricted account named by the admin setup), or an own laptop of an employee
  // whose own-laptop rules are on (Phase 10b: switch not Off, current consent). Anything else
  // (a scripted device token, a laptop while the switch is Off) is not stored.
  const samePlatform = device.os === body.status.platform;
  const companyRestricted =
    user.workType !== 'FREELANCER' &&
    scope === 'COMPANY' &&
    samePlatform &&
    body.status.platform === 'macos' &&
    body.status.companySetup &&
    body.status.userListed;
  const ownRestricted =
    scope === 'OWN' && samePlatform && (await ownModeFor(repos, user)) !== 'OFF';
  if (!companyRestricted && !ownRestricted) return { accepted: true };
  // Mac apps come only from a Mac, Windows programs only from Windows.
  const kindFits = (kind: AllowlistKind) =>
    kind === 'DOMAIN' || (kind === 'APP') === (body.status.platform === 'macos');

  const today = istDate(now);
  const oldest = istDate(new Date(now.getTime() - BLOCKED_ATTEMPT_RETENTION_DAYS * DAY_MS));
  const tomorrow = istDate(new Date(now.getTime() + DAY_MS));
  const keysByDay = new Map<string, Set<string>>();
  for (const item of body.attempts) {
    // Outside the kept window (or a wrong laptop clock): dropped.
    if (item.day < oldest || item.day > tomorrow) continue;
    if (!kindFits(item.kind)) continue;
    const day = item.day > today ? today : item.day;
    const value = item.kind === 'DOMAIN' ? item.value.toLowerCase() : item.value;
    let keys = keysByDay.get(day);
    if (!keys) {
      keys = await repos.blockedAttempts.keysForDeviceDay(device.id, dateOnlyToDb(day));
      keysByDay.set(day, keys);
    }
    const key = attemptKey(item.kind, value, item.blocked);
    if (!keys.has(key)) {
      if (keys.size >= ATTEMPT_ROWS_PER_DEVICE_DAY) continue;
      keys.add(key);
    }
    const clamp = (iso: string) => {
      const d = new Date(iso);
      return d > now ? now : d;
    };
    const firstAt = clamp(item.firstAt);
    const lastAt = clamp(item.lastAt);
    await repos.blockedAttempts.upsertTotal({
      userId: user.id,
      deviceId: device.id,
      kind: item.kind,
      value,
      label: item.kind === 'DOMAIN' ? null : (item.label ?? null),
      publisher: item.kind === 'WIN_APP' ? (item.publisher ?? null) : null,
      day: dateOnlyToDb(day),
      blocked: item.blocked,
      count: item.count,
      firstAt: firstAt <= lastAt ? firstAt : lastAt,
      lastAt: firstAt <= lastAt ? lastAt : firstAt,
    });
  }
  return { accepted: true };
}

/** One stored row per computer, day, item and blocked / would-be-blocked. */
export const attemptKey = (kind: AllowlistKind, value: string, blocked: boolean): string =>
  `${kind}|${value}|${String(blocked)}`;

/**
 * Retention: blocked attempts older than 90 days and tamper events older than the alert
 * retention (6 months). Returns how many rows went.
 */
export async function pruneRestrictionLogs(
  ctx: ServiceContext,
): Promise<{ attempts: number; tamper: number }> {
  const now = ctx.clock();
  const { repos } = ctx.data;
  const attemptCutoff = dateOnlyToDb(
    istDate(new Date(now.getTime() - BLOCKED_ATTEMPT_RETENTION_DAYS * DAY_MS)),
  );
  const tamperCutoff = monthsBefore(now, ALERT_RETENTION_MONTHS);
  const attempts = await repos.blockedAttempts.deleteBefore(attemptCutoff);
  const tamper = await repos.tamperEvents.deleteBefore(tamperCutoff);
  return { attempts, tamper };
}
