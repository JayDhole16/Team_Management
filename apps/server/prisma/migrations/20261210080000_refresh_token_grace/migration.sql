-- Refresh-token rotation grace (2026-12-10): the tokens of one sign-in share a family, and a
-- rotation is recorded, so a just-rotated token sent again (a page reload cut off the answer)
-- is not treated as theft. Existing tokens each start their own family.
ALTER TABLE "refresh_tokens" ADD COLUMN "family_id" UUID,
ADD COLUMN "rotated_at" TIMESTAMP(3);

UPDATE "refresh_tokens" SET "family_id" = "id";

ALTER TABLE "refresh_tokens" ALTER COLUMN "family_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");
