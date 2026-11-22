-- The Google Play publish wizard (2026-11-22, apps/server/README.md "The Google Play publish wizard"): one row per game
-- with the owner's saved progress (PlayProgress JSON) and the store pictures set (feature graphic + screenshots: status,
-- version, commit, orientation, the files with their store paths, the day's starts). Nothing existing changes; deleting a
-- project cascades to it.
-- CreateEnum
CREATE TYPE "PlaySetStatus" AS ENUM ('none', 'making', 'done', 'failed');

-- CreateTable
CREATE TABLE "PlayListing" (
    "projectId" TEXT NOT NULL,
    "progress" JSONB NOT NULL,
    "privacyAt" TIMESTAMP(3),
    "setStatus" "PlaySetStatus" NOT NULL DEFAULT 'none',
    "makingId" TEXT,
    "makingAt" TIMESTAMP(3),
    "setId" TEXT,
    "setVersionN" INTEGER,
    "setCommit" TEXT,
    "setOrientation" "Orientation",
    "setFiles" JSONB,
    "setMadeAt" TIMESTAMP(3),
    "setFailMessage" TEXT,
    "setStarts" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlayListing_pkey" PRIMARY KEY ("projectId")
);

-- CreateIndex
CREATE INDEX "PlayListing_setStatus_idx" ON "PlayListing"("setStatus");

-- AddForeignKey
ALTER TABLE "PlayListing" ADD CONSTRAINT "PlayListing_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

