-- CreateEnum
CREATE TYPE "BreakKind" AS ENUM ('LUNCH', 'TEA', 'EXTRA', 'UNSPECIFIED');

-- CreateEnum
CREATE TYPE "BreakRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'USED');

-- AlterEnum
ALTER TYPE "AlertKind" ADD VALUE 'WORKDAY';

-- AlterTable
ALTER TABLE "alerts" ADD COLUMN     "workday_kind" TEXT,
ADD COLUMN     "workday_minutes" INTEGER;

-- CreateTable
CREATE TABLE "work_breaks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "kind" "BreakKind" NOT NULL,
    "planned_min" INTEGER,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "reminded_at" TIMESTAMP(3),
    "overrun_alerted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_breaks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "break_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "status" "BreakRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),
    "decided_by" UUID,
    "closed_at" TIMESTAMP(3),
    "alert_id" UUID,
    "break_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "break_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_day_marks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "eight_hours_at" TIMESTAMP(3),
    "over_nine_at" TIMESTAMP(3),
    "short_alerted_at" TIMESTAMP(3),

    CONSTRAINT "work_day_marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paid_leaves" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paid_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_breaks_user_id_day_idx" ON "work_breaks"("user_id", "day");

-- CreateIndex
CREATE INDEX "work_breaks_ended_at_started_at_idx" ON "work_breaks"("ended_at", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "work_breaks_one_open_per_user" ON "work_breaks"("user_id") WHERE (ended_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "break_requests_alert_id_key" ON "break_requests"("alert_id");

-- CreateIndex
CREATE UNIQUE INDEX "break_requests_break_id_key" ON "break_requests"("break_id");

-- CreateIndex
CREATE INDEX "break_requests_user_id_day_idx" ON "break_requests"("user_id", "day");

-- CreateIndex
CREATE INDEX "break_requests_status_day_idx" ON "break_requests"("status", "day");

-- CreateIndex
CREATE UNIQUE INDEX "break_requests_one_open_per_user" ON "break_requests"("user_id") WHERE (status IN ('PENDING', 'APPROVED'));

-- CreateIndex
CREATE INDEX "work_day_marks_day_idx" ON "work_day_marks"("day");

-- CreateIndex
CREATE UNIQUE INDEX "work_day_marks_user_id_day_key" ON "work_day_marks"("user_id", "day");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_day_key" ON "holidays"("day");

-- CreateIndex
CREATE INDEX "paid_leaves_day_idx" ON "paid_leaves"("day");

-- CreateIndex
CREATE UNIQUE INDEX "paid_leaves_user_id_day_key" ON "paid_leaves"("user_id", "day");

-- AddForeignKey
ALTER TABLE "work_breaks" ADD CONSTRAINT "work_breaks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_requests" ADD CONSTRAINT "break_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_requests" ADD CONSTRAINT "break_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_requests" ADD CONSTRAINT "break_requests_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "break_requests" ADD CONSTRAINT "break_requests_break_id_fkey" FOREIGN KEY ("break_id") REFERENCES "work_breaks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_day_marks" ADD CONSTRAINT "work_day_marks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paid_leaves" ADD CONSTRAINT "paid_leaves_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paid_leaves" ADD CONSTRAINT "paid_leaves_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
