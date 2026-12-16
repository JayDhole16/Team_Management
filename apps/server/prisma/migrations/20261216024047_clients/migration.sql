-- Phase 19: clients (decided with the user 2026-12-16). A client registers with an owner-issued
-- CLIENT_INVITE code, chats only with the owner and sends project requests. Roles are compared
-- as text below because an enum value added in this migration cannot be used before it commits.

-- CreateEnum
CREATE TYPE "ProjectRequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- AlterEnum
ALTER TYPE "CodePurpose" ADD VALUE 'CLIENT_INVITE';

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'CLIENT';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "company_name" TEXT;

-- CreateTable
CREATE TABLE "project_requests" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "ProjectRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decline_reason" TEXT,
    "decided_at" TIMESTAMP(3),
    "decided_by" UUID,
    "project_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_requests_project_id_key" ON "project_requests"("project_id");

-- CreateIndex
CREATE INDEX "project_requests_client_id_created_at_idx" ON "project_requests"("client_id", "created_at");

-- CreateIndex
CREATE INDEX "project_requests_status_created_at_idx" ON "project_requests"("status", "created_at");

-- AddForeignKey
ALTER TABLE "project_requests" ADD CONSTRAINT "project_requests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_requests" ADD CONSTRAINT "project_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_requests" ADD CONSTRAINT "project_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A client never has employee data: no job role, device, face template or profile photo.
ALTER TABLE "users" ADD CONSTRAINT "users_client_shape" CHECK (
  "role"::text <> 'CLIENT'
  OR ("job_role_id" IS NULL AND "device_mode" IS NULL AND "face_template" IS NULL
      AND "profile_photo_at" IS NULL)
);
ALTER TABLE "users" ADD CONSTRAINT "users_company_name" CHECK (
  "company_name" IS NULL OR ("role"::text = 'CLIENT' AND char_length("company_name") BETWEEN 1 AND 120)
);

-- A client invite carries none of an employee invite's owner-only terms.
ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_client_invite_shape" CHECK (
  "purpose"::text <> 'CLIENT_INVITE'
  OR ("device_mode" IS NULL AND "work_type" IS NULL AND "employment_type" IS NULL
      AND "part_time_day_minutes" IS NULL AND "lunch_breaks" IS NULL AND "tea_breaks" IS NULL
      AND "monthly_salary" IS NULL AND "km_rate_paise" IS NULL
      AND "preset_job_role_id" IS NULL AND "target_user_id" IS NULL)
);

ALTER TABLE "project_requests" ADD CONSTRAINT "project_requests_lengths" CHECK (
  char_length("title") BETWEEN 3 AND 120
  AND char_length("description") BETWEEN 10 AND 4000
  AND ("decline_reason" IS NULL OR char_length("decline_reason") BETWEEN 1 AND 500)
);
ALTER TABLE "project_requests" ADD CONSTRAINT "project_requests_shape" CHECK (
  ("status" = 'PENDING' AND "decided_at" IS NULL AND "decided_by" IS NULL
     AND "project_id" IS NULL AND "decline_reason" IS NULL)
  OR ("status" = 'ACCEPTED' AND "decided_at" IS NOT NULL AND "project_id" IS NOT NULL
     AND "decline_reason" IS NULL)
  OR ("status" = 'DECLINED' AND "decided_at" IS NOT NULL AND "project_id" IS NULL)
);
