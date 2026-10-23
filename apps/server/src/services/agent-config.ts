import { BACKGROUND_WORK_PROCESSES, FACE_MODEL_VERSION } from '@lk/shared';
import { createHash } from 'node:crypto';
import type { Env } from '../config/env';
import type { User } from '../generated/prisma/client';

type SettingsUser = Pick<
  User,
  'name' | 'deviceMode' | 'idleIntervalMin' | 'faceTemplate' | 'faceModelVersion' | 'faceEnrolledAt'
>;
type SettingsEnv = Pick<
  Env,
  'HEARTBEAT_INTERVAL_SEC' | 'AGENT_MIN_VERSION' | 'FACE_MATCH_THRESHOLD' | 'IDLE_CPU_PERCENT'
>;

/** The settings the desktop agent follows. Owner-controlled, except the name. */
export function agentSettings(user: SettingsUser, env: SettingsEnv) {
  return {
    name: user.name,
    // Employees always have one (set by the owner's invite); PERSONAL is never restricted.
    deviceMode: user.deviceMode ?? 'PERSONAL',
    idleIntervalMin: user.idleIntervalMin,
    heartbeatIntervalSec: env.HEARTBEAT_INTERVAL_SEC,
    minAgentVersion: env.AGENT_MIN_VERSION,
    face: {
      enrolled: user.faceTemplate !== null && user.faceModelVersion === FACE_MODEL_VERSION,
      needsRescan: user.faceTemplate !== null && user.faceModelVersion !== FACE_MODEL_VERSION,
      modelVersion: FACE_MODEL_VERSION,
      matchThreshold: env.FACE_MATCH_THRESHOLD,
      // A re-scan sets a new enrolment time, so the agent downloads the new template.
      templateRev: user.faceTemplate ? (user.faceEnrolledAt?.toISOString() ?? null) : null,
    },
    backgroundWork: {
      cpuPercent: env.IDLE_CPU_PERCENT,
      processNames: [...BACKGROUND_WORK_PROCESSES],
    },
  };
}

/**
 * Short fingerprint of the agent settings. Every heartbeat reply carries it; when it changes
 * the agent fetches GET /agent/config (PRD O-7: "takes effect at the agent's next sync").
 */
export function agentConfigRev(user: SettingsUser, env: SettingsEnv): string {
  return createHash('sha256')
    .update(JSON.stringify(agentSettings(user, env)))
    .digest('base64url')
    .slice(0, 16);
}
