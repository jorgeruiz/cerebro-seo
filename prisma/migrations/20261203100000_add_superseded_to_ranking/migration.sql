-- AlterTable: add superseded flag to KeywordRanking
ALTER TABLE "KeywordRanking" ADD COLUMN "superseded" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: mark FAILED rows as superseded when a non-FAILED row exists for same keyword+day
UPDATE "KeywordRanking" AS failed
SET "superseded" = true
WHERE failed."fetchStatus" = 'FAILED'
  AND EXISTS (
    SELECT 1 FROM "KeywordRanking" AS good
    WHERE good."keywordId" = failed."keywordId"
      AND DATE(good."date") = DATE(failed."date")
      AND good."id" != failed."id"
      AND good."fetchStatus" IN ('OK', 'NOT_IN_TOP_N')
  );
