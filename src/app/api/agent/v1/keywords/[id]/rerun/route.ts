export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { Queue } from "bullmq";
import { prisma } from "@/lib/db";
import { redisBullMQ } from "@/lib/redis";
import { withAgentAuth } from "@/lib/agent-auth";

/**
 * POST /api/agent/v1/keywords/{id}/rerun
 *
 * Re-queue a keyword for ranking check. Useful for retrying FAILED keywords.
 * Rate-limited: max 1 rerun per keyword per 10 minutes.
 */
async function handlePost(
  _req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const keywordId = params.id;

  const keyword = await prisma.keyword.findUnique({
    where: { id: keywordId },
    select: { id: true, term: true, clientId: true, isPriority: true, deletedAt: true },
  });
  if (!keyword) {
    return NextResponse.json({ error: "Keyword not found" }, { status: 404 });
  }
  if (keyword.deletedAt) {
    return NextResponse.json({ error: "Keyword is deleted" }, { status: 409 });
  }

  // Rate limit: check if recently rerun
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
  const recentRanking = await prisma.keywordRanking.findFirst({
    where: {
      keywordId,
      checkedAt: { gte: tenMinutesAgo },
    },
    select: { id: true, checkedAt: true },
  });
  if (recentRanking) {
    return NextResponse.json(
      { error: "Keyword was checked less than 10 minutes ago. Wait before retrying.", lastChecked: recentRanking.checkedAt?.toISOString() },
      { status: 429 }
    );
  }

  const mode = keyword.isPriority ? "priority" : "bulk";
  const queue = new Queue("data-collection", { connection: redisBullMQ });
  await queue.add(
    `tracking:rankings-${mode}`,
    { clientId: keyword.clientId, mode, keywordIds: [keywordId] },
    { jobId: `agent-rerun-${keywordId}-${Date.now()}` },
  );
  await queue.close();

  return NextResponse.json({
    id: keywordId,
    term: keyword.term,
    status: "queued",
    mode,
  }, { status: 202 });
}

export const POST = withAgentAuth(handlePost);
