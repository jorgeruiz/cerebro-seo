-- Client: brand terms for branded/non-branded filter
ALTER TABLE "Client" ADD COLUMN "brandTerms" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- SeoDailySnapshot: daily aggregated SEO metrics per client
CREATE TABLE "SeoDailySnapshot" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "device" TEXT NOT NULL DEFAULT 'all',
    "country" TEXT NOT NULL DEFAULT 'all',
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "ctr" DOUBLE PRECISION,
    "position" DOUBLE PRECISION,
    "sessionsOrganic" INTEGER,
    "conversionsOrganic" INTEGER,
    CONSTRAINT "SeoDailySnapshot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SeoDailySnapshot_clientId_date_device_country_key" ON "SeoDailySnapshot"("clientId", "date", "device", "country");
CREATE INDEX "SeoDailySnapshot_clientId_date_idx" ON "SeoDailySnapshot"("clientId", "date");
ALTER TABLE "SeoDailySnapshot" ADD CONSTRAINT "SeoDailySnapshot_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- QueryDailySnapshot: daily query-level metrics per client
CREATE TABLE "QueryDailySnapshot" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "query" TEXT NOT NULL,
    "page" TEXT,
    "device" TEXT NOT NULL DEFAULT 'all',
    "country" TEXT NOT NULL DEFAULT 'all',
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "ctr" DOUBLE PRECISION,
    "position" DOUBLE PRECISION,
    CONSTRAINT "QueryDailySnapshot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QueryDailySnapshot_clientId_date_query_page_device_country_key" ON "QueryDailySnapshot"("clientId", "date", "query", "page", "device", "country");
CREATE INDEX "QueryDailySnapshot_clientId_date_idx" ON "QueryDailySnapshot"("clientId", "date");
CREATE INDEX "QueryDailySnapshot_clientId_query_idx" ON "QueryDailySnapshot"("clientId", "query");
ALTER TABLE "QueryDailySnapshot" ADD CONSTRAINT "QueryDailySnapshot_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- KeywordIntent: global intent classification cache
CREATE TABLE "KeywordIntent" (
    "id" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'es',
    "mainIntent" TEXT NOT NULL,
    "secondaryIntents" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isQuestion" BOOLEAN NOT NULL DEFAULT false,
    "classifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KeywordIntent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KeywordIntent_keyword_language_key" ON "KeywordIntent"("keyword", "language");
CREATE INDEX "KeywordIntent_keyword_idx" ON "KeywordIntent"("keyword");
