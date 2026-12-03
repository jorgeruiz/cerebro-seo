-- ResearchReport: make clientId and siteId optional for prospect research
ALTER TABLE "ResearchReport" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "ResearchReport" ALTER COLUMN "siteId" DROP NOT NULL;
ALTER TABLE "ResearchReport" DROP CONSTRAINT IF EXISTS "ResearchReport_clientId_fkey";
ALTER TABLE "ResearchReport" ADD CONSTRAINT "ResearchReport_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ResearchReport" DROP CONSTRAINT IF EXISTS "ResearchReport_siteId_fkey";
ALTER TABLE "ResearchReport" ADD CONSTRAINT "ResearchReport_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- New fields for standalone research
ALTER TABLE "ResearchReport" ADD COLUMN "type" TEXT NOT NULL DEFAULT 'keywords';
ALTER TABLE "ResearchReport" ADD COLUMN "seeds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ResearchReport" ADD COLUMN "country" TEXT NOT NULL DEFAULT 'MX';
ALTER TABLE "ResearchReport" ADD COLUMN "language" TEXT NOT NULL DEFAULT 'es';
CREATE INDEX "ResearchReport_createdAt_idx" ON "ResearchReport"("createdAt");
