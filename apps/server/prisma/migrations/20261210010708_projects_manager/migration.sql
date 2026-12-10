-- Phase 14: the owner gives a project to a sub-admin (projects.manager_id). Null: the owner's alone.

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "manager_id" UUID;

-- CreateIndex
CREATE INDEX "projects_manager_id_idx" ON "projects"("manager_id");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
