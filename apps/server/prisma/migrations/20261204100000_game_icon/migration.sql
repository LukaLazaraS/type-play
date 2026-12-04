-- The game's icon (2026-12-04): the build's published icon, and the owner's own.
ALTER TABLE "Version" ADD COLUMN "icon" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Project" ADD COLUMN "ownerIcon" TEXT;
ALTER TABLE "Project" ADD COLUMN "ownerIconPng" BYTEA;
ALTER TABLE "Version" ADD COLUMN "shot" BOOLEAN NOT NULL DEFAULT false;
