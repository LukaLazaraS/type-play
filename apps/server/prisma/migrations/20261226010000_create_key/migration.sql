-- A create sent twice makes one game (2026-12-26): the random key the page sends with it, one game per key and owner.
-- Adds a nullable column and its index only; the running API keeps working without it.

-- AlterTable
ALTER TABLE "Project" ADD COLUMN "createKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Project_ownerId_createKey_key" ON "Project"("ownerId", "createKey");
