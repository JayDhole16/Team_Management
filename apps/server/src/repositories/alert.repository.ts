import type { IdleReason, Prisma } from '../generated/prisma/client';
import type { Db } from './index';

/** What every alert read returns: the employee's name and department (Phase 13). */
export const alertInclude = {
  user: { select: { name: true, jobRole: { select: { departmentId: true } } } },
  ownerAckBy: { select: { name: true } },
  /** Phase 16: a BREAK_REQUEST alert's request and who answered it. */
  breakRequest: {
    select: {
      id: true,
      minutes: true,
      status: true,
      decidedAt: true,
      decidedBy: { select: { name: true } },
    },
  },
} satisfies Prisma.AlertInclude;

export type AlertRow = Prisma.AlertGetPayload<{ include: typeof alertInclude }>;

/** Newest first; the id breaks ties so paging never skips or repeats a row. */
const newestFirst: Prisma.AlertOrderByWithRelationInput[] = [{ at: 'desc' }, { id: 'desc' }];

export function createAlertRepository(db: Db) {
  return {
    create: (data: Prisma.AlertUncheckedCreateInput): Promise<AlertRow> =>
      db.alert.create({ data, include: alertInclude }),

    findById: (id: string): Promise<AlertRow | null> =>
      db.alert.findUnique({ where: { id }, include: alertInclude }),

    /** Keyset page, same rules as progress updates (the cursor must lie inside `scope`). */
    async page(
      scope: Prisma.AlertWhereInput,
      filter: Prisma.AlertWhereInput,
      cursor: string | undefined,
      limit: number,
    ): Promise<{ rows: AlertRow[]; nextCursor: string | null } | null> {
      let after: Prisma.AlertWhereInput = {};
      if (cursor) {
        const from = await db.alert.findFirst({
          where: { AND: [scope, { id: cursor }] },
          select: { id: true, at: true },
        });
        if (!from) return null;
        after = { OR: [{ at: { lt: from.at } }, { at: from.at, id: { lt: from.id } }] };
      }
      const rows = await db.alert.findMany({
        where: { AND: [scope, filter, after] },
        include: alertInclude,
        orderBy: newestFirst,
        take: limit + 1,
      });
      const hasMore = rows.length > limit;
      const pageRows = hasMore ? rows.slice(0, limit) : rows;
      return { rows: pageRows, nextCursor: hasMore ? (pageRows.at(-1)?.id ?? null) : null };
    },

    /** An open security alert of this kind raised since `since` (repeats are folded into it). */
    findOpenSecuritySince: (securityKind: string, since: Date, message?: string) =>
      db.alert.findFirst({
        where: {
          kind: 'SECURITY',
          securityKind,
          ownerAckAt: null,
          at: { gte: since },
          ...(message === undefined ? {} : { message }),
        },
        select: { id: true },
      }),

    /**
     * A TAMPER alert of this kind for this device that a repeat folds into: open and raised
     * since `openSince`, or (when given) raised since `anySince` even if acknowledged.
     */
    findTamperToFold: (deviceId: string, tamperKind: string, openSince: Date, anySince?: Date) =>
      db.alert.findFirst({
        where: {
          kind: 'TAMPER',
          deviceId,
          tamperKind,
          // By when the server received them (a laptop clock can be wrong).
          OR: [
            { ownerAckAt: null, receivedAt: { gte: openSince } },
            ...(anySince ? [{ receivedAt: { gte: anySince } }] : []),
          ],
        },
        select: { id: true },
      }),

    count: (where: Prisma.AlertWhereInput): Promise<number> => db.alert.count({ where }),

    /** `scope`: a sub-admin's departments (Phase 13); empty for the owner. */
    countOpen: (scope: Prisma.AlertWhereInput = {}): Promise<number> =>
      db.alert.count({ where: { AND: [scope, { ownerAckAt: null }] } }),

    /** Sets the ack only once (a second click keeps the first time). Returns rows changed. */
    async ack(
      id: string,
      at: Date,
      byUserId: string,
      scope: Prisma.AlertWhereInput = {},
    ): Promise<number> {
      const { count } = await db.alert.updateMany({
        where: { AND: [scope, { id, ownerAckAt: null }] },
        data: { ownerAckAt: at, ownerAckById: byUserId },
      });
      return count;
    },

    /** Phase 16: closes a break request's alert when it is answered, cancelled or expired. */
    async ackQuietly(id: string, at: Date, byUserId: string | null): Promise<number> {
      const { count } = await db.alert.updateMany({
        where: { id, ownerAckAt: null },
        data: { ownerAckAt: at, ownerAckById: byUserId },
      });
      return count;
    },

    /** The employee dismissed "Are you there?": their own IDLE alert, first time kept. */
    async employeeAck(id: string, userId: string, at: Date): Promise<number> {
      const { count } = await db.alert.updateMany({
        where: { id, userId, kind: 'IDLE', employeeAckAt: null },
        data: { employeeAckAt: at },
      });
      return count;
    },

    async ackAllUpTo(
      upTo: Date,
      at: Date,
      byUserId: string,
      scope: Prisma.AlertWhereInput = {},
    ): Promise<number> {
      const { count } = await db.alert.updateMany({
        where: {
          AND: [
            scope,
            { ownerAckAt: null, receivedAt: { lte: upTo } },
            // A waiting extra-break request needs Approve or Reject (Phase 16).
            { NOT: { breakRequest: { is: { status: 'PENDING' } } } },
          ],
        },
        data: { ownerAckAt: at, ownerAckById: byUserId },
      });
      return count;
    },

    /** Retention: acknowledged alerts that happened before `cutoff`. */
    async deleteAcknowledgedBefore(cutoff: Date): Promise<number> {
      const { count } = await db.alert.deleteMany({
        where: { ownerAckAt: { not: null }, at: { lt: cutoff } },
      });
      return count;
    },

    /** Each user's newest idle alert (live board). */
    latestIdleForUsers: (userIds: string[]) =>
      userIds.length === 0
        ? Promise.resolve([])
        : db.$queryRaw<{ userId: string; at: Date; idleReason: IdleReason }[]>`
            SELECT DISTINCT ON (user_id) user_id AS "userId", at, idle_reason AS "idleReason"
            FROM alerts
            WHERE user_id = ANY(${userIds}::uuid[]) AND kind = 'IDLE'
            ORDER BY user_id, at DESC`,
  };
}
