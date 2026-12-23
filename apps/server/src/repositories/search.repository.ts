import type { Db } from './index';

const like = (q: string) => ({ contains: q, mode: 'insensitive' as const });

/** The owner's top-bar search (2026-12-23): name, email, company and title matches. */
export function createSearchRepository(db: Db) {
  return {
    members: (q: string, take: number) =>
      db.user.findMany({
        where: { role: 'EMPLOYEE', OR: [{ name: like(q) }, { email: like(q) }] },
        select: { id: true, name: true, email: true, status: true },
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
        take,
      }),

    /** Clients whose personal data was erased on request are never found. */
    clients: (q: string, take: number) =>
      db.user.findMany({
        where: {
          role: 'CLIENT',
          erasedAt: null,
          OR: [{ name: like(q) }, { email: like(q) }, { companyName: like(q) }],
        },
        select: { id: true, name: true, companyName: true },
        orderBy: { name: 'asc' },
        take,
      }),

    projects: (q: string, take: number) =>
      db.project.findMany({
        where: { title: like(q) },
        select: { id: true, title: true },
        orderBy: { createdAt: 'desc' },
        take,
      }),

    tasks: (q: string, take: number) =>
      db.task.findMany({
        where: { title: like(q) },
        select: { id: true, title: true, status: true, projectId: true },
        orderBy: { createdAt: 'desc' },
        take,
      }),
  };
}
