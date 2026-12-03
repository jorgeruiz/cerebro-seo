export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { normalizeDomain } from "@/lib/normalize-domain";

// ─── PATCH /api/agent/v1/keywords/batch ─────────────────────────────────────
// Batch update targetUrl for multiple keywords.

const batchSchema = z.array(z.object({
  id: z.string().min(1),
  targetUrl: z.string().max(500).nullable(),
})).min(1).max(200);

async function handlePatch(
  req: NextRequest,
  _ctx: { params: Record<string, string> }
) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updates = parsed.data;
  const keywordIds = updates.map((u) => u.id);

  // Load all keywords with their client domains
  const keywords = await prisma.keyword.findMany({
    where: { id: { in: keywordIds } },
    select: { id: true, term: true, client: { select: { domain: true } } },
  });
  const kwMap = new Map(keywords.map((k) => [k.id, k]));

  // Validate
  const errors: Array<{ id: string; error: string }> = [];
  for (const { id, targetUrl } of updates) {
    const kw = kwMap.get(id);
    if (!kw) { errors.push({ id, error: "Keyword not found" }); continue; }
    const url = targetUrl?.trim() || null;
    if (url && kw.client.domain) {
      try {
        const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        const urlDomain = normalizeDomain(new URL(withScheme).hostname);
        const clientDomain = normalizeDomain(kw.client.domain);
        if (urlDomain && clientDomain && urlDomain !== clientDomain) {
          errors.push({ id, error: `Domain mismatch: ${urlDomain} vs ${clientDomain}` });
        }
      } catch {
        errors.push({ id, error: "Invalid URL format" });
      }
    }
  }

  if (errors.length > 0) {
    return NextResponse.json({ error: "Validation errors", errors }, { status: 422 });
  }

  const now = new Date();
  await prisma.$transaction(
    updates.map(({ id, targetUrl }) =>
      prisma.keyword.update({
        where: { id },
        data: {
          targetUrl: targetUrl?.trim() || null,
          targetUrlChangedBy: "agent",
          targetUrlChangedAt: now,
        },
      })
    )
  );

  return NextResponse.json({
    updated: updates.length,
    changedAt: now.toISOString(),
  });
}

export const PATCH = withAgentAuth(handlePatch);
