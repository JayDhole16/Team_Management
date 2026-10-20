import { createHash } from 'node:crypto';
import type { Env } from '../config/env';
import type { User } from '../generated/prisma/client';

/** The settings the desktop agent follows. Owner-controlled, except the name. */
export function agentSettings(
  user: Pick<User, 'name' | 'deviceMode' | 'idleIntervalMin'>,
  env: Pick<Env, 'HEARTBEAT_INTERVAL_SEC' | 'AGENT_MIN_VERSION'>,
) {
  return {
    name: user.name,
    // Employees always have one (set by the owner's invite); PERSONAL is never restricted.
    deviceMode: user.deviceMode ?? 'PERSONAL',
    idleIntervalMin: user.idleIntervalMin,
    heartbeatIntervalSec: env.HEARTBEAT_INTERVAL_SEC,
    minAgentVersion: env.AGENT_MIN_VERSION,
  } as const;
}

/**
 * Short fingerprint of the agent settings. Every heartbeat reply carries it; when it changes
 * the agent fetches GET /agent/config (PRD O-7: "takes effect at the agent's next sync").
 */
export function agentConfigRev(
  user: Pick<User, 'name' | 'deviceMode' | 'idleIntervalMin'>,
  env: Pick<Env, 'HEARTBEAT_INTERVAL_SEC' | 'AGENT_MIN_VERSION'>,
): string {
  const s = agentSettings(user, env);
  return createHash('sha256')
    .update(
      JSON.stringify([
        s.name,
        s.deviceMode,
        s.idleIntervalMin,
        s.heartbeatIntervalSec,
        s.minAgentVersion,
      ]),
    )
    .digest('base64url')
    .slice(0, 16);
}
