-- Phase 17 change (2026-12-11): each field worker has their own travelling allowance per km,
-- entered with their monthly salary, instead of one company rate.
ALTER TABLE "salaries" ADD COLUMN "km_rate_paise" INTEGER;

-- Field workers who already have a salary keep the company rate they were paid at.
UPDATE "salaries" AS s
SET "km_rate_paise" = p."km_rate_paise"
FROM "pay_settings" AS p, "users" AS u
WHERE p."id" = 1 AND u."id" = s."user_id" AND u."work_type" = 'FIELD';

ALTER TABLE "salaries" ADD CONSTRAINT "salaries_amounts_not_negative"
  CHECK ("monthly_rupees" >= 0 AND ("km_rate_paise" IS NULL OR "km_rate_paise" >= 0));

DROP TABLE "pay_settings";
