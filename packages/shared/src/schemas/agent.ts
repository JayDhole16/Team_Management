import { z } from 'zod';
import { DeviceModeSchema, EmailSchema, IdSchema, safeText, WorkTypeSchema } from './common';
import { PasswordSchema } from './password';
import {
  AgentRestrictionPolicySchema,
  RestrictionScopeSchema,
  RestrictionStateSchema,
} from './restriction';
import { DayInfoSchema, WorkSessionSchema } from './sessions';
import { WorkdayStateSchema } from './workday';

/**
 * Desktop agent (ARCHITECTURE section 13). The agent signs in once and gets a long-lived
 * device token (`lkd_...`), stored by the OS keychain on the laptop and only as a keyed hash
 * on the server. It works only on the agent routes.
 */

export const DEVICE_TOKEN_PREFIX = 'lkd_';

/** Header the agent sends on every request, so the server can refuse old versions. */
export const AGENT_VERSION_HEADER = 'x-lk-agent-version';

export const AgentOsSchema = z.enum(['macos', 'windows']);
export type AgentOs = z.infer<typeof AgentOsSchema>;

export const SemverSchema = z
  .string()
  .max(40)
  .regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,20})?$/, 'must be a version like 1.2.3');

/** Compares two versions like 1.2.3 (a pre-release suffix sorts before the release). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core = '', pre] = v.split('-', 2);
    return { nums: core.split('.').map((n) => Number(n) || 0), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === undefined) return 1;
  if (y.pre === undefined) return -1;
  return x.pre < y.pre ? -1 : 1;
}

export const AgentDeviceInfoSchema = z
  .object({
    /** Random id the agent creates on first run; one device row per install and employee. */
    installId: IdSchema,
    os: AgentOsSchema,
    osVersion: safeText(1, 100),
    hostname: safeText(1, 255),
    agentVersion: SemverSchema,
  })
  .strict();
export type AgentDeviceInfo = z.infer<typeof AgentDeviceInfoSchema>;

export const AgentLoginBodySchema = z
  .object({
    email: EmailSchema,
    password: PasswordSchema,
    /** The consent text the employee accepted on the agent's first-run screen. */
    consentVersion: z.string().min(1).max(40),
    device: AgentDeviceInfoSchema,
  })
  .strict();
export type AgentLoginBody = z.infer<typeof AgentLoginBodySchema>;

/**
 * Background work (PRD Q7, decided 2026-10-23): with no keyboard or mouse input, the employee
 * still counts as working when the average CPU over the last 2 minutes is at or above
 * `cpuPercent`, or a render/export program is running. Names are compared lowercased, without
 * ".exe", as a prefix ("adobe media encoder" matches "Adobe Media Encoder 2025"). Dev tools are
 * deliberately not listed: they run all day and would hide real idleness.
 */
export const BACKGROUND_WORK_PROCESSES = [
  'ffmpeg',
  'adobe media encoder',
  'aerender',
  'resolve',
  'blender',
  'handbrake',
] as const;
export const BACKGROUND_CPU_WINDOW_SEC = 120;

export const AgentFaceSettingsSchema = z.object({
  /** The server holds a template of the current model version for this employee. */
  enrolled: z.boolean(),
  /** The version the agent's face library must produce (FACE_MODEL_VERSION). */
  modelVersion: z.string(),
  /** Normalised distance; at or below it the face matches. */
  matchThreshold: z.number(),
  /** Changes when the template is replaced (re-scan), so the agent downloads it again. */
  templateRev: z.string().nullable(),
  /** A template exists but from another face model: the employee needs a re-scan code. */
  needsRescan: z.boolean(),
});
export type AgentFaceSettings = z.infer<typeof AgentFaceSettingsSchema>;

export const AgentBackgroundWorkSchema = z.object({
  cpuPercent: z.number().min(1).max(100),
  processNames: z.array(z.string()),
});
export type AgentBackgroundWork = z.infer<typeof AgentBackgroundWorkSchema>;

/** What the agent needs to run. `configRev` changes whenever any of the settings change. */
export const AgentConfigSchema = z.object({
  employee: z.object({ id: IdSchema, name: z.string() }),
  deviceId: IdSchema,
  /** Owner-only setting. A company MacBook is restricted through its admin setup. */
  deviceMode: DeviceModeSchema,
  /** Phase 15 (owner-only). A FREELANCER is never restricted; a FIELD worker cannot sign in.
   *  A server from before Phase 15 sends none: read as OFFICE. */
  workType: WorkTypeSchema.default('OFFICE'),
  /**
   * Restricted-mode rules for this computer (null for another OS). The agent decides which part
   * applies: the company-MacBook mode on a Mac with the admin setup for this account, otherwise
   * the own-laptop mode (Phase 10b).
   */
  // A server from before Phase 10 sends no rules: read as none.
  restriction: AgentRestrictionPolicySchema.nullable().default(null),
  idleIntervalMin: z.number().int(),
  heartbeatIntervalSec: z.number().int(),
  minAgentVersion: SemverSchema,
  face: AgentFaceSettingsSchema,
  backgroundWork: AgentBackgroundWorkSchema,
  configRev: z.string(),
  session: WorkSessionSchema.nullable(),
  /** Start day / End day state of today. */
  day: DayInfoSchema,
  /** Phase 16: breaks and notices of today (null from an older server). */
  workday: WorkdayStateSchema.nullable().default(null),
  serverTime: z.iso.datetime(),
});
export type AgentConfig = z.infer<typeof AgentConfigSchema>;

export const AgentLoginResponseSchema = z.object({
  deviceToken: z.string().startsWith(DEVICE_TOKEN_PREFIX),
  config: AgentConfigSchema,
});
export type AgentLoginResponse = z.infer<typeof AgentLoginResponseSchema>;

/** A device as the owner sees it (Employee page, "Device info"). */
export const DeviceViewSchema = z.object({
  id: IdSchema,
  os: z.string(),
  osVersion: z.string().nullable(),
  hostname: z.string(),
  agentVersion: z.string(),
  mode: DeviceModeSchema,
  lastSeenAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  /** False after the agent signed out, or the token was revoked or expired. */
  signedIn: z.boolean(),
  /** Restricted mode as the agent last reported it (null: never reported). */
  companySetup: z.boolean().nullable(),
  /** Company MacBook or own laptop (null: never reported, or an agent from before 10b). */
  restrictionScope: RestrictionScopeSchema.nullable(),
  restrictionState: RestrictionStateSchema.nullable(),
  restrictionReportedAt: z.iso.datetime().nullable(),
});
export type DeviceView = z.infer<typeof DeviceViewSchema>;
