-- Phase 18: chat. One-to-one chats (one per pair of people) and one group chat per project.
-- Messages are plain text, never logged. Users and projects are never deleted (only
-- deactivated), so the chats keep their people.
-- CreateEnum
CREATE TYPE "ChatKind" AS ENUM ('DIRECT', 'PROJECT');

-- CreateTable
CREATE TABLE "chats" (
    "id" UUID NOT NULL,
    "kind" "ChatKind" NOT NULL,
    "user_a_id" UUID,
    "user_b_id" UUID,
    "project_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL,
    "last_message_at" TIMESTAMP(3),

    CONSTRAINT "chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "chat_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_reads" (
    "chat_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "last_read_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chat_reads_pkey" PRIMARY KEY ("chat_id","user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "chats_project_id_key" ON "chats"("project_id");

-- CreateIndex
CREATE INDEX "chats_user_b_id_idx" ON "chats"("user_b_id");

-- CreateIndex
CREATE INDEX "chats_last_message_at_idx" ON "chats"("last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "chats_user_a_id_user_b_id_key" ON "chats"("user_a_id", "user_b_id");

-- CreateIndex
CREATE INDEX "chat_messages_chat_id_created_at_idx" ON "chat_messages"("chat_id", "created_at");

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_user_a_id_fkey" FOREIGN KEY ("user_a_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_user_b_id_fkey" FOREIGN KEY ("user_b_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chats" ADD CONSTRAINT "chats_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "chats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A DIRECT chat has two different people in a fixed order and no project; a PROJECT chat has a
-- project and no people (its members follow the project).
ALTER TABLE "chats" ADD CONSTRAINT "chats_shape" CHECK (
  ("kind" = 'DIRECT' AND "user_a_id" IS NOT NULL AND "user_b_id" IS NOT NULL
     AND "user_a_id" < "user_b_id" AND "project_id" IS NULL)
  OR ("kind" = 'PROJECT' AND "project_id" IS NOT NULL AND "user_a_id" IS NULL AND "user_b_id" IS NULL)
);

-- The same limit as the API (2,000 characters), and never empty.
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_body_length"
  CHECK (char_length("body") BETWEEN 1 AND 2000);
