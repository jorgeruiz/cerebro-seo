"use server";

import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface DashboardFilters {
  range: "7d" | "28d" | "90d" | "12m" | "custom";
  compare: "previous" | "year" | "none";
  device: string;
  country: string;
  brand: "all" | "branded" | "non-branded";
  intent: string;
  section: string;
  customFrom?: string;
  customTo?: string;
}

export interface KpiData {
  label: string;
  value: number | null;
  previous: number | null;
  delta: number | null;
  format: "number" | "decimal" | "percent" | "position";
}

export interface DailyPoint {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
  sessionsOrganic: number | null;
  conversionsOrganic: number | null;
}

export interface QueryRow {
  query: string;
  intent: string | null;
  isQuestion: boolean;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
  deltaClicks: number | null;
  deltaPosition: number | null;
}

export interface TaskMarker {
  date: string;
  title: string;
}

export interface DashboardData {
  kpis: KpiData[];
  current: DailyPoint[];
  comparison: DailyPoint[];
  queries: QueryRow[];
  intentBreakdown: Array<{ date: string; informational: number; commercial: number; transactional: number; navigational: number }>;
  rankDistribution: Array<{ date: string; top3: number; top10: number; top20: number }>;
  taskMarkers: TaskMarker[];
  hasData: boolean;
  sectionActive: boolean;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function getRangeDate(range: string, customFrom?: string): { from: Date; to: Date } {
  const to = new Date();
  to.setHours(23, 59, 59, 999);
  let from: Date;

  switch (range) {
    case "7d": from = new Date(to.getTime() - 7 * 86400000); break;
    case "28d": from = new Date(to.getTime() - 28 * 86400000); break;
    case "90d": from = new Date(to.getTime() - 90 * 86400000); break;
    case "12m": from = new Date(to.getTime() - 365 * 86400000); break;
    case "custom": from = customFrom ? new Date(customFrom) : new Date(to.getTime() - 28 * 86400000); break;
    default: from = new Date(to.getTime() - 28 * 86400000);
  }
  from.setHours(0, 0, 0, 0);
  return { from, to };
}

function getComparisonRange(from: Date, to: Date, compare: string): { from: Date; to: Date } | null {
  const durationMs = to.getTime() - from.getTime();
  if (compare === "previous") {
    return { from: new Date(from.getTime() - durationMs), to: new Date(from.getTime() - 1) };
  }
  if (compare === "year") {
    return {
      from: new Date(from.getFullYear() - 1, from.getMonth(), from.getDate()),
      to: new Date(to.getFullYear() - 1, to.getMonth(), to.getDate()),
    };
  }
  return null;
}

function computeDelta(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null || previous === 0) return null;
  return +((current - previous) / previous * 100).toFixed(1);
}

// ─── Main data fetch ────────────────────────────────────────────────────────

const EMPTY_DATA: DashboardData = {
  kpis: [], current: [], comparison: [], queries: [],
  intentBreakdown: [], rankDistribution: [], taskMarkers: [],
  hasData: false, sectionActive: false,
};

export async function getDashboardData(
  clientId: string,
  filters: DashboardFilters,
): Promise<DashboardData> {
  // Guard: if the snapshot tables don't exist yet (migration pending), return empty
  try {
    await prisma.seoDailySnapshot.count({ where: { clientId }, take: 1 });
  } catch {
    console.warn("[dashboard] SeoDailySnapshot table not ready, returning empty");
    return EMPTY_DATA;
  }

  const { from, to } = getRangeDate(filters.range, filters.customFrom);
  const compRange = getComparisonRange(from, to, filters.compare);
  const sectionActive = !!filters.section?.trim();

  // ── SEO daily snapshots ─────────────────────────────────────────────
  // Rows are stored per device×country. "all" = sum across all.
  // When section is active, fall back to PageMetric (page-level by URL prefix).
  const deviceFilter = filters.device && filters.device !== "all" ? filters.device : null;
  const countryFilter = filters.country && filters.country !== "all" ? filters.country : null;

  type SeoAggRow = { date: Date; clicks: bigint; impressions: bigint; avg_ctr: number | null; avg_position: number | null; sessions: bigint | null; conversions: bigint | null };

  // When section filter is active, query PageMetric by URL prefix instead of snapshots
  const siteForSection = sectionActive
    ? await prisma.site.findFirst({ where: { clientId }, select: { id: true } })
    : null;

  const seoAgg = sectionActive && siteForSection
    ? await prisma.$queryRaw<SeoAggRow[]>`
      SELECT
        date,
        SUM(clicks)::bigint AS clicks,
        SUM(impressions)::bigint AS impressions,
        CASE WHEN SUM(impressions) > 0 THEN SUM(clicks)::float / SUM(impressions) ELSE NULL END AS avg_ctr,
        CASE WHEN COUNT(*) FILTER (WHERE position IS NOT NULL) > 0
             THEN SUM(position * impressions) / NULLIF(SUM(CASE WHEN position IS NOT NULL THEN impressions ELSE 0 END), 0)
             ELSE NULL END AS avg_position,
        SUM(sessions)::bigint AS sessions,
        SUM(conversions)::bigint AS conversions
      FROM "PageMetric"
      WHERE "siteId" = ${siteForSection.id}
        AND date >= ${from} AND date <= ${to}
        AND url LIKE ${filters.section + "%"}
      GROUP BY date
      ORDER BY date
    `
    : await prisma.$queryRaw<SeoAggRow[]>(Prisma.sql`
    SELECT
      date,
      SUM(clicks)::bigint AS clicks,
      SUM(impressions)::bigint AS impressions,
      CASE WHEN SUM(impressions) > 0 THEN SUM(clicks)::float / SUM(impressions) ELSE NULL END AS avg_ctr,
      CASE WHEN COUNT(*) FILTER (WHERE position IS NOT NULL) > 0
           THEN SUM(position * impressions) / NULLIF(SUM(CASE WHEN position IS NOT NULL THEN impressions ELSE 0 END), 0)
           ELSE NULL END AS avg_position,
      SUM("sessionsOrganic")::bigint AS sessions,
      SUM("conversionsOrganic")::bigint AS conversions
    FROM "SeoDailySnapshot"
    WHERE "clientId" = ${clientId}
      AND date >= ${from} AND date <= ${to}
      ${deviceFilter ? Prisma.sql`AND device = ${deviceFilter}` : Prisma.empty}
      ${countryFilter ? Prisma.sql`AND country = ${countryFilter}` : Prisma.empty}
    GROUP BY date
    ORDER BY date
  `);

  // Map to simpler structure
  const seoRows = seoAgg.map((r) => ({
    date: r.date,
    clicks: Number(r.clicks),
    impressions: Number(r.impressions),
    ctr: r.avg_ctr,
    position: r.avg_position,
    sessionsOrganic: r.sessions ? Number(r.sessions) : null,
    conversionsOrganic: r.conversions ? Number(r.conversions) : null,
  }));

  let compSeoRows: typeof seoRows = [];
  if (compRange) {
    const compAgg = await prisma.$queryRaw<SeoAggRow[]>(Prisma.sql`
      SELECT
        date,
        SUM(clicks)::bigint AS clicks,
        SUM(impressions)::bigint AS impressions,
        CASE WHEN SUM(impressions) > 0 THEN SUM(clicks)::float / SUM(impressions) ELSE NULL END AS avg_ctr,
        CASE WHEN COUNT(*) FILTER (WHERE position IS NOT NULL) > 0
             THEN SUM(position * impressions) / NULLIF(SUM(CASE WHEN position IS NOT NULL THEN impressions ELSE 0 END), 0)
             ELSE NULL END AS avg_position,
        SUM("sessionsOrganic")::bigint AS sessions,
        SUM("conversionsOrganic")::bigint AS conversions
      FROM "SeoDailySnapshot"
      WHERE "clientId" = ${clientId}
        AND date >= ${compRange.from} AND date <= ${compRange.to}
        ${deviceFilter ? Prisma.sql`AND device = ${deviceFilter}` : Prisma.empty}
        ${countryFilter ? Prisma.sql`AND country = ${countryFilter}` : Prisma.empty}
      GROUP BY date
      ORDER BY date
    `);
    compSeoRows = compAgg.map((r) => ({
      date: r.date,
      clicks: Number(r.clicks),
      impressions: Number(r.impressions),
      ctr: r.avg_ctr,
      position: r.avg_position,
      sessionsOrganic: r.sessions ? Number(r.sessions) : null,
      conversionsOrganic: r.conversions ? Number(r.conversions) : null,
    }));
  }

  // ── KPIs ────────────────────────────────────────────────────────────
  const sumClicks = seoRows.reduce((s, r) => s + r.clicks, 0);
  const sumImpressions = seoRows.reduce((s, r) => s + r.impressions, 0);
  const avgCtr = sumImpressions > 0 ? sumClicks / sumImpressions : null;
  const avgPos = seoRows.length > 0
    ? seoRows.reduce((s, r) => s + (r.position ?? 0), 0) / seoRows.filter((r) => r.position != null).length
    : null;
  const sumSessions = seoRows.reduce((s, r) => s + (r.sessionsOrganic ?? 0), 0);
  const sumConversions = seoRows.reduce((s, r) => s + (r.conversionsOrganic ?? 0), 0);

  const prevClicks = compSeoRows.reduce((s, r) => s + r.clicks, 0);
  const prevImpressions = compSeoRows.reduce((s, r) => s + r.impressions, 0);
  const prevCtr = prevImpressions > 0 ? prevClicks / prevImpressions : null;
  const prevPos = compSeoRows.length > 0
    ? compSeoRows.reduce((s, r) => s + (r.position ?? 0), 0) / compSeoRows.filter((r) => r.position != null).length
    : null;
  const prevSessions = compSeoRows.reduce((s, r) => s + (r.sessionsOrganic ?? 0), 0);
  const prevConversions = compSeoRows.reduce((s, r) => s + (r.conversionsOrganic ?? 0), 0);

  const kpis: KpiData[] = [
    { label: "Clics", value: sumClicks, previous: prevClicks || null, delta: computeDelta(sumClicks, prevClicks), format: "number" },
    { label: "Impresiones", value: sumImpressions, previous: prevImpressions || null, delta: computeDelta(sumImpressions, prevImpressions), format: "number" },
    { label: "CTR", value: avgCtr ? +(avgCtr * 100).toFixed(2) : null, previous: prevCtr ? +(prevCtr * 100).toFixed(2) : null, delta: computeDelta(avgCtr, prevCtr), format: "percent" },
    { label: "Posición", value: avgPos ? +avgPos.toFixed(1) : null, previous: prevPos ? +prevPos.toFixed(1) : null, delta: avgPos && prevPos ? +((prevPos - avgPos) / prevPos * 100).toFixed(1) : null, format: "position" },
    { label: "Sesiones org.", value: sumSessions || null, previous: prevSessions || null, delta: computeDelta(sumSessions, prevSessions), format: "number" },
    { label: "Conversiones org.", value: sumConversions || null, previous: prevConversions || null, delta: computeDelta(sumConversions, prevConversions), format: "number" },
  ];

  // ── Daily points ────────────────────────────────────────────────────
  const current: DailyPoint[] = seoRows.map((r) => ({
    date: r.date.toISOString().slice(0, 10),
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr,
    position: r.position,
    sessionsOrganic: r.sessionsOrganic,
    conversionsOrganic: r.conversionsOrganic,
  }));

  const comparison: DailyPoint[] = compSeoRows.map((r) => ({
    date: r.date.toISOString().slice(0, 10),
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr,
    position: r.position,
    sessionsOrganic: r.sessionsOrganic,
    conversionsOrganic: r.conversionsOrganic,
  }));

  // ── Query table ─────────────────────────────────────────────────────
  // Get brand terms for filtering
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { brandTerms: true },
  });
  const brandTerms = (client?.brandTerms ?? []).map((t) => t.toLowerCase());

  // Aggregate queries for the period
  // Aggregate queries with top page (for section filter)
  const queryAgg = await prisma.$queryRaw<Array<{
    query: string;
    top_page: string | null;
    clicks: bigint;
    impressions: bigint;
    avg_ctr: number | null;
    avg_position: number | null;
  }>>`
    SELECT
      query,
      (ARRAY_AGG(page ORDER BY clicks DESC))[1] AS top_page,
      SUM(clicks)::bigint AS clicks,
      SUM(impressions)::bigint AS impressions,
      CASE WHEN SUM(impressions) > 0 THEN SUM(clicks)::float / SUM(impressions) ELSE NULL END AS avg_ctr,
      AVG(position) AS avg_position
    FROM "QueryDailySnapshot"
    WHERE "clientId" = ${clientId}
      AND date >= ${from} AND date <= ${to}
      AND device = ${filters.device || "all"}
      AND country = ${filters.country || "all"}
    GROUP BY query
    ORDER BY SUM(clicks) DESC
    LIMIT 200
  `;

  // Get comparison period query data for deltas
  let compQueryMap = new Map<string, { clicks: number; position: number | null }>();
  if (compRange) {
    const compQ = await prisma.$queryRaw<Array<{
      query: string;
      clicks: bigint;
      avg_position: number | null;
    }>>`
      SELECT
        query,
        SUM(clicks)::bigint AS clicks,
        AVG(position) AS avg_position
      FROM "QueryDailySnapshot"
      WHERE "clientId" = ${clientId}
        AND date >= ${compRange.from} AND date <= ${compRange.to}
        AND device = ${filters.device || "all"}
        AND country = ${filters.country || "all"}
      GROUP BY query
    `;
    compQueryMap = new Map(compQ.map((r) => [r.query, { clicks: Number(r.clicks), position: r.avg_position }]));
  }

  // Get intents for the queries
  const queryStrings = queryAgg.map((q) => q.query);
  const intents = queryStrings.length > 0
    ? await prisma.keywordIntent.findMany({
        where: { keyword: { in: queryStrings } },
        select: { keyword: true, mainIntent: true, isQuestion: true },
      })
    : [];
  const intentMap = new Map(intents.map((i) => [i.keyword, i]));

  let queries: QueryRow[] = queryAgg.map((q) => {
    const intent = intentMap.get(q.query);
    const comp = compQueryMap.get(q.query);
    const isBranded = brandTerms.length > 0 && brandTerms.some((bt) => q.query.toLowerCase().includes(bt));

    return {
      query: q.query,
      intent: intent?.mainIntent ?? null,
      isQuestion: intent?.isQuestion ?? false,
      clicks: Number(q.clicks),
      impressions: Number(q.impressions),
      ctr: q.avg_ctr ? +(q.avg_ctr * 100).toFixed(2) : null,
      position: q.avg_position ? +q.avg_position.toFixed(1) : null,
      deltaClicks: comp ? Number(q.clicks) - comp.clicks : null,
      deltaPosition: comp?.position && q.avg_position ? +(comp.position - q.avg_position).toFixed(1) : null,
      _branded: isBranded,
      _topPage: q.top_page,
    };
  });

  // Apply filters
  if (filters.brand === "branded") queries = queries.filter((q) => (q as unknown as { _branded: boolean })._branded);
  if (filters.brand === "non-branded") queries = queries.filter((q) => !(q as unknown as { _branded: boolean })._branded);
  if (filters.intent && filters.intent !== "all") queries = queries.filter((q) => q.intent === filters.intent);
  if (filters.section) {
    const sectionPrefix = filters.section.toLowerCase();
    queries = queries.filter((q) => {
      const page = (q as unknown as { _topPage?: string })._topPage;
      return page ? page.toLowerCase().includes(sectionPrefix) : false;
    });
  }

  // Clean up internal fields
  queries = queries.map((q) => {
    const { _branded: _, _topPage: _p, ...clean } = q as unknown as QueryRow & { _branded: boolean; _topPage?: string };
    return clean;
  });

  // ── Intent breakdown (for stacked bar chart) ──────────────────────
  const intentBreakdown = await prisma.$queryRaw<Array<{
    date: Date;
    intent: string;
    total_clicks: bigint;
  }>>`
    SELECT
      q.date,
      COALESCE(ki."mainIntent", 'unknown') AS intent,
      SUM(q.clicks)::bigint AS total_clicks
    FROM "QueryDailySnapshot" q
    LEFT JOIN "KeywordIntent" ki ON LOWER(q.query) = ki.keyword AND ki.language = 'es'
    WHERE q."clientId" = ${clientId}
      AND q.date >= ${from} AND q.date <= ${to}
      AND q.device = ${filters.device || "all"}
      AND q.country = ${filters.country || "all"}
    GROUP BY q.date, ki."mainIntent"
    ORDER BY q.date
  `;

  // Pivot intent breakdown
  const intentByDate = new Map<string, { informational: number; commercial: number; transactional: number; navigational: number }>();
  for (const row of intentBreakdown) {
    const dk = row.date.toISOString().slice(0, 10);
    const entry = intentByDate.get(dk) ?? { informational: 0, commercial: 0, transactional: 0, navigational: 0 };
    const intent = row.intent as keyof typeof entry;
    if (intent in entry) {
      entry[intent] += Number(row.total_clicks);
    }
    intentByDate.set(dk, entry);
  }

  // ── Rank distribution (from KeywordRanking) ───────────────────────
  const rankDist = await prisma.$queryRaw<Array<{
    date: Date;
    top3: bigint;
    top10: bigint;
    top20: bigint;
  }>>`
    SELECT
      date,
      COUNT(*) FILTER (WHERE position <= 3)::bigint AS top3,
      COUNT(*) FILTER (WHERE position > 3 AND position <= 10)::bigint AS top10,
      COUNT(*) FILTER (WHERE position > 10 AND position <= 20)::bigint AS top20
    FROM "KeywordRanking"
    WHERE "keywordId" IN (SELECT id FROM "Keyword" WHERE "clientId" = ${clientId} AND "deletedAt" IS NULL)
      AND date >= ${from} AND date <= ${to}
    GROUP BY date
    ORDER BY date
  `;

  // ── Task markers (completed tasks from plan/cycle in the period) ────
  const completedTasks = await prisma.planTask.findMany({
    where: {
      plan: { clientId },
      status: "DONE",
      completedAt: { gte: from, lte: to },
    },
    select: { title: true, completedAt: true },
    orderBy: { completedAt: "asc" },
  });

  const taskMarkers: TaskMarker[] = completedTasks
    .filter((t) => t.completedAt)
    .map((t) => ({
      date: t.completedAt!.toISOString().slice(0, 10),
      title: t.title,
    }));

  return {
    kpis,
    current,
    comparison,
    queries: queries.slice(0, 50),
    intentBreakdown: Array.from(intentByDate.entries()).map(([date, v]) => ({ date, ...v })),
    rankDistribution: rankDist.map((r) => ({
      date: r.date.toISOString().slice(0, 10),
      top3: Number(r.top3),
      top10: Number(r.top10),
      top20: Number(r.top20),
    })),
    taskMarkers,
    hasData: seoRows.length > 0,
    sectionActive,
  };
}
