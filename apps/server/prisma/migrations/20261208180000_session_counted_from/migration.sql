-- Work time counts only while the desktop agent runs (decided 2026-12-08): a session's time
-- starts at counted_from (null: the agent has not run in it yet, nothing counted).
-- AlterTable
ALTER TABLE "work_sessions" ADD COLUMN     "counted_from" TIMESTAMP(3);

-- Sessions from before this change keep the time they had: counted from their start.
UPDATE "work_sessions" SET "counted_from" = "started_at";
