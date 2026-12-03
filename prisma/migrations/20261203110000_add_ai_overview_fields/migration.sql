-- AlterTable: add AI Overview toggle to Client
ALTER TABLE "Client" ADD COLUMN "aiOverviewEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: add AI Overview fields to KeywordRanking
ALTER TABLE "KeywordRanking" ADD COLUMN "hasAiOverview" BOOLEAN,
ADD COLUMN "aiOverviewAsync" BOOLEAN,
ADD COLUMN "aiOverviewCited" JSONB;
