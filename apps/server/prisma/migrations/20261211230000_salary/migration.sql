-- Phase 17: salary slips and freelancer statements.
-- CreateEnum
CREATE TYPE "PaySlipKind" AS ENUM ('SALARY', 'STATEMENT');

-- CreateEnum
CREATE TYPE "PaySlipStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "PayLineKind" AS ENUM ('BONUS', 'DEDUCTION');

-- CreateTable
CREATE TABLE "salaries" (
    "user_id" UUID NOT NULL,
    "monthly_rupees" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" UUID NOT NULL,

    CONSTRAINT "salaries_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "pay_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "km_rate_paise" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "pay_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_months" (
    "month" TEXT NOT NULL,
    "drafted_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),

    CONSTRAINT "pay_months_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "pay_slips" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "kind" "PaySlipKind" NOT NULL,
    "status" "PaySlipStatus" NOT NULL DEFAULT 'DRAFT',
    "details" JSONB NOT NULL,
    "total_rupees" INTEGER NOT NULL,
    "calculated_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "first_published_at" TIMESTAMP(3),
    "reopened_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_slips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_slip_lines" (
    "id" UUID NOT NULL,
    "slip_id" UUID NOT NULL,
    "kind" "PayLineKind" NOT NULL,
    "label" TEXT NOT NULL,
    "amount_rupees" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_slip_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pay_slips_month_idx" ON "pay_slips"("month");

-- CreateIndex
CREATE UNIQUE INDEX "pay_slips_user_id_month_key" ON "pay_slips"("user_id", "month");

-- CreateIndex
CREATE INDEX "pay_slip_lines_slip_id_idx" ON "pay_slip_lines"("slip_id");

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salaries" ADD CONSTRAINT "salaries_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_settings" ADD CONSTRAINT "pay_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_slips" ADD CONSTRAINT "pay_slips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_slip_lines" ADD CONSTRAINT "pay_slip_lines_slip_id_fkey" FOREIGN KEY ("slip_id") REFERENCES "pay_slips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_slip_lines" ADD CONSTRAINT "pay_slip_lines_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One settings row only.
ALTER TABLE "pay_settings" ADD CONSTRAINT "pay_settings_single_row" CHECK ("id" = 1);
ALTER TABLE "pay_slips" ADD CONSTRAINT "pay_slips_total_not_negative" CHECK ("total_rupees" >= 0);
