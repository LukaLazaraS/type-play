-- The Windows build and the Steam guide (2026-12-15, apps/server/README.md "Windows export"): one row per game with the
-- owner's saved progress (SteamProgress JSON), the game's latest Windows build and its Steam store pictures. Nothing
-- existing changes; deleting a project cascades to it.
-- CreateTable
CREATE TABLE "SteamGuide" (
    "projectId" TEXT NOT NULL,
    "progress" JSONB NOT NULL,
    "buildStatus" "PlaySetStatus" NOT NULL DEFAULT 'none',
    "makingBuildId" TEXT,
    "makingBuildAt" TIMESTAMP(3),
    "buildId" TEXT,
    "buildVersionN" INTEGER,
    "buildCommit" TEXT,
    "buildPath" TEXT,
    "buildBytes" INTEGER,
    "buildSha256" TEXT,
    "buildIcon" TEXT,
    "buildMadeAt" TIMESTAMP(3),
    "buildExpiresAt" TIMESTAMP(3),
    "buildFailMessage" TEXT,
    "buildLogTail" TEXT,
    "buildCount" INTEGER NOT NULL DEFAULT 0,
    "buildStarts" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[],
    "setStatus" "PlaySetStatus" NOT NULL DEFAULT 'none',
    "makingId" TEXT,
    "makingAt" TIMESTAMP(3),
    "setId" TEXT,
    "setVersionN" INTEGER,
    "setOrientation" "Orientation",
    "setFiles" JSONB,
    "setMadeAt" TIMESTAMP(3),
    "setFailMessage" TEXT,
    "setStarts" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SteamGuide_pkey" PRIMARY KEY ("projectId")
);

-- CreateIndex
CREATE INDEX "SteamGuide_buildStatus_idx" ON "SteamGuide"("buildStatus");

-- CreateIndex
CREATE INDEX "SteamGuide_setStatus_idx" ON "SteamGuide"("setStatus");

-- AddForeignKey
ALTER TABLE "SteamGuide" ADD CONSTRAINT "SteamGuide_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
