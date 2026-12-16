import type { Db } from './index';

/** What a chat row brings for the lists: the people's names, the project title, the last message. */
const chatInclude = {
  userA: { select: { id: true, name: true, status: true } },
  userB: { select: { id: true, name: true, status: true } },
  project: { select: { id: true, title: true } },
  messages: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: { body: true, senderId: true, createdAt: true },
  },
};

/** What the chat rules need to know about a person. */
const personSelect = {
  id: true,
  name: true,
  companyName: true,
  role: true,
  status: true,
  jobRole: {
    select: {
      label: true,
      departmentId: true,
      department: { select: { archivedAt: true } },
    },
  },
  managedDepartments: {
    where: { department: { archivedAt: null } },
    select: { departmentId: true },
  },
} as const;

/**
 * A project's sub-admin counts as a member only while they still have access to a department:
 * `projects.manager_id` stays when the owner takes their last department away (it is cleared only
 * on Remove), but their project chats must not.
 */
const activeManager = { managedDepartments: { some: { department: { archivedAt: null } } } };

/** Phase 18: chats, messages and read marks. Message text is never logged. */
export function createChatRepository(db: Db) {
  return {
    findById: (id: string) => db.chat.findUnique({ where: { id }, include: chatInclude }),

    /** The one chat of two people (`userAId` < `userBId`). */
    findDirect: (userAId: string, userBId: string) =>
      db.chat.findUnique({
        where: { userAId_userBId: { userAId, userBId } },
        include: chatInclude,
      }),

    findForProject: (projectId: string) =>
      db.chat.findUnique({ where: { projectId }, include: chatInclude }),

    createDirect: (userAId: string, userBId: string, now: Date) =>
      db.chat.create({
        data: { kind: 'DIRECT', userAId, userBId, createdAt: now },
        include: chatInclude,
      }),

    createForProject: (projectId: string, now: Date) =>
      db.chat.create({
        data: { kind: 'PROJECT', projectId, createdAt: now },
        include: chatInclude,
      }),

    /** One person's one-to-one chats and the groups of the given projects, newest first. */
    listFor: (userId: string, projectIds: string[]) =>
      db.chat.findMany({
        where: {
          OR: [{ userAId: userId }, { userBId: userId }, { projectId: { in: projectIds } }],
        },
        include: chatInclude,
        orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      }),

    /** The owner's "All chats": every chat with at least one message, newest first. */
    listAllWithMessages: () =>
      db.chat.findMany({
        where: { lastMessageAt: { not: null } },
        include: chatInclude,
        orderBy: { lastMessageAt: 'desc' },
      }),

    /** A message of this chat used as a paging cursor (null when it is not in this chat). */
    messageCursor: (chatId: string, id: string) =>
      db.chatMessage.findFirst({ where: { id, chatId }, select: { id: true, createdAt: true } }),

    /** Newest first, `limit` of them, older than the `before` message (or the newest). */
    listMessages: (chatId: string, before: { id: string; createdAt: Date } | null, limit: number) =>
      db.chatMessage.findMany({
        where: {
          chatId,
          ...(before
            ? {
                OR: [
                  { createdAt: { lt: before.createdAt } },
                  { createdAt: before.createdAt, id: { lt: before.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: {
          id: true,
          senderId: true,
          body: true,
          createdAt: true,
          sender: { select: { name: true } },
        },
      }),

    createMessage: (data: { chatId: string; senderId: string; body: string; createdAt: Date }) =>
      db.chatMessage.create({ data, select: { id: true, createdAt: true } }),

    /**
     * 2026-12-16: deletes a chat with all its messages and read marks (no cascade in the schema,
     * so in this order). Returns how many messages went. Use inside a transaction.
     */
    deleteChat: async (chatId: string): Promise<number> => {
      const { count } = await db.chatMessage.deleteMany({ where: { chatId } });
      await db.chatRead.deleteMany({ where: { chatId } });
      await db.chat.deleteMany({ where: { id: chatId } });
      return count;
    },

    /** The one-to-one chats a user is in (erasing a client deletes them). */
    directChatIdsOf: async (userId: string): Promise<string[]> =>
      (
        await db.chat.findMany({
          where: { kind: 'DIRECT', OR: [{ userAId: userId }, { userBId: userId }] },
          select: { id: true },
        })
      ).map((c) => c.id),

    touch: (chatId: string, at: Date) =>
      db.chat.update({ where: { id: chatId }, data: { lastMessageAt: at } }),

    markRead: (chatId: string, userId: string, at: Date) =>
      db.chatRead.upsert({
        where: { chatId_userId: { chatId, userId } },
        create: { chatId, userId, lastReadAt: at },
        update: { lastReadAt: at },
      }),

    /** Messages from others after the person's read mark, per chat (chats with none are left out). */
    unreadCounts: async (userId: string, chatIds: string[]): Promise<Map<string, number>> => {
      if (chatIds.length === 0) return new Map();
      const rows = await db.$queryRaw<{ chatId: string; count: bigint }[]>`
        SELECT m.chat_id AS "chatId", count(*) AS count
        FROM chat_messages m
        LEFT JOIN chat_reads r ON r.chat_id = m.chat_id AND r.user_id = ${userId}::uuid
        WHERE m.chat_id = ANY(${chatIds}::uuid[])
          AND m.sender_id <> ${userId}::uuid
          AND (r.last_read_at IS NULL OR m.created_at > r.last_read_at)
        GROUP BY m.chat_id`;
      return new Map(rows.map((r) => [r.chatId, Number(r.count)]));
    },

    /**
     * Everyone the chat rules need to know about: active people, plus the given ones whatever
     * their status. Department from the job role (not archived); a sub-admin's departments.
     */
    people: (alsoIds: string[] = []) =>
      db.user.findMany({
        where: { OR: [{ status: 'ACTIVE' }, { id: { in: alsoIds } }] },
        select: personSelect,
        orderBy: { name: 'asc' },
      }),

    /** The same as `people`, for these people only (whatever their status). */
    peopleByIds: (ids: string[]) =>
      db.user.findMany({ where: { id: { in: ids } }, select: personSelect }),

    /** The projects a person is in: a task of theirs is in it, or they run it (sub-admin). */
    projectIdsOf: async (userId: string): Promise<string[]> => {
      const [tasks, managed] = await Promise.all([
        db.task.findMany({
          where: { assigneeId: userId, projectId: { not: null } },
          select: { projectId: true },
          distinct: ['projectId'],
        }),
        db.project.findMany({
          where: { managerId: userId, manager: activeManager },
          select: { id: true },
        }),
      ]);
      const ids = new Set<string>(managed.map((p) => p.id));
      for (const t of tasks) if (t.projectId) ids.add(t.projectId);
      return [...ids];
    },

    /** The members of these projects besides the owner: their assignees and sub-admins. */
    projectMemberIds: async (projectIds: string[]): Promise<string[]> => {
      if (projectIds.length === 0) return [];
      const [tasks, projects] = await Promise.all([
        db.task.findMany({
          where: { projectId: { in: projectIds }, assigneeId: { not: null } },
          select: { assigneeId: true },
          distinct: ['assigneeId'],
        }),
        db.project.findMany({
          where: { id: { in: projectIds }, managerId: { not: null }, manager: activeManager },
          select: { managerId: true },
        }),
      ]);
      const ids = new Set<string>();
      for (const t of tasks) if (t.assigneeId) ids.add(t.assigneeId);
      for (const p of projects) if (p.managerId) ids.add(p.managerId);
      return [...ids];
    },

    projectTitles: (projectIds: string[]) =>
      db.project.findMany({
        where: { id: { in: projectIds } },
        select: { id: true, title: true },
        orderBy: { title: 'asc' },
      }),

    allProjectTitles: () =>
      db.project.findMany({ select: { id: true, title: true }, orderBy: { title: 'asc' } }),
  };
}

export type ChatRow = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createChatRepository>['findById']>>
>;
export type ChatPersonRow = Awaited<
  ReturnType<ReturnType<typeof createChatRepository>['people']>
>[number];
