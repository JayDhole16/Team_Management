/*
  Warnings:

  - A unique constraint covering the columns `[user_id]` on the table `break_requests` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "break_requests_one_open_per_user";

-- CreateIndex
CREATE UNIQUE INDEX "break_requests_one_open_per_user" ON "break_requests"("user_id") WHERE (status IN ('PENDING', 'APPROVED'));
