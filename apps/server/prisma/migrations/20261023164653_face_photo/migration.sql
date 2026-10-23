-- AlterTable
ALTER TABLE "users" ADD COLUMN     "profile_photo_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "profile_photos" (
    "user_id" UUID NOT NULL,
    "photo" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profile_photos_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "profile_photos" ADD CONSTRAINT "profile_photos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
