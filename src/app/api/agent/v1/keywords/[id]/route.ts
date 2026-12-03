export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { normalizeDomain } from "@/lib/normalize-domain";

// ─── PATCH /api/agent/v1/keywords/{id} ──────────────────────────────────────
// Update targetUrl for a keyword. Agent is identified as "agent" in audit trail.

const patchSchema = z.object({
  targetUrl: z.string().max(500).nullable(),
});

async function handlePatch(
  req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const keywordId = params.id;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const keyword = await prisma.keyword.findUnique({
    where: { id: keywordId },
    select: { id: true, term: true, clientId: true, client: { select: { domain: true } } },
  });
  if (!keyword) {
    return NextResponse.json({ error: "Keyword not found" }, { status: 404 });
  }

  const targetUrl = parsed.data.targetUrl?.trim() || null;

  // Validate domain if targetUrl provided
  if (targetUrl && keyword.client.domain) {
    try {
      const withScheme = /^https?:\/\//i.test(targetUrl) ? targetUrl : `https://${targetUrl}`;
      const urlDomain = normalizeDomain(new URL(withScheme).hostname);
      const clientDomain = normalizeDomain(keyword.client.domain);
      if (urlDomain && clientDomain && urlDomain !== clientDomain) {
        return NextResponse.json(
          { error: `URL domain "${urlDomain}" does not match client domain "${clientDomain}"` },
          { status: 422 }
        );
      }
    } catch {
      return NextResponse.json({ error: "Invalid URL format" }, { status: 422 });
    }
  }

  const updated = await prisma.keyword.update({
    where: { id: keywordId },
    data: {
      targetUrl,
      targetUrlChangedBy: "agent",
      targetUrlChangedAt: new Date(),
    },
    select: { id: true, term: true, targetUrl: true, targetUrlChangedBy: true, targetUrlChangedAt: true },
  });

  return NextResponse.json({
    id: updated.id,
    term: updated.term,
    targetUrl: updated.targetUrl,
    changedBy: updated.targetUrlChangedBy,
    changedAt: updated.targetUrlChangedAt?.toISOString() ?? null,
  });
}

// ─── GET /api/agent/v1/keywords/{id} ────────────────────────────────────────

async function handleGet(
  _req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const keywordId = params.id;

  const keyword = await prisma.keyword.findUnique({
    where: { id: keywordId },
    select: {
      id: true, term: true, clientId: true, country: true, language: true,
      targetUrl: true, targetUrlChangedBy: true, targetUrlChangedAt: true,
      isPriority: true, category: true, createdAt: true, deletedAt: true,
    },
  });
  if (!keyword) {
    return NextResponse.json({ error: "Keyword not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: keyword.id,
    term: keyword.term,
    clientId: keyword.clientId,
    country: keyword.country,
    language: keyword.language,
    targetUrl: keyword.targetUrl,
    targetUrlChangedBy: keyword.targetUrlChangedBy,
    targetUrlChangedAt: keyword.targetUrlChangedAt?.toISOString() ?? null,
    isPriority: keyword.isPriority,
    category: keyword.category,
    createdAt: keyword.createdAt.toISOString(),
    deleted: !!keyword.deletedAt,
  });
}

// ─── DELETE /api/agent/v1/keywords/{id} ──────────────────────────────────────
// Soft-delete a keyword.

async function handleDelete(
  _req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const keywordId = params.id;

  const keyword = await prisma.keyword.findUnique({
    where: { id: keywordId },
    select: { id: true, deletedAt: true },
  });
  if (!keyword) {
    return NextResponse.json({ error: "Keyword not found" }, { status: 404 });
  }
  if (keyword.deletedAt) {
    return NextResponse.json({ error: "Keyword already deleted" }, { status: 409 });
  }

  await prisma.keyword.update({
    where: { id: keywordId },
    data: { deletedAt: new Date() },
  });

  return NextResponse.json({ id: keywordId, deleted: true });
}

export const GET = withAgentAuth(handleGet);
export const PATCH = withAgentAuth(handlePatch);
export const DELETE = withAgentAuth(handleDelete);
