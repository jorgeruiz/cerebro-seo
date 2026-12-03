/**
 * Dashboard Snapshot Processor
 *
 * Fetches site-level daily totals from GSC API (dimensions: ["date"]) and
 * GA4 aggregated sessions/conversions from PageMetric. Query snapshots come
 * from QueryMetric which is already populated by gsc:page-metrics.
 *
 * SEO totals use GSC dimensions=["date"] (NOT summing page-level data)
 * to match GSC UI numbers exactly.
 *
 * On first run, backfills 16 months of GSC data via API in monthly chunks.
 * Daily run: last 10 days (GSC late-arrival window).
 */

import { prisma } from "@/lib/db";
import { dataCollectionQueue } from "@/server/jobs/queues";
import { getServiceOAuth2Client } from "@/lib/google-oauth";
import { google } from "googleapis";
import { classifyKeywordIntents } from "./keyword-intent-processor";

export interface DashboardSnapshotJobData {
  clientId: string;
  fullRebuild?: boolean;
}

export interface DashboardSnapshotResult {
  clientId: string;
  seoSnapshots: number;
  querySnapshots: number;
  backfillMonths: number;
  intentClassified: number;
}

function toGscDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function runDashboardSnapshotProcessor(
  data: DashboardSnapshotJobData,
): Promise<DashboardSnapshotResult> {
  const { clientId, fullRebuild } = data;

  const site = await prisma.site.findFirst({
    where: { clientId },
    orderBy: { id: "asc" },
    select: { id: true, gscProperty: true, ga4Property: true },
  });

  if (!site?.gscProperty) {
    console.log(`[dashboard-snapshot] ${clientId}: no GSC property, skipping`);
    return { clientId, seoSnapshots: 0, querySnapshots: 0, backfillMonths: 0, intentClassified: 0 };
  }

  const oauth = await getServiceOAuth2Client();
  if (!oauth) {
    console.warn(`[dashboard-snapshot] ${clientId}: no OAuth client`);
    return { clientId, seoSnapshots: 0, querySnapshots: 0, backfillMonths: 0, intentClassified: 0 };
  }

  // ── Determine date range ──────────────────────────────────────────────

  const now = new Date();
  const existingCount = await prisma.seoDailySnapshot.count({ where: { clientId } });
  const isFirstRun = existingCount === 0 || fullRebuild;

  // GSC keeps 16 months of data
  const BACKFILL_MONTHS = 16;
  let fromDate: Date;
  let backfillMonths = 0;

  if (isFirstRun) {
    fromDate = new Date(now.getFullYear(), now.getMonth() - BACKFILL_MONTHS, 1);
    backfillMonths = BACKFILL_MONTHS;
    console.log(`[dashboard-snapshot] ${clientId}: first run, backfilling ${BACKFILL_MONTHS} months from ${toGscDate(fromDate)}`);
  } else {
    fromDate = new Date(now.getTime() - 10 * 86400000);
  }

  // ── Fetch site-level daily totals from GSC (dimensions: ["date"]) ─────
  // This matches GSC UI totals exactly — NOT summed from page or query data

  const sc = google.webmasters({ version: "v3", auth: oauth });
  let seoSnapshots = 0;

  // Process in monthly chunks to stay within GSC limits
  const chunkStart = new Date(fromDate);
  while (chunkStart < now) {
    const chunkEnd = new Date(chunkStart);
    chunkEnd.setMonth(chunkEnd.getMonth() + 1);
    if (chunkEnd > now) chunkEnd.setTime(now.getTime());

    try {
      // dimensions: ["date","device","country"] — one row per combination.
      // "all" totals are computed by summing at query time.
      const { data: gscData } = await sc.searchanalytics.query({
        siteUrl: site.gscProperty!,
        requestBody: {
          startDate: toGscDate(chunkStart),
          endDate: toGscDate(chunkEnd),
          dimensions: ["date", "device", "country"],
          rowLimit: 25000,
        },
      });

      for (const row of gscData.rows ?? []) {
        const [dateStr, device, country] = row.keys ?? [];
        if (!dateStr) continue;

        const date = new Date(dateStr);
        const dev = (device ?? "DESKTOP").toLowerCase(); // GSC returns DESKTOP/MOBILE/TABLET
        const cty = (country ?? "???").toLowerCase();    // GSC returns 3-letter ISO codes

        await prisma.seoDailySnapshot.upsert({
          where: {
            clientId_date_device_country: { clientId, date, device: dev, country: cty },
          },
          create: {
            clientId, date, device: dev, country: cty,
            clicks: row.clicks ?? 0,
            impressions: row.impressions ?? 0,
            ctr: row.ctr != null ? +(row.ctr).toFixed(4) : null,
            position: row.position != null ? +(row.position).toFixed(1) : null,
          },
          update: {
            clicks: row.clicks ?? 0,
            impressions: row.impressions ?? 0,
            ctr: row.ctr != null ? +(row.ctr).toFixed(4) : null,
            position: row.position != null ? +(row.position).toFixed(1) : null,
          },
        });
        seoSnapshots++;
      }
    } catch (err) {
      console.error(`[dashboard-snapshot] ${clientId}: GSC fetch failed for ${toGscDate(chunkStart)}-${toGscDate(chunkEnd)}:`, err instanceof Error ? err.message : err);
    }

    chunkStart.setMonth(chunkStart.getMonth() + 1);
  }

  // ── Merge GA4 sessions/conversions from PageMetric ────────────────────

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
  `;

  // GA4 doesn't break down by device/country in our PageMetric model,
  // so we apply the total to all snapshot rows for that date.
  for (const row of ga4Daily) {
    await prisma.seoDailySnapshot.updateMany({
      where: { clientId, date: row.date },
      data: {
        sessionsOrganic: row.sessions ? Number(row.sessions) : null,
        conversionsOrganic: row.conversions ? Number(row.conversions) : null,
      },
    });
  }

  // ── Aggregate query snapshots from QueryMetric ────────────────────────
  // Also trigger backfill of page-metrics if first run (populates QueryMetric)

  if (isFirstRun) {
    const hasQueryData = await prisma.queryMetric.count({ where: { siteId: site.id } });
    if (hasQueryData === 0) {
      console.log(`[dashboard-snapshot] ${clientId}: no QueryMetric data, triggering page-metrics backfill`);
      await dataCollectionQueue.add(
        "gsc:page-metrics",
        { clientId, months: BACKFILL_MONTHS },
        { jobId: `page-metrics-backfill-${clientId}-${Date.now()}` },
      );
    }
  }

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
      date, query, page,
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
        clientId, date: row.date, query: row.query, page: row.page,
        device: "all", country: "all",
        clicks: Number(row.clicks), impressions: Number(row.impressions),
        ctr: row.avg_ctr ? +row.avg_ctr.toFixed(4) : null,
        position: row.avg_position ? +row.avg_position.toFixed(1) : null,
      },
      update: {
        clicks: Number(row.clicks), impressions: Number(row.impressions),
        ctr: row.avg_ctr ? +row.avg_ctr.toFixed(4) : null,
        position: row.avg_position ? +row.avg_position.toFixed(1) : null,
      },
    });
    querySnapshots++;
  }

  // ── Classify intents (only queries with ≥10 impressions) ──────────────

  const intentQueries = await prisma.$queryRaw<Array<{ query: string }>>`
    SELECT DISTINCT query
    FROM "QueryDailySnapshot"
    WHERE "clientId" = ${clientId}
      AND impressions >= 10
  `;

  let intentClassified = 0;
  if (intentQueries.length > 0) {
    const result = await classifyKeywordIntents(
      intentQueries.map((q) => q.query),
    );
    intentClassified = result.classified;
    console.log(
      `[dashboard-snapshot] ${clientId}: intents classified=${result.classified}, cached=${result.skipped}, cost=$${result.cost.toFixed(4)}`,
    );
  }

  console.log(
    `[dashboard-snapshot] ${clientId}: ${seoSnapshots} seo + ${querySnapshots} query snapshots, backfill=${backfillMonths}m, intents=${intentClassified}`,
  );

  await prisma.jobLog.create({
    data: { jobName: "dashboard:snapshot", clientId, status: "success", attempts: 1 },
  });

  return { clientId, seoSnapshots, querySnapshots, backfillMonths, intentClassified };
}
