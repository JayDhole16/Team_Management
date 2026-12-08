-- CreateEnum
CREATE TYPE "RestrictionMode" AS ENUM ('OFF', 'LEARN', 'ENFORCE');

-- CreateEnum
CREATE TYPE "AllowlistKind" AS ENUM ('APP', 'DOMAIN');

-- AlterEnum
ALTER TYPE "AlertKind" ADD VALUE 'TAMPER';

-- AlterTable
ALTER TABLE "alerts" ADD COLUMN     "device_id" UUID,
ADD COLUMN     "tamper_kind" TEXT;

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "company_setup" BOOLEAN,
ADD COLUMN     "restriction_reported_at" TIMESTAMP(3),
ADD COLUMN     "restriction_state" TEXT;

-- CreateTable
CREATE TABLE "restriction_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "mode" "RestrictionMode" NOT NULL DEFAULT 'LEARN',
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "restriction_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allowlist_entries" (
    "id" UUID NOT NULL,
    "kind" "AllowlistKind" NOT NULL,
    "value" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "allowlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blocked_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "kind" "AllowlistKind" NOT NULL,
    "value" TEXT NOT NULL,
    "label" TEXT,
    "day" DATE NOT NULL,
    "blocked" BOOLEAN NOT NULL,
    "count" INTEGER NOT NULL,
    "first_at" TIMESTAMP(3) NOT NULL,
    "last_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blocked_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tamper_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "local_id" UUID,
    "kind" TEXT NOT NULL,
    "detail" TEXT,
    "at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tamper_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "allowlist_entries_kind_value_key" ON "allowlist_entries"("kind", "value");

-- CreateIndex
CREATE INDEX "blocked_attempts_day_idx" ON "blocked_attempts"("day");

-- CreateIndex
CREATE INDEX "blocked_attempts_user_id_day_idx" ON "blocked_attempts"("user_id", "day");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_attempts_device_id_kind_value_day_blocked_key" ON "blocked_attempts"("device_id", "kind", "value", "day", "blocked");

-- CreateIndex
CREATE INDEX "tamper_events_user_id_at_idx" ON "tamper_events"("user_id", "at");

-- CreateIndex
CREATE INDEX "tamper_events_at_idx" ON "tamper_events"("at");

-- CreateIndex
CREATE UNIQUE INDEX "tamper_events_device_id_local_id_key" ON "tamper_events"("device_id", "local_id");

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restriction_settings" ADD CONSTRAINT "restriction_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocked_attempts" ADD CONSTRAINT "blocked_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blocked_attempts" ADD CONSTRAINT "blocked_attempts_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tamper_events" ADD CONSTRAINT "tamper_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tamper_events" ADD CONSTRAINT "tamper_events_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restricted-mode settings are a single row (Prisma does not model check constraints).
ALTER TABLE "restriction_settings" ADD CONSTRAINT "restriction_settings_single_row" CHECK ("id" = 1);
