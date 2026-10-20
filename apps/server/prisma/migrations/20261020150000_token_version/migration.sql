-- Phase 8 review: an integer sign-in version replaces sessions_valid_after (second-granular
-- timestamps let tokens issued during a password reset survive it).

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "token_version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "token_version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "users" DROP COLUMN "sessions_valid_after",
ADD COLUMN     "token_version" INTEGER NOT NULL DEFAULT 0;

