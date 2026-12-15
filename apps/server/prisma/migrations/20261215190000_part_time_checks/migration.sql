-- Security review of 2026-12-15 (part time and salary on the invite): stricter checks.
-- A code keeps the salary only while it can still be used: clear it on finished codes,
-- then require that (the repository clears it in the same UPDATE that finishes a code).
UPDATE "access_codes" SET "monthly_salary" = NULL, "km_rate_paise" = NULL
  WHERE "status" NOT IN ('ACTIVE', 'CLAIMED');

ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_salary_while_open" CHECK (
  "status" IN ('ACTIVE', 'CLAIMED') OR ("monthly_salary" IS NULL AND "km_rate_paise" IS NULL)
);

-- Only invites carry terms; a rate only with a salary; the same upper limits as the API.
ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_terms_invite_only" CHECK (
  "purpose" = 'INVITE'
  OR ("employment_type" IS NULL AND "monthly_salary" IS NULL AND "km_rate_paise" IS NULL)
);
ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_salary_limits" CHECK (
  ("monthly_salary" IS NULL OR "monthly_salary" <= 10000000)
  AND ("km_rate_paise" IS NULL OR ("monthly_salary" IS NOT NULL AND "km_rate_paise" <= 100000))
);

-- Part-time hours in 15-minute steps.
ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_part_time_step"
  CHECK ("part_time_day_minutes" IS NULL OR "part_time_day_minutes" % 15 = 0);
ALTER TABLE "users" ADD CONSTRAINT "users_part_time_step"
  CHECK ("part_time_day_minutes" IS NULL OR "part_time_day_minutes" % 15 = 0);

-- A freelancer is paid per task: never part time.
ALTER TABLE "users" ADD CONSTRAINT "users_freelancer_full_time"
  CHECK ("work_type" <> 'FREELANCER' OR "employment_type" = 'FULL_TIME');
