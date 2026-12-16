-- 2026-12-16 (the user's decision): a removed client's personal data is erased on request.
-- The row stays (ids in audit rows, projects and consent records still point at it), but the
-- name, email, phone, company, password, requests and chats are gone; erased_at says when.
ALTER TABLE "users" ADD COLUMN     "erased_at" TIMESTAMP(3);

-- Only a removed client can be erased, and an erased account cannot come back.
ALTER TABLE "users" ADD CONSTRAINT "users_erased_shape" CHECK (
  "erased_at" IS NULL
  OR ("role"::text = 'CLIENT' AND "status"::text = 'DEACTIVATED' AND "phone" IS NULL AND "company_name" IS NULL)
);
