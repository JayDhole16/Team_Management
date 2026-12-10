-- Phase 15: work types (Office, Field, Freelancer), field workers' location points (kept 13
-- months, owner-only), freelancers' task time entries and task prices.
-- CreateEnum
CREATE TYPE "WorkType" AS ENUM ('OFFICE', 'FIELD', 'FREELANCER');

-- CreateEnum
CREATE TYPE "FieldPointKind" AS ENUM ('START', 'CHECK_IN', 'END');

-- CreateEnum
CREATE TYPE "FieldLocationStatus" AS ENUM ('OK', 'DENIED', 'UNAVAILABLE', 'TIMEOUT', 'NOT_SENT');

-- AlterTable
ALTER TABLE "access_codes" ADD COLUMN     "work_type" "WorkType";

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "price" INTEGER;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "work_type" "WorkType" NOT NULL DEFAULT 'OFFICE';

-- CreateTable
CREATE TABLE "field_points" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "session_id" UUID,
    "kind" "FieldPointKind" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "day" DATE NOT NULL,
    "location_status" "FieldLocationStatus" NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "accuracy_m" DOUBLE PRECISION,
    "place_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_time_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_time_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "field_points_user_id_day_idx" ON "field_points"("user_id", "day");

-- CreateIndex
CREATE INDEX "field_points_at_idx" ON "field_points"("at");

-- CreateIndex
CREATE INDEX "task_time_entries_task_id_idx" ON "task_time_entries"("task_id");

-- CreateIndex
CREATE INDEX "task_time_entries_session_id_idx" ON "task_time_entries"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "task_time_entries_one_open_per_user" ON "task_time_entries"("user_id") WHERE (ended_at IS NULL);

-- AddForeignKey
ALTER TABLE "field_points" ADD CONSTRAINT "field_points_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_points" ADD CONSTRAINT "field_points_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_time_entries" ADD CONSTRAINT "task_time_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_time_entries" ADD CONSTRAINT "task_time_entries_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_time_entries" ADD CONSTRAINT "task_time_entries_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "work_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
