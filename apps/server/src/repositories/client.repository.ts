import type { Prisma, ProjectRequestStatus } from '../generated/prisma/client';
import type { Db } from './index';

const requestInclude = {
  client: { select: { id: true, name: true, companyName: true } },
} satisfies Prisma.ProjectRequestInclude;
export type ProjectRequestRow = Prisma.ProjectRequestGetPayload<{ include: typeof requestInclude }>;

const clientSelect = {
  id: true,
  name: true,
  companyName: true,
  email: true,
  phone: true,
  status: true,
  joiningDate: true,
  projectRequests: { select: { status: true } },
} satisfies Prisma.UserSelect;
export type ClientRow = Prisma.UserGetPayload<{ select: typeof clientSelect }>;

/** Phase 19: client accounts and their project requests. Request text is never logged. */
export function createClientRepository(db: Db) {
  return {
    /** Every client, active first, then by name. */
    listClients: (): Promise<ClientRow[]> =>
      db.user.findMany({
        where: { role: 'CLIENT' },
        select: clientSelect,
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
      }),

    findClient: (id: string): Promise<ClientRow | null> =>
      db.user.findFirst({ where: { id, role: 'CLIENT' }, select: clientSelect }),

    createRequest: (data: {
      clientId: string;
      title: string;
      description: string;
      createdAt: Date;
    }): Promise<ProjectRequestRow> => db.projectRequest.create({ data, include: requestInclude }),

    findRequest: (id: string): Promise<ProjectRequestRow | null> =>
      db.projectRequest.findUnique({ where: { id }, include: requestInclude }),

    /** A client's own requests, newest first. */
    listForClient: (clientId: string): Promise<ProjectRequestRow[]> =>
      db.projectRequest.findMany({
        where: { clientId },
        include: requestInclude,
        orderBy: { createdAt: 'desc' },
      }),

    /** The owner's list: waiting ones first, then newest first. */
    listForOwner: (filter: {
      status?: ProjectRequestStatus;
      clientId?: string;
    }): Promise<ProjectRequestRow[]> =>
      db.projectRequest.findMany({
        where: filter,
        include: requestInclude,
        // Enum order: PENDING, ACCEPTED, DECLINED.
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      }),

    countPending: (clientId?: string): Promise<number> =>
      db.projectRequest.count({
        where: {
          status: 'PENDING',
          // Only requests of clients who can still log in count for the owner's badge.
          ...(clientId ? { clientId } : { client: { status: 'ACTIVE' } }),
        },
      }),

    /**
     * PENDING -> ACCEPTED or DECLINED in one conditional UPDATE, so two clicks (or two tabs)
     * decide once. Returns the number of rows changed (0 or 1).
     */
    async decide(
      id: string,
      data:
        | { status: 'ACCEPTED'; projectId: string; decidedById: string; decidedAt: Date }
        | {
            status: 'DECLINED';
            declineReason: string | null;
            decidedById: string;
            decidedAt: Date;
          },
    ): Promise<number> {
      const { count } = await db.projectRequest.updateMany({
        where: { id, status: 'PENDING' },
        data,
      });
      return count;
    },

    /** Holds the client's row until the transaction ends (the pending limit is checked under it). */
    async lockClient(id: string): Promise<void> {
      await db.$executeRaw`SELECT 1 FROM users WHERE id = ${id}::uuid FOR UPDATE`;
    },
  };
}
