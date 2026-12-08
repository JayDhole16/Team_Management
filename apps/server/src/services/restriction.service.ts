import {
  ALERT_RETENTION_MONTHS,
  BLOCKED_ATTEMPT_RETENTION_DAYS,
  hostMatchesDomain,
  IDLE_ALERT_LATE_AFTER_MS,
  istDate,
  RestrictionStateSchema,
  type AgentRestrictionPolicy,
  type AllowlistEntry,
  type BlockedAttemptGroup,
  type BlockedAttemptQuery,
  type CreateAllowlistEntryBody,
  type PatchAllowlistEntryBody,
  type RestrictionDeviceSummary,
  type RestrictionMode,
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
import { dateOnlyToDb } from '../lib/clock';
import { conflict, notFound, rateLimited } from '../lib/errors';
import { isUniqueViolation, type Repos } from '../repositories';
import { deviceTokenAlive } from './agent.service';
import type { ServiceContext } from './context';
import { toAlert } from './mappers';

/**
 * Restricted mode on company MacBooks (PRD A-6, A-7, O-9; ARCHITECTURE section 9; Phase 10).
 * The server holds the owner's mode and allowlist, hands them only to COMPANY_MACBOOK agents on
 * macOS, and stores what agents report (status, tamper events, blocked attempts). It never
 * trusts an agent's report for access decisions.
 */

/** Without a settings row (before the seed) the mode is Learn: nothing is ever blocked. */
const DEFAULT_MODE: RestrictionMode = 'LEARN';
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

function toAllowlistEntry(row: AllowlistRow): AllowlistEntry {
  return {
    id: row.id,
    kind: row.kind,
    value: row.value,
    label: row.label,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// --- Agent config ---

/**
 * CLAUDE.md rule 5 on the server side: the rules go only to an employee the owner set to
 * COMPANY_MACBOOK, and only to their agent on macOS. Everyone else gets null. (The agent also
 * requires the admin setup marker on the Mac before it blocks anything.)
 */
export async function restrictionPolicyFor(
  repos: Repos,
  user: Pick<User, 'deviceMode'>,
  device: Pick<Device, 'os'> | null,
): Promise<AgentRestrictionPolicy | null> {
  if (user.deviceMode !== 'COMPANY_MACBOOK' || !device || device.os !== 'macos') return null;
  const [settings, apps, domains] = await Promise.all([
    repos.restriction.getSettings(),
    repos.restriction.listEnabledValues('APP'),
    repos.restriction.listEnabledValues('DOMAIN'),
  ]);
  return { mode: settings?.mode ?? DEFAULT_MODE, apps, domains };
}

// --- Owner: settings and allowlist ---

function summarizeDevices(ctx: ServiceContext, devices: Device[]): RestrictionDeviceSummary {
  const now = ctx.clock();
  const summary: RestrictionDeviceSummary = {
    total: 0,
    enforcing: 0,
    logOnly: 0,
    paused: 0,
    notSetUp: 0,
    unknown: 0,
  };
  for (const device of devices) {
    if (!deviceTokenAlive(ctx, device, now)) continue;
    summary.total++;
    const state = RestrictionStateSchema.safeParse(device.restrictionState);
    if (!state.success) summary.unknown++;
    else if (state.data === 'ENFORCING') summary.enforcing++;
    else if (state.data === 'NOT_APPLICABLE') summary.notSetUp++;
    else if (state.data === 'PAUSED') summary.paused++;
    else summary.logOnly++;
  }
  return summary;
}

export async function getRestrictionSettings(ctx: ServiceContext): Promise<RestrictionSettings> {
  const { repos } = ctx.data;
  const [settings, entries, devices] = await Promise.all([
    repos.restriction.getSettings(),
    repos.restriction.listEntries(),
    repos.devices.listCompanyMacbookAgents(),
  ]);
  return {
    mode: settings?.mode ?? DEFAULT_MODE,
    updatedAt: (settings?.updatedAt ?? new Date(0)).toISOString(),
    entries: entries.map(toAllowlistEntry),
    devices: summarizeDevices(ctx, devices),
  };
}

async function currentMode(repos: Repos): Promise<RestrictionMode> {
  return (await repos.restriction.getSettings())?.mode ?? DEFAULT_MODE;
}

/** Blocking on with nothing allowed would close every app and site: refused (409). */
async function assertListsNotEmpty(repos: Repos): Promise<void> {
  const [apps, domains] = await Promise.all([
    repos.restriction.countEnabled('APP'),
    repos.restriction.countEnabled('DOMAIN'),
  ]);
  if (apps === 0 || domains === 0) throw listEmpty();
}

/** While blocking is on, the last enabled app or website cannot be switched off or removed. */
async function assertNotLastEnabled(repos: Repos, kind: AllowlistKind): Promise<void> {
  if ((await currentMode(repos)) !== 'ENFORCE') return;
  if ((await repos.restriction.countEnabled(kind)) <= 1) throw listEmpty();
}

export async function setRestrictionMode(
  ctx: ServiceContext,
  ownerId: string,
  mode: RestrictionMode,
): Promise<RestrictionSettings> {
  const now = ctx.clock();
  await ctx.data.transaction(async (repos) => {
    await repos.restriction.lockSettings();
    const before = await currentMode(repos);
    if (mode === 'ENFORCE') await assertListsNotEmpty(repos);
    await repos.restriction.setMode(mode, ownerId);
    if (before !== mode) {
      await repos.audit.record({
        actorUserId: ownerId,
        action: 'restriction.mode_changed',
        entity: 'restriction_settings',
        entityId: '1',
        meta: { from: before, to: mode },
        at: now,
      });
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
      const created = await repos.restriction.createEntry(body);
      await repos.audit.record({
        actorUserId: ownerId,
        action: 'allowlist.added',
        entity: 'allowlist_entry',
        entityId: created.id,
        meta: { kind: created.kind, value: created.value },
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
    if (body.enabled === false && entry.enabled) await assertNotLastEnabled(repos, entry.kind);
    const changes: Record<string, { from: string | boolean; to: string | boolean }> = {};
    if (body.label !== undefined && body.label !== entry.label) {
      changes.label = { from: entry.label, to: body.label };
    }
    if (body.enabled !== undefined && body.enabled !== entry.enabled) {
      changes.enabled = { from: entry.enabled, to: body.enabled };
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

function isAllowed(kind: AllowlistKind, value: string, entries: AllowlistRow[]): boolean {
  return entries.some(
    (e) =>
      e.enabled &&
      e.kind === kind &&
      (kind === 'APP' ? e.value === value : hostMatchesDomain(value, e.value)),
  );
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
        blocked: row.blocked,
        count: 0,
        employees: [],
        firstAt: row.firstAt.toISOString(),
        lastAt: row.lastAt.toISOString(),
        allowed: isAllowed(row.kind, row.value, entries),
        names: new Map(),
      };
      groups.set(key, group);
    }
    group.count += row.count;
    group.label ??= row.label;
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
 * without the admin setup, or another macOS account). Restrictions do not apply there; the
 * owner is told instead (ARCHITECTURE section 9). Null when everything matches.
 */
export function deviceMismatch(
  user: Pick<User, 'deviceMode'>,
  device: Pick<Device, 'os'>,
  status: RestrictionStatus,
): string | null {
  if (user.deviceMode !== 'COMPANY_MACBOOK') {
    // Someone else's (personal) account on a company MacBook's restricted macOS account: the
    // server sends no rules, so nothing would be blocked. The owner must know.
    return status.platform === 'macos' && status.companySetup && status.userListed
      ? 'Signed in on a company MacBook, but this employee is not set to Company MacBook'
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
  await repos.devices.setRestrictionStatus(device.id, {
    companySetup: body.status.companySetup,
    restrictionState: body.status.state,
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

  // Blocked attempts count only from a company MacBook that is really restricted: the right
  // employee, on macOS, on the restricted account named by the admin setup. Anything else (a
  // personal laptop, a scripted device token) is not stored.
  const restricted =
    user.deviceMode === 'COMPANY_MACBOOK' &&
    device.os === 'macos' &&
    body.status.platform === 'macos' &&
    body.status.companySetup &&
    body.status.userListed;
  if (!restricted) return { accepted: true };

  const today = istDate(now);
  const oldest = istDate(new Date(now.getTime() - BLOCKED_ATTEMPT_RETENTION_DAYS * DAY_MS));
  const tomorrow = istDate(new Date(now.getTime() + DAY_MS));
  const keysByDay = new Map<string, Set<string>>();
  for (const item of body.attempts) {
    // Outside the kept window (or a wrong laptop clock): dropped.
    if (item.day < oldest || item.day > tomorrow) continue;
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
      label: item.kind === 'APP' ? (item.label ?? null) : null,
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
  const tamperCutoff = new Date(now);
  tamperCutoff.setUTCMonth(tamperCutoff.getUTCMonth() - ALERT_RETENTION_MONTHS);
  const attempts = await repos.blockedAttempts.deleteBefore(attemptCutoff);
  const tamper = await repos.tamperEvents.deleteBefore(tamperCutoff);
  return { attempts, tamper };
}
