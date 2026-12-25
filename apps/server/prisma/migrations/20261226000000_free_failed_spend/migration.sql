-- What a Free account's builds that charged nothing (stopped, timed out, failed) have cost in AI, per UTC day
-- (2026-12-26, credits.ts FREE_DAILY_FAILED_USD). Adds a table only; starts empty.

-- CreateTable
CREATE TABLE "FreeFailedSpend" (
    "userId" TEXT NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "usd" DECIMAL(12,4) NOT NULL DEFAULT 0,

    CONSTRAINT "FreeFailedSpend_pkey" PRIMARY KEY ("userId", "day")
);

-- AddForeignKey
ALTER TABLE "FreeFailedSpend" ADD CONSTRAINT "FreeFailedSpend_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
