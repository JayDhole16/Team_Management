import type { Db } from './index';

const sessionSpan = { select: { startedAt: true, endedAt: true, countedFrom: true } } as const;

/** Phase 15: freelancers' "Working on" entries (one open per user, enforced by the database). */
export function createTaskTimeRepository(db: Db) {
  /**
   * Ends the matching open entries at `at`, but never after their session ended (a break or End
   * day ended the time already, so the stored end is the true one) nor before their own start.
   */
  async function closeOpen(where: { userId: string } | { taskId: string }, at: Date) {
    const open = await db.taskTimeEntry.findMany({
      where: { ...where, endedAt: null },
      select: { id: true, startedAt: true, session: { select: { endedAt: true } } },
    });
    let count = 0;
    for (const entry of open) {
      const sessionEnd = entry.session.endedAt;
      let end = sessionEnd && sessionEnd < at ? sessionEnd : at;
      if (end < entry.startedAt) end = entry.startedAt;
      const result = await db.taskTimeEntry.updateMany({
        where: { id: entry.id, endedAt: null },
        data: { endedAt: end },
      });
      count += result.count;
    }
    return count;
  }

  return {
    /** The open entry, with its task and session. */
    findOpen: (userId: string) =>
      db.taskTimeEntry.findFirst({
        where: { userId, endedAt: null },
        include: { task: { select: { title: true } }, session: sessionSpan },
      }),

    create: (data: { userId: string; taskId: string; sessionId: string; startedAt: Date }) =>
      db.taskTimeEntry.create({ data }),

    /** Ends the user's open entry, if any. */
    closeOpenForUser: (userId: string, at: Date) => closeOpen({ userId }, at),

    /** Ends any open entry on this task (completed, blocked or sent to someone else). */
    closeOpenForTask: (taskId: string, at: Date) => closeOpen({ taskId }, at),

    /**
     * Every entry of these tasks with its session's span (for services/hours.ts); with `userId`
     * only that person's (a task moved on keeps the earlier assignee's time to themselves).
     */
    listForTasks: (taskIds: readonly string[], userId?: string) =>
      taskIds.length === 0
        ? Promise.resolve([])
        : db.taskTimeEntry.findMany({
            where: { taskId: { in: [...taskIds] }, ...(userId ? { userId } : {}) },
            select: { taskId: true, startedAt: true, endedAt: true, session: sessionSpan },
          }),
  };
}
