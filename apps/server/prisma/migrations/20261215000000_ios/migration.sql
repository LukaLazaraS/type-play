-- iOS export to TestFlight and the App Store wizard (2026-12-14; docs/ios-export-design.md §10).
-- CreateEnum
CREATE TYPE "IosCredentialKind" AS ENUM ('asc', 'codemagic');

-- CreateEnum
CREATE TYPE "IosBuildStatus" AS ENUM ('queued', 'exporting', 'uploading', 'building', 'signing', 'publishing', 'done', 'failed', 'cancelled');

-- CreateTable
CREATE TABLE "IosCredential" (
    "userId" TEXT NOT NULL,
    "kind" "IosCredentialKind" NOT NULL,
    "blob" BYTEA NOT NULL,
    "keyId" INTEGER NOT NULL DEFAULT 1,
    "endsIn" TEXT NOT NULL,
    "teamId" TEXT,
    "canProvision" BOOLEAN,
    "teamCertCount" INTEGER,
    "codemagicAppId" TEXT,
    "groupId" TEXT,
    "secretsHash" TEXT,
    "checkOk" BOOLEAN,
    "checkText" TEXT,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IosCredential_pkey" PRIMARY KEY ("userId","kind")
);

-- CreateTable
CREATE TABLE "IosCertKey" (
    "userId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "blob" BYTEA NOT NULL,
    "keyId" INTEGER NOT NULL DEFAULT 1,
    "source" TEXT NOT NULL DEFAULT 'ours',
    "certId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IosCertKey_pkey" PRIMARY KEY ("userId","teamId")
);

-- CreateTable
CREATE TABLE "IosApp" (
    "projectId" TEXT NOT NULL,
    "bundleId" TEXT NOT NULL,
    "appName" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0',
    "buildNumber" INTEGER NOT NULL DEFAULT 0,
    "teamId" TEXT,
    "bundleRegisteredAt" TIMESTAMP(3),
    "ascAppId" TEXT,
    "ascAppName" TEXT,
    "bundleLockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IosApp_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "IosBuild" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "versionN" INTEGER NOT NULL,
    "commit" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "buildNumber" INTEGER NOT NULL,
    "status" "IosBuildStatus" NOT NULL DEFAULT 'queued',
    "step" TEXT,
    "failCode" TEXT,
    "failMessage" TEXT,
    "logTail" TEXT,
    "builder" TEXT NOT NULL DEFAULT 'own',
    "builderRef" TEXT NOT NULL,
    "codemagicAppId" TEXT,
    "codemagicBuildId" TEXT,
    "zipKey" TEXT,
    "zipBytes" INTEGER,
    "zipSha256" TEXT,
    "checks" JSONB,
    "hasIpa" BOOLEAN NOT NULL DEFAULT false,
    "testflight" TEXT,
    "ascBuildId" TEXT,
    "minutes" INTEGER,
    "godotVersion" TEXT NOT NULL,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "remoteStartedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "IosBuild_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppStoreListing" (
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

    CONSTRAINT "AppStoreListing_pkey" PRIMARY KEY ("projectId")
);

-- CreateIndex
CREATE UNIQUE INDEX "IosApp_bundleId_key" ON "IosApp"("bundleId");

-- CreateIndex
CREATE INDEX "IosBuild_projectId_queuedAt_idx" ON "IosBuild"("projectId", "queuedAt");

-- CreateIndex
CREATE INDEX "IosBuild_status_idx" ON "IosBuild"("status");

-- AddForeignKey
ALTER TABLE "IosCredential" ADD CONSTRAINT "IosCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IosCertKey" ADD CONSTRAINT "IosCertKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IosApp" ADD CONSTRAINT "IosApp_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IosBuild" ADD CONSTRAINT "IosBuild_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "IosApp"("projectId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppStoreListing" ADD CONSTRAINT "AppStoreListing_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
