import type { Db } from './index';

/** The one stored image per employee (PRD Q13). Bytes are AES-256-GCM encrypted by the service. */
export function createProfilePhotoRepository(db: Db) {
  return {
    find: (userId: string) => db.profilePhoto.findUnique({ where: { userId } }),

    /** A re-scan replaces the previous photo. */
    put: (userId: string, photo: Uint8Array<ArrayBuffer>, at: Date) =>
      db.profilePhoto.upsert({
        where: { userId },
        create: { userId, photo, createdAt: at },
        update: { photo, createdAt: at },
      }),

    async remove(userId: string): Promise<boolean> {
      const { count } = await db.profilePhoto.deleteMany({ where: { userId } });
      return count > 0;
    },
  };
}
