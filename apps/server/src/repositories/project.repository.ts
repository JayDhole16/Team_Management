import type { Prisma } from '../generated/prisma/client';
import type { WorkViewer } from '../lib/viewer';
import type { Db } from './index';

/** Every project read carries its sub-admin's name (Phase 14). */
export const projectInclude = {
  manager: { select: { name: true } },
} satisfies Prisma.ProjectInclude;

export type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

/** Phase 14: the owner sees every project, a sub-admin the projects they run. */
export function projectScopeWhere(viewer: WorkViewer): Prisma.ProjectWhereInput {
  return viewer.kind === 'owner' ? {} : { managerId: viewer.userId };
}

export function createProjectRepository(db: Db) {
  return {
    create: (data: Prisma.ProjectUncheckedCreateInput): Promise<ProjectRow> =>
      db.project.create({ data, include: projectInclude }),

    findById: (id: string): Promise<ProjectRow | null> =>
      db.project.findUnique({ where: { id }, include: projectInclude }),

    /** The project, only when it is inside this `where` (a viewer's scope). */
    findIn: (id: string, scope: Prisma.ProjectWhereInput): Promise<ProjectRow | null> =>
      db.project.findFirst({ where: { AND: [{ id }, scope] }, include: projectInclude }),

    update: (id: string, data: Prisma.ProjectUncheckedUpdateInput): Promise<ProjectRow> =>
      db.project.update({ where: { id }, data, include: projectInclude }),

    /** Newest first. */
    list: (scope: Prisma.ProjectWhereInput = {}): Promise<ProjectRow[]> =>
      db.project.findMany({
        where: scope,
        include: projectInclude,
        orderBy: { createdAt: 'desc' },
      }),

    /** Phase 14: a removed employee runs no project any more. Returns how many changed. */
    async clearManagerOf(userId: string): Promise<number> {
      const { count } = await db.project.updateMany({
        where: { managerId: userId },
        data: { managerId: null },
      });
      return count;
    },
  };
}
