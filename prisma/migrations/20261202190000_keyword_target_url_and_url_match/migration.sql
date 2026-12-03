-- AlterTable: add audit fields for targetUrl changes
ALTER TABLE "Keyword" ADD COLUMN "targetUrlChangedBy" TEXT,
ADD COLUMN "targetUrlChangedAt" TIMESTAMP(3);

-- AlterTable: add urlMatch to track if rankingUrl matches targetUrl
ALTER TABLE "KeywordRanking" ADD COLUMN "urlMatch" BOOLEAN;
