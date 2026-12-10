-- Phase 16 follow-up (2026-12-11): quitting, signing out or the agent going silent starts a break.

-- CreateEnum
CREATE TYPE "AwayReason" AS ENUM ('QUIT', 'SIGN_OUT', 'AGENT_SILENT');

-- AlterEnum
ALTER TYPE "BreakKind" ADD VALUE 'AWAY';

-- AlterTable
ALTER TABLE "work_breaks" ADD COLUMN     "away_reason" "AwayReason",
ADD COLUMN     "overrun_alert_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "work_breaks_overrun_alert_id_key" ON "work_breaks"("overrun_alert_id");

-- AddForeignKey
ALTER TABLE "work_breaks" ADD CONSTRAINT "work_breaks_overrun_alert_id_fkey" FOREIGN KEY ("overrun_alert_id") REFERENCES "alerts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
