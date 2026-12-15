-- 2026-12-15 client change: full time / part time per employee (own hours a day and own
-- number of Lunch and Tea breaks), salary entered with the invite, and the target hours kept
-- on working-day alerts so their text matches the employee's own day.

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME');

-- AlterTable
ALTER TABLE "access_codes" ADD COLUMN     "employment_type" "EmploymentType",
ADD COLUMN     "km_rate_paise" INTEGER,
ADD COLUMN     "lunch_breaks" INTEGER,
ADD COLUMN     "monthly_salary" INTEGER,
ADD COLUMN     "part_time_day_minutes" INTEGER,
ADD COLUMN     "tea_breaks" INTEGER;

-- AlterTable
ALTER TABLE "alerts" ADD COLUMN     "workday_target_minutes" INTEGER;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "employment_type" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
ADD COLUMN     "lunch_breaks" INTEGER,
ADD COLUMN     "part_time_day_minutes" INTEGER,
ADD COLUMN     "tea_breaks" INTEGER;

-- Part time needs its hours and break counts; full time has none (the fixed 8 h day).
ALTER TABLE "users" ADD CONSTRAINT "users_part_time_terms" CHECK (
  ("employment_type" = 'FULL_TIME' AND "part_time_day_minutes" IS NULL AND "lunch_breaks" IS NULL AND "tea_breaks" IS NULL)
  OR ("employment_type" = 'PART_TIME' AND "part_time_day_minutes" BETWEEN 60 AND 465
      AND "lunch_breaks" BETWEEN 0 AND 2 AND "tea_breaks" BETWEEN 0 AND 4)
);

ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_invite_terms" CHECK (
  ("employment_type" IS DISTINCT FROM 'PART_TIME' AND "part_time_day_minutes" IS NULL AND "lunch_breaks" IS NULL AND "tea_breaks" IS NULL)
  OR ("employment_type" = 'PART_TIME' AND "part_time_day_minutes" BETWEEN 60 AND 465
      AND "lunch_breaks" BETWEEN 0 AND 2 AND "tea_breaks" BETWEEN 0 AND 4)
);

ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_salary_not_negative"
  CHECK (("monthly_salary" IS NULL OR "monthly_salary" >= 0) AND ("km_rate_paise" IS NULL OR "km_rate_paise" >= 0));
