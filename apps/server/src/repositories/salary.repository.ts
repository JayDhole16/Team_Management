import type { PayLineKind, PaySlipKind, Prisma } from '../generated/prisma/client';
import type { Db } from './index';

/** Phase 17: salaries, pay settings, the automatic month steps, slips and their lines. */

const slipInclude = {
  user: {
    select: { id: true, name: true, workType: true, jobRole: { select: { label: true } } },
  },
  lines: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.PaySlipInclude;
export type PaySlipRow = Prisma.PaySlipGetPayload<{ include: typeof slipInclude }>;

export function createSalaryRepository(db: Db) {
  return {
    upsert: (userId: string, monthlyRupees: number, updatedById: string) =>
      db.salary.upsert({
        where: { userId },
        create: { userId, monthlyRupees, updatedById },
        update: { monthlyRupees, updatedById },
      }),

    remove: (userId: string) => db.salary.deleteMany({ where: { userId } }),

    /** Employees (role EMPLOYEE) who joined by `lastDay` and were not removed before `removedFrom`. */
    listEmployedBetween: (lastDay: Date, removedFrom: Date) =>
      db.user.findMany({
        where: {
          role: 'EMPLOYEE',
          joiningDate: { lte: lastDay },
          OR: [{ status: 'ACTIVE' }, { deactivatedAt: { gte: removedFrom } }],
        },
        include: { salary: true, jobRole: { select: { label: true } } },
        orderBy: { name: 'asc' },
      }),

    /** A freelancer's statement: their tasks completed in [start, end), oldest first. */
    completedTasks: (userId: string, start: Date, end: Date) =>
      db.task.findMany({
        where: { assigneeId: userId, status: 'COMPLETED', completedAt: { gte: start, lt: end } },
        select: { id: true, title: true, completedAt: true, price: true },
        orderBy: { completedAt: 'asc' },
      }),

    findEmployee: (userId: string) =>
      db.user.findUnique({
        where: { id: userId },
        include: { salary: true, jobRole: { select: { label: true } } },
      }),
  };
}

export function createPaySettingsRepository(db: Db) {
  return {
    get: () => db.paySettings.findUnique({ where: { id: 1 } }),

    set: (kmRatePaise: number, updatedById: string) =>
      db.paySettings.upsert({
        where: { id: 1 },
        create: { id: 1, kmRatePaise, updatedById },
        update: { kmRatePaise, updatedById },
      }),
  };
}

export function createPayMonthRepository(db: Db) {
  return {
    find: (month: string) => db.payMonth.findUnique({ where: { month } }),

    /** Marks a step done; true only for the call that did it (a second run gets false). */
    async claim(month: string, step: 'draftedAt' | 'publishedAt', at: Date): Promise<boolean> {
      await db.payMonth.upsert({ where: { month }, create: { month }, update: {} });
      const { count } = await db.payMonth.updateMany({
        where: { month, [step]: null },
        data: { [step]: at },
      });
      return count === 1;
    },
  };
}

export function createPaySlipRepository(db: Db) {
  return {
    findById: (id: string): Promise<PaySlipRow | null> =>
      db.paySlip.findUnique({ where: { id }, include: slipInclude }),

    findFor: (userId: string, month: string) =>
      db.paySlip.findUnique({ where: { userId_month: { userId, month } } }),

    /** Locks the slip row until the transaction ends (lines and status change one at a time). */
    async lock(id: string): Promise<void> {
      await db.$executeRaw`SELECT 1 FROM pay_slips WHERE id = ${id}::uuid FOR UPDATE`;
    },

    listForMonth: (month: string): Promise<PaySlipRow[]> =>
      db.paySlip.findMany({
        where: { month },
        include: slipInclude,
        orderBy: [{ user: { name: 'asc' } }],
      }),

    listForUser: (userId: string): Promise<PaySlipRow[]> =>
      db.paySlip.findMany({ where: { userId }, include: slipInclude, orderBy: { month: 'desc' } }),

    /** An employee's own: published, or published before and now being corrected. */
    listVisibleToEmployee: (userId: string) =>
      db.paySlip.findMany({
        where: { userId, OR: [{ status: 'PUBLISHED' }, { firstPublishedAt: { not: null } }] },
        orderBy: { month: 'desc' },
      }),

    create: (data: {
      userId: string;
      month: string;
      kind: PaySlipKind;
      details: Prisma.InputJsonObject;
      totalRupees: number;
      calculatedAt: Date;
    }) => db.paySlip.create({ data }),

    /** Only while it is a draft; null when it is not (published meanwhile). */
    async updateDraft(
      id: string,
      data: {
        kind?: PaySlipKind;
        details?: Prisma.InputJsonObject;
        totalRupees: number;
        calculatedAt?: Date;
      },
    ): Promise<boolean> {
      const { count } = await db.paySlip.updateMany({ where: { id, status: 'DRAFT' }, data });
      return count === 1;
    },

    async publish(id: string, at: Date): Promise<boolean> {
      const row = await db.paySlip.findUnique({ where: { id } });
      if (!row || row.status !== 'DRAFT') return false;
      const { count } = await db.paySlip.updateMany({
        where: { id, status: 'DRAFT' },
        data: {
          status: 'PUBLISHED',
          publishedAt: at,
          firstPublishedAt: row.firstPublishedAt ?? at,
        },
      });
      return count === 1;
    },

    async unlock(id: string, at: Date): Promise<boolean> {
      const { count } = await db.paySlip.updateMany({
        where: { id, status: 'PUBLISHED' },
        data: { status: 'DRAFT', reopenedAt: at },
      });
      return count === 1;
    },

    listDrafts: (month: string) =>
      db.paySlip.findMany({
        where: { month, status: 'DRAFT' },
        select: { id: true, userId: true, user: { select: { name: true } } },
      }),

    /** Drafts never published: the 12th and "Publish all" leave slips being corrected alone. */
    listNewDrafts: (month: string) =>
      db.paySlip.findMany({
        where: { month, status: 'DRAFT', firstPublishedAt: null },
        select: { id: true, userId: true },
      }),

    deleteDraft: async (id: string) =>
      (await db.paySlip.deleteMany({ where: { id, status: 'DRAFT' } })).count === 1,

    addLine: (data: {
      slipId: string;
      kind: PayLineKind;
      label: string;
      amountRupees: number;
      createdById: string;
    }) => db.paySlipLine.create({ data }),

    removeLine: (lineId: string) => db.paySlipLine.delete({ where: { id: lineId } }),

    linesOf: (slipId: string) =>
      db.paySlipLine.findMany({ where: { slipId }, orderBy: { createdAt: 'asc' } }),
  };
}
