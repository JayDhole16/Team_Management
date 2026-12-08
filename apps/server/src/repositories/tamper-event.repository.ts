import type { Db } from './index';

export function createTamperEventRepository(db: Db) {
  return {
    /** Returns false when this agent event (same device and local id) was stored before. */
    async createIfNew(data: {
      userId: string;
      deviceId: string;
      localId: string | null;
      kind: string;
      detail: string | null;
      at: Date;
      receivedAt: Date;
    }): Promise<boolean> {
      const { count } = await db.tamperEvent.createMany({ data: [data], skipDuplicates: true });
      return count === 1;
    },

    /** The newest events of these devices (Employee page, "Device info"). */
    recentForDevices: (deviceIds: string[], limit: number) =>
      deviceIds.length === 0
        ? Promise.resolve([])
        : db.tamperEvent.findMany({
            where: { deviceId: { in: deviceIds } },
            orderBy: [{ at: 'desc' }, { id: 'desc' }],
            take: limit,
          }),

    async deleteBefore(cutoff: Date): Promise<number> {
      const { count } = await db.tamperEvent.deleteMany({ where: { at: { lt: cutoff } } });
      return count;
    },
  };
}
