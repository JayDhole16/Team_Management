-- Phase 10b: restricted mode on employees' own laptops (Windows and Macs without the company
-- setup), during work sessions only. Starts Off for everyone.

-- AlterEnum
ALTER TYPE "AllowlistKind" ADD VALUE 'WIN_APP';

-- AlterTable
ALTER TABLE "allowlist_entries" ADD COLUMN     "publisher" TEXT;

-- AlterTable
ALTER TABLE "blocked_attempts" ADD COLUMN     "publisher" TEXT;

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "restriction_scope" TEXT;

-- AlterTable
ALTER TABLE "restriction_settings" ADD COLUMN     "own_mode" "RestrictionMode" NOT NULL DEFAULT 'OFF',
ADD COLUMN     "windows_defaults_added" BOOLEAN NOT NULL DEFAULT false;
