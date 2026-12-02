/**
 * Dashboard Snapshot Processor
 *
 * Aggregates PageMetric (GSC+GA4) and QueryMetric into daily snapshots
 * for the client dashboard. Reads only from local DB — no external API calls.
 *
 * On first run (no snapshots exist), triggers a 16-month backfill of
 * page-metrics, then aggregates once that data exists.
 *
 * Daily run: aggregates the last 10 days (GSC late-arrival window).
 */

import { prisma } from "@/lib/db";
import { dataCollectionQueue } from "@/server/jobs/queues";
import { classifyKeywordIntents } from "./keyword-intent-processor";

export interface DashboardSnapshotJobData {
  clientId: string;
  /** Force full re-aggregation from all PageMetric data */
  fullRebuild?: boolean;
}

export interface DashboardSnapshotResult {
  clientId: string;
  seoSnapshots: number;
  querySnapshots: number;
  backfillTriggered: boolean;
}

/**
 * Aggregates PageMetric → SeoDailySnapshot and QueryMetric → QueryDailySnapshot.
 * Device and country are "all" (aggregated) in this phase.
 */
export async function runDashboardSnapshotProcessor(
  data: DashboardSnapshotJobData,
): Promise<DashboardSnapshotResult> {
  const { clientId, fullRebuild } = data;

  const site = await prisma.site.findFirst({
    where: { clientId },
    select: { id: true, gscProperty: true },
  });

  if (!site) {
    console.log(`[dashboard-snapshot] ${clientId}: no site, skipping`);
    return { clientId, seoSnapshots: 0, querySnapshots: 0, backfillTriggered: false };
  }

  // Check if we have any snapshots already
  const existingCount = await prisma.seoDailySnapshot.count({
    where: { clientId },
  });

  // If no snapshots and we have a GSC property, trigger backfill first
  if (existingCount === 0 && site.gscProperty && !fullRebuild) {
    // Check if PageMetric has historical data
    const oldestMetric = await prisma.pageMetric.findFirst({
      where: { siteId: site.id, source: "gsc" },
      orderBy: { date: "asc" },
      select: { date: true },
    });

    if (!oldestMetric) {
      // No data at all — trigger 16-month backfill of page-metrics
      console.log(`[dashboard-snapshot] ${clientId}: no PageMetric data, triggering 16-month backfill`);
      await dataCollectionQueue.add(
        "gsc:page-metrics",
        { clientId, months: 16 },
        { jobId: `page-metrics-backfill-${clientId}-${Date.now()}` },
      );
      return { clientId, seoSnapshots: 0, querySnapshots: 0, backfillTriggered: true };
    }

    const monthsOfData = Math.ceil(
      (Date.now() - oldestMetric.date.getTime()) / (30 * 86400000),
    );
    if (monthsOfData < 12) {
      // Less than 12 months — trigger backfill for missing months
      const monthsNeeded = Math.min(16, 16 - monthsOfData);
      console.log(`[dashboard-snapshot] ${clientId}: only ${monthsOfData} months of data, backfilling ${monthsNeeded} more`);
      await dataCollectionQueue.add(
        "gsc:page-metrics",
        { clientId, months: monthsNeeded },
        { jobId: `page-metrics-backfill-${clientId}-${Date.now()}` },
      );
    }
  }

  // ── Aggregate SEO daily snapshots (GSC + GA4) ─────────────────────────

  // Determine date range: last 10 days for daily, or all time for rebuild
  const now = new Date();
  const fromDate = fullRebuild || existingCount === 0
    ? new Date("2024-01-01")
    : new Date(now.getTime() - 10 * 86400000);

  // GSC daily aggregation
  const gscDaily = await prisma.$queryRaw<Array<{
    date: Date;
    clicks: bigint;
    impressions: bigint;
    avg_ctr: number | null;
    avg_position: number | null;
  }>>`
    SELECT
      date,
      SUM(clicks)::bigint AS clicks,
      SUM(impressions)::bigint AS impressions,
      CASE WHEN SUM(impressions) > 0 THEN SUM(clicks)::float / SUM(impressions) ELSE NULL END AS avg_ctr,
      AVG(position) AS avg_position
    FROM "PageMetric"
    WHERE "siteId" = ${site.id}
      AND source = 'gsc'
      AND date >= ${fromDate}
    GROUP BY date
    ORDER BY date
  `;

  // GA4 daily aggregation
  const ga4Daily = await prisma.$queryRaw<Array<{
    date: Date;
    sessions: bigint | null;
    conversions: bigint | null;
  }>>`
    SELECT
      date,
      SUM(sessions)::bigint AS sessions,
      SUM(conversions)::bigint AS conversions
    FROM "PageMetric"
    WHERE "siteId" = ${site.id}
      AND source = 'ga4'
      AND date >= ${fromDate}
    GROUP BY date
    ORDER BY date
  `;

  const ga4Map = new Map(
    ga4Daily.map((r) => [r.date.toISOString().slice(0, 10), r]),
  );

  let seoSnapshots = 0;
  for (const row of gscDaily) {
    const dateKey = row.date.toISOString().slice(0, 10);
    const ga4 = ga4Map.get(dateKey);

    await prisma.seoDailySnapshot.upsert({
      where: {
        clientId_date_device_country: {
          clientId,
          date: row.date,
          device: "all",
          country: "all",
        },
      },
      create: {
        clientId,
        date: row.date,
        device: "all",
        country: "all",
        clicks: Number(row.clicks),
        impressions: Number(row.impressions),
        ctr: row.avg_ctr ? +row.avg_ctr.toFixed(4) : null,
        position: row.avg_position ? +row.avg_position.toFixed(1) : null,
        sessionsOrganic: ga4?.sessions ? Number(ga4.sessions) : null,
        conversionsOrganic: ga4?.conversions ? Number(ga4.conversions) : null,
      },
      update: {
        clicks: Number(row.clicks),
        impressions: Number(row.impressions),
        ctr: row.avg_ctr ? +row.avg_ctr.toFixed(4) : null,
        position: row.avg_position ? +row.avg_position.toFixed(1) : null,
        sessionsOrganic: ga4?.sessions ? Number(ga4.sessions) : null,
        conversionsOrganic: ga4?.conversions ? Number(ga4.conversions) : null,
      },
    });
    seoSnapshots++;
  }

  // ── Aggregate query daily snapshots ───────────────────────────────────

  // Top queries by clicks in the period (limit to avoid huge tables)
  const queryDaily = await prisma.$queryRaw<Array<{
    date: Date;
    query: string;
    page: string | null;
    clicks: bigint;
    impressions: bigint;
    avg_ctr: number | null;
    avg_position: number | null;
  }>>`
    SELECT
      date,
      query,
      page,
      SUM(clicks)::bigint AS clicks,
      SUM(impressions)::bigint AS impressions,
      CASE WHEN SUM(impressions) > 0 THEN SUM(clicks)::float / SUM(impressions) ELSE NULL END AS avg_ctr,
      AVG(position) AS avg_position
    FROM "QueryMetric"
    WHERE "siteId" = ${site.id}
      AND date >= ${fromDate}
    GROUP BY date, query, page
    HAVING SUM(clicks) > 0 OR SUM(impressions) >= 5
    ORDER BY date DESC, clicks DESC
    LIMIT 50000
  `;

  let querySnapshots = 0;
  for (const row of queryDaily) {
    await prisma.queryDailySnapshot.upsert({
      where: {
        clientId_date_query_page_device_country: {
          clientId,
          date: row.date,
          query: row.query,
          page: row.page ?? "",
          device: "all",
          country: "all",
        },
      },
      create: {
        clientId,
        date: row.date,
        query: row.query,
        page: row.page,
        device: "all",
        country: "all",
        clicks: Number(row.clicks),
        impressions: Number(row.impressions),
        ctr: row.avg_ctr ? +row.avg_ctr.toFixed(4) : null,
        position: row.avg_position ? +row.avg_position.toFixed(1) : null,
      },
      update: {
        clicks: Number(row.clicks),
        impressions: Number(row.impressions),
        ctr: row.avg_ctr ? +row.avg_ctr.toFixed(4) : null,
        position: row.avg_position ? +row.avg_position.toFixed(1) : null,
      },
    });
    querySnapshots++;
  }

  // ── Classify intents for queries in the snapshots ───────────────────

  const distinctQueries = await prisma.queryDailySnapshot.findMany({
    where: { clientId },
    distinct: ["query"],
    select: { query: true },
    take: 5000,
  });

  if (distinctQueries.length > 0) {
    const intentResult = await classifyKeywordIntents(
      distinctQueries.map((q) => q.query),
    );
    console.log(
      `[dashboard-snapshot] ${clientId}: intents classified=${intentResult.classified}, cached=${intentResult.skipped}, cost=$${intentResult.cost.toFixed(4)}`,
    );
  }

  console.log(
    `[dashboard-snapshot] ${clientId}: ${seoSnapshots} seo + ${querySnapshots} query snapshots`,
  );

  await prisma.jobLog.create({
    data: { jobName: "dashboard:snapshot", clientId, status: "success", attempts: 1 },
  });

  return { clientId, seoSnapshots, querySnapshots, backfillTriggered: false };
}
