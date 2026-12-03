export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

function normalizeUrlForComparison(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const path = parsed.pathname.replace(/\/$/, "") || "/";
    return `${host}${path}`;
  } catch { return url.toLowerCase(); }
}

/**
 * GET /api/agent/v1/clients/{id}/rankings?from=&to=
 *
 * Returns keyword ranking history with position, URL, urlMatch, cannibalization, and date.
 */
async function handler(
  req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const clientId = params.id;

  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true },
  });
  if (!client) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const now = new Date();
  const fromParam = req.nextUrl.searchParams.get("from");
  const toParam = req.nextUrl.searchParams.get("to");
  const from = fromParam ? new Date(fromParam) : new Date(now.getTime() - 30 * 86400000);
  const to = toParam ? new Date(toParam) : now;

  if (isNaN(from.getTime()) || isNaN(to.getTime())) {
    return NextResponse.json({ error: "Invalid date format. Use ISO 8601." }, { status: 400 });
  }

  const rankings = await prisma.keywordRanking.findMany({
    where: {
      keyword: { clientId, deletedAt: null },
      date: { gte: from, lte: to },
    },
    select: {
      position: true,
      rankingUrl: true,
      urlMatch: true,
      superseded: true,
      hasAiOverview: true,
      aiOverviewAsync: true,
      aiOverviewCited: true,
      delta: true,
      date: true,
      fetchStatus: true,
      depth: true,
      locationCode: true,
      checkedAt: true,
      keyword: { select: { id: true, term: true, isPriority: true, targetUrl: true, category: true, country: true, language: true } },
    },
    orderBy: [{ date: "desc" }, { keyword: { term: "asc" } }],
    take: 2000,
  });

  // Compute urlMatch on-the-fly for records where it's null but targetUrl exists
  // Also build cannibalization data per keyword (14-day window)
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 86400000);
  const cannibalMap = new Map<string, Map<string, string>>(); // keywordId → normalized→original

  for (const r of rankings) {
    if (r.rankingUrl && +r.date >= +fourteenDaysAgo && (r.fetchStatus === "OK" || r.fetchStatus === null)) {
      const key = r.keyword.id;
      if (!cannibalMap.has(key)) cannibalMap.set(key, new Map());
      const norm = normalizeUrlForComparison(r.rankingUrl);
      if (norm) cannibalMap.get(key)!.set(norm, r.rankingUrl);
    }
  }

  const data = rankings.map((r) => {
    // Compute urlMatch if not stored
    let urlMatch = r.urlMatch;
    if (urlMatch === null && r.keyword.targetUrl && r.rankingUrl) {
      urlMatch = normalizeUrlForComparison(r.keyword.targetUrl) === normalizeUrlForComparison(r.rankingUrl);
    }

    // Cannibalization for this keyword
    const urlSet = cannibalMap.get(r.keyword.id);
    const cannibalization = urlSet && urlSet.size >= 2 ? Array.from(urlSet.values()) : [];

    return {
      keywordId: r.keyword.id,
      keyword: r.keyword.term,
      isPriority: r.keyword.isPriority,
      category: r.keyword.category,
      country: r.keyword.country,
      language: r.keyword.language,
      position: r.position,
      rankingUrl: r.rankingUrl,
      targetUrl: r.keyword.targetUrl,
      urlMatch,
      superseded: r.superseded,
      hasAiOverview: r.hasAiOverview ?? null,
      aiOverviewAsync: r.aiOverviewAsync ?? null,
      aiOverviewCited: r.aiOverviewCited ?? null,
      cannibalization,
      delta: r.delta,
      fetchStatus: r.fetchStatus ?? (r.position != null ? "OK" : "NOT_IN_TOP_N"),
      depth: r.depth ?? null,
      locationCode: r.locationCode ?? null,
      checkedAt: r.checkedAt?.toISOString() ?? r.date.toISOString(),
      date: r.date.toISOString(),
    };
  });

  return NextResponse.json({
    period: { from: from.toISOString(), to: to.toISOString() },
    count: data.length,
    rankings: data,
  });
}

export const GET = withAgentAuth(handler);
