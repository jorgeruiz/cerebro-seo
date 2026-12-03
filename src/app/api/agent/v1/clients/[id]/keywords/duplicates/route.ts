export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { findDuplicateKeywords, findDuplicateRuns } from "@/lib/keyword-dedup";

/**
 * GET /api/agent/v1/clients/{id}/keywords/duplicates
 *
 * Returns duplicate keyword groups and duplicate run groups for a client.
 */
async function handleGet(
  _req: NextRequest,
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

  const since = new Date(Date.now() - 30 * 86400000);
  const [keywordDuplicates, runDuplicates] = await Promise.all([
    findDuplicateKeywords(clientId),
    findDuplicateRuns(clientId, since),
  ]);

  return NextResponse.json({
    duplicateKeywords: keywordDuplicates.map((g) => ({
      normalizedTerm: g.normalizedTerm,
      country: g.country,
      language: g.language,
      count: g.keywords.length,
      keywords: g.keywords.map((k) => ({
        id: k.id,
        term: k.term,
        isPriority: k.isPriority,
        targetUrl: k.targetUrl,
        category: k.category,
        rankingCount: k.rankingCount,
        latestRankingDate: k.latestRankingDate?.toISOString() ?? null,
        keepRecommended: k.keepRecommended,
      })),
    })),
    duplicateRuns: runDuplicates.map((g) => ({
      keywordId: g.keywordId,
      keywordTerm: g.keywordTerm,
      date: g.date,
      count: g.rankings.length,
      rankings: g.rankings.map((r) => ({
        id: r.id,
        position: r.position,
        rankingUrl: r.rankingUrl,
        fetchStatus: r.fetchStatus,
        checkedAt: r.checkedAt?.toISOString() ?? null,
        keepRecommended: r.keepRecommended,
      })),
    })),
    summary: {
      duplicateKeywordGroups: keywordDuplicates.length,
      totalDuplicateKeywords: keywordDuplicates.reduce((a, g) => a + g.keywords.length - 1, 0),
      duplicateRunGroups: runDuplicates.length,
      totalExtraRuns: runDuplicates.reduce((a, g) => a + g.rankings.length - 1, 0),
    },
  });
}

export const GET = withAgentAuth(handleGet);
