import {
  compareVersions,
  CONSENT_VERSION,
  DEVICE_TOKEN_PREFIX,
  RestrictionScopeSchema,
  RestrictionStateSchema,
  SemverSchema,
  type AgentConfig,
  type AgentLoginBody,
  type AgentLoginResponse,
  type DeviceView,
} from '@lk/shared';
import type { Device, User } from '../generated/prisma/client';
import { keyedHash, randomToken } from '../lib/crypto';
import { AppError, badRequest, notFound } from '../lib/errors';
import { agentConfigRev, agentSettings } from './agent-config';
import { verifyCredentials } from './auth.service';
import type { ServiceContext } from './context';
import { fieldWorkerNoAgent } from './field.service';
import { loadToday } from './report.service';
import { restrictionPolicyFor } from './restriction.service';
import { closeSessionAtSignOut } from './session.service';
import { announceAwayBreak, workdayState } from './workday.service';

/** `last_seen_at` is written at most this often per device (every request authenticates). */
const TOUCH_EVERY_MS = 60_000;

const agentOutdated = (min: string) =>
  new AppError(
    426,
    'AGENT_OUTDATED',
    `This desktop agent is too old. Install version ${min} or newer from the downloads page.`,
  );
const employeeOnly = () =>
  new AppError(403, 'AGENT_EMPLOYEE_ONLY', 'The desktop agent is for team members only.');

const hashDeviceToken = (ctx: ServiceContext, token: string) =>
  keyedHash(ctx.env.REFRESH_TOKEN_SECRET, token);

function assertSupportedVersion(ctx: ServiceContext, version: string): void {
  if (compareVersions(version, ctx.env.AGENT_MIN_VERSION) < 0) {
    throw agentOutdated(ctx.env.AGENT_MIN_VERSION);
  }
}

/** A device token works until it is revoked or the agent has been away this long. */
export function deviceTokenAlive(ctx: ServiceContext, device: Device, now: Date): boolean {
  if (device.revokedAt || !device.tokenHash) return false;
  const last = device.lastSeenAt ?? device.createdAt;
  return now.getTime() - last.getTime() < ctx.env.DEVICE_TOKEN_TTL_DAYS * 24 * 60 * 60_000;
}

async function buildConfig(ctx: ServiceContext, user: User, device: Device): Promise<AgentConfig> {
  const restriction = await restrictionPolicyFor(ctx.data.repos, user, device);
  const settings = agentSettings(user, ctx.env, restriction);
  const now = ctx.clock();
  const { openSession, day } = await loadToday(ctx, user.id, now);
  return {
    employee: { id: user.id, name: settings.name },
    deviceId: device.id,
    deviceMode: settings.deviceMode,
    workType: settings.workType,
    restriction: settings.restriction,
    idleIntervalMin: settings.idleIntervalMin,
    heartbeatIntervalSec: settings.heartbeatIntervalSec,
    minAgentVersion: settings.minAgentVersion,
    face: settings.face,
    backgroundWork: settings.backgroundWork,
    configRev: agentConfigRev(user, ctx.env, restriction),
    session: openSession,
    day,
    workday: await workdayState(ctx, user, now),
    serverTime: now.toISOString(),
  };
}

/**
 * First-run sign-in on the desktop agent (ARCHITECTURE section 13, point 2). Same password
 * check, limits and errors as the web login. Registers (or refreshes) the device and returns a
 * long-lived device token, shown only in this response and stored only as a keyed hash.
 * The agent then starts the work session itself (E-1), like the web does after login.
 */
export async function agentLogin(
  ctx: ServiceContext,
  input: AgentLoginBody & { ip: string },
): Promise<AgentLoginResponse> {
  // Checks that need no account lookup come first, so they reveal nothing about the email.
  assertSupportedVersion(ctx, input.device.agentVersion);
  if (input.consentVersion !== CONSENT_VERSION) {
    throw badRequest(
      'The consent text has changed. Please read it again and accept.',
      'CONSENT_OUTDATED',
    );
  }
  const user = await verifyCredentials(ctx, {
    email: input.email,
    password: input.password,
    ip: input.ip,
  });
  if (user.role !== 'EMPLOYEE') throw employeeOnly();
  // Phase 15: field workers use the website on their phone.
  if (user.workType === 'FIELD') throw fieldWorkerNoAgent();

  const now = ctx.clock();
  const deviceToken = `${DEVICE_TOKEN_PREFIX}${randomToken()}`;
  const device = await ctx.data.transaction(async (repos) => {
    const saved = await repos.devices.upsertSignIn({
      userId: user.id,
      installId: input.device.installId,
      os: input.device.os,
      osVersion: input.device.osVersion,
      hostname: input.device.hostname,
      agentVersion: input.device.agentVersion,
      mode: user.deviceMode ?? 'PERSONAL',
      tokenHash: hashDeviceToken(ctx, deviceToken),
      // Read before the password check: a reset running meanwhile makes this token invalid.
      tokenVersion: user.tokenVersion,
      now,
    });
    // A-8: the agent's first-run consent is recorded like the registration one.
    if (!(await repos.consent.hasVersion(user.id, input.consentVersion))) {
      await repos.consent.create({
        userId: user.id,
        consentVersion: input.consentVersion,
        acceptedAt: now,
      });
    }
    await repos.audit.record({
      actorUserId: user.id,
      action: 'agent.signed_in',
      entity: 'device',
      entityId: saved.id,
      meta: { os: input.device.os, agentVersion: input.device.agentVersion },
      at: now,
    });
    return saved;
  });
  return { deviceToken, config: await buildConfig(ctx, user, device) };
}

/**
 * Called by the auth plugin for a `Bearer lkd_...` token. Returns null for an unknown,
 * revoked or expired token, or a user who is no longer an active employee, or who became a
 * field worker (Phase 15: no desktop agent; their device tokens are also revoked then).
 */
export async function authenticateDevice(
  ctx: ServiceContext,
  token: string,
  agentVersionHeader: string | undefined,
): Promise<{ user: User; device: Device } | null> {
  if (token.length > 200) return null;
  const now = ctx.clock();
  const repos = ctx.data.repos;
  const device = await repos.devices.findByTokenHash(hashDeviceToken(ctx, token));
  if (!device || !deviceTokenAlive(ctx, device, now)) return null;
  const user = await repos.users.findById(device.userId);
  if (!user || user.status !== 'ACTIVE' || user.role !== 'EMPLOYEE') return null;
  if (user.workType === 'FIELD') return null;
  if (device.tokenVersion !== user.tokenVersion) return null;

  // The agent reports its version on every request; an update without a new sign-in is seen.
  const reported = SemverSchema.safeParse(agentVersionHeader);
  const version = reported.success ? reported.data : device.agentVersion;
  assertSupportedVersion(ctx, version);

  const stale = now.getTime() - (device.lastSeenAt?.getTime() ?? 0) >= TOUCH_EVERY_MS;
  if (stale || version !== device.agentVersion) {
    await repos.devices.touch(
      device.id,
      now,
      version !== device.agentVersion ? version : undefined,
    );
  }
  return { user, device };
}

export function getAgentConfig(
  ctx: ServiceContext,
  user: User,
  device: Device,
): Promise<AgentConfig> {
  return buildConfig(ctx, user, device);
}

/** "Sign out" in the agent: this device's token stops working and the work session ends
 *  (LOGOUT), like the web logout; the time away is a break (2026-12-11). */
export async function agentLogout(ctx: ServiceContext, user: User, device: Device): Promise<void> {
  const now = ctx.clock();
  const { closed, plan } = await ctx.data.transaction(async (repos) => {
    await repos.devices.revoke(device.id, now);
    await repos.audit.record({
      actorUserId: user.id,
      action: 'agent.signed_out',
      entity: 'device',
      entityId: device.id,
      at: now,
    });
    return closeSessionAtSignOut(ctx, repos, user.id, now);
  });
  ctx.bus.emit('presence:changed', { userId: user.id });
  if (closed) ctx.bus.emit('session:changed', { userId: user.id, at: now.toISOString() });
  announceAwayBreak(ctx, user.id, plan, now);
}

/** Owner: an employee's desktop agents (Employee page, "Device info"). */
export async function listEmployeeDevices(
  ctx: ServiceContext,
  employeeId: string,
): Promise<DeviceView[]> {
  const repos = ctx.data.repos;
  const user = await repos.users.findById(employeeId);
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  const now = ctx.clock();
  const devices = await repos.devices.listForUser(employeeId);
  return devices.map((d) => ({
    id: d.id,
    os: d.os,
    osVersion: d.osVersion,
    hostname: d.hostname,
    agentVersion: d.agentVersion,
    mode: d.mode,
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    signedIn: deviceTokenAlive(ctx, d, now),
    companySetup: d.companySetup,
    restrictionScope: RestrictionScopeSchema.safeParse(d.restrictionScope).data ?? null,
    restrictionState: RestrictionStateSchema.safeParse(d.restrictionState).data ?? null,
    restrictionReportedAt: d.restrictionReportedAt?.toISOString() ?? null,
  }));
}
