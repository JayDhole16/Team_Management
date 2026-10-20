-- Phase 8: desktop agent device tokens. The devices table has had no rows before this
-- phase (nothing wrote to it), so install_id can be NOT NULL without a default.

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "install_id" UUID NOT NULL,
ADD COLUMN     "os_version" TEXT,
ADD COLUMN     "revoked_at" TIMESTAMP(3),
ADD COLUMN     "token_hash" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "sessions_valid_after" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "devices_token_hash_key" ON "devices"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "devices_user_id_install_id_key" ON "devices"("user_id", "install_id");

