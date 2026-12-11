-- The admin panel (2026-12-11): where an account came from, the gallery's pinned order, and asking an owner to list a game.
ALTER TABLE "User" ADD COLUMN "signupSource" TEXT;
ALTER TABLE "Project" ADD COLUMN "galleryPin" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Project" ADD COLUMN "galleryAskAt" TIMESTAMP(3);
ALTER TABLE "Project" ADD COLUMN "galleryNoAt" TIMESTAMP(3);
