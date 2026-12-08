import type { DeviceMode } from '../generated/prisma/client';
import type { Db } from './index';

export function createDeviceRepository(db: Db) {
  return {
    /** One row per agent install and employee; signing in again replaces the token. */
    upsertSignIn: (data: {
      userId: string;
      installId: string;
      os: string;
      osVersion: string;
      hostname: string;
      agentVersion: string;
      mode: DeviceMode;
      tokenHash: string;
      tokenVersion: number;
      now: Date;
    }) => {
      const fields = {
        os: data.os,
        osVersion: data.osVersion,
        hostname: data.hostname,
        agentVersion: data.agentVersion,
        mode: data.mode,
        tokenHash: data.tokenHash,
        tokenVersion: data.tokenVersion,
        revokedAt: null,
        lastSeenAt: data.now,
      };
      return db.device.upsert({
        where: { userId_installId: { userId: data.userId, installId: data.installId } },
        create: { userId: data.userId, installId: data.installId, ...fields },
        update: fields,
      });
    },

    findByTokenHash: (tokenHash: string) => db.device.findUnique({ where: { tokenHash } }),

    listForUser: (userId: string) =>
      db.device.findMany({ where: { userId }, orderBy: [{ lastSeenAt: 'desc' }] }),

    /** Throttled by the caller; also records a changed agent version. */
    touch: (id: string, now: Date, agentVersion?: string) =>
      db.device.updateMany({
        where: { id, revokedAt: null },
        data: { lastSeenAt: now, ...(agentVersion ? { agentVersion } : {}) },
      }),

    /** What the agent last reported about restricted mode (shown to the owner only). */
    setRestrictionStatus: (
      id: string,
      data: { companySetup: boolean; restrictionState: string; scope: string; at: Date },
    ) =>
      db.device.update({
        where: { id },
        data: {
          companySetup: data.companySetup,
          restrictionState: data.restrictionState,
          restrictionScope: data.scope,
          restrictionReportedAt: data.at,
        },
      }),

    /** Signed-in agents (not revoked) of every active employee, with the employee's mode. */
    listEmployeeAgents: () =>
      db.device.findMany({
        where: { revokedAt: null, user: { status: 'ACTIVE', role: 'EMPLOYEE' } },
        include: { user: { select: { deviceMode: true } } },
      }),

    /** Signs one agent out. Returns 1 if this call did it. */
    async revoke(id: string, now: Date): Promise<number> {
      const result = await db.device.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: now, tokenHash: null },
      });
      return result.count;
    },

    async revokeAllForUser(userId: string, now: Date): Promise<number> {
      const result = await db.device.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, tokenHash: null },
      });
      return result.count;
    },
  };
}
