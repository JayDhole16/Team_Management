-- "Start day" / "End day" (decided with the user 2026-10-21).

-- AlterEnum
ALTER TYPE "SessionEndReason" ADD VALUE 'END_OF_DAY';

-- CreateTable
CREATE TABLE "work_day_ends" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "ended_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_day_ends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_day_ends_day_idx" ON "work_day_ends"("day");

-- CreateIndex
CREATE UNIQUE INDEX "work_day_ends_user_id_day_key" ON "work_day_ends"("user_id", "day");

-- AddForeignKey
ALTER TABLE "work_day_ends" ADD CONSTRAINT "work_day_ends_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

