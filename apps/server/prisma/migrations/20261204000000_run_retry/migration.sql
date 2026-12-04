-- Retry once a build our server killed (2026-12-04, apps/server/README.md "The build queue"): the attempt a build is on
-- (2 after the retry) and what it was started with, so a restart can put it back in the line. Nothing existing changes.
ALTER TABLE "Message" ADD COLUMN "attempt" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Message" ADD COLUMN "runSpec" JSONB;
