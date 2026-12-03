"use server";

import { Queue } from "bullmq";
import { redisBullMQ } from "@/lib/redis";
import { getSession, emailToSlug } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { UserRole } from "@prisma/client";
import { normalizeDomain } from "@/lib/normalize-domain";

// ─── Trigger tracking ────────────────────────────────────────────────────────

export async function actionTriggerRankTracking(
  clientId: string,
  mode: "priority" | "bulk",
): Promise<{ ok?: true; error?: string }> {
  const session = await getSession();
  if (session?.user?.role !== UserRole.ADMIN) {
    return { error: "Solo ADMIN puede disparar tracking manual" };
  }

  const queue = new Queue("data-collection", { connection: redisBullMQ });
  await queue.add(
    `tracking:rankings-${mode}`,
    { clientId, mode },
    { jobId: `manual-${mode}-${clientId}-${Date.now()}` },
  );
  await queue.close();

  return { ok: true };
}

/** Re-run a single FAILED keyword */
export async function actionRerunKeyword(
  keywordId: string,
): Promise<{ ok?: true; error?: string }> {
  const session = await getSession();
  if (session?.user?.role !== UserRole.ADMIN) {
    return { error: "Solo ADMIN puede relanzar keywords" };
  }

  const keyword = await prisma.keyword.findUnique({
    where: { id: keywordId },
    select: { id: true, clientId: true, isPriority: true },
  });
  if (!keyword) return { error: "Keyword no encontrada." };

  const queue = new Queue("data-collection", { connection: redisBullMQ });
  await queue.add(
    `tracking:rankings-${keyword.isPriority ? "priority" : "bulk"}`,
    { clientId: keyword.clientId, mode: keyword.isPriority ? "priority" : "bulk", keywordIds: [keywordId] },
    { jobId: `rerun-${keywordId}-${Date.now()}` },
  );
  await queue.close();

  return { ok: true };
}

// ─── URL objetivo ────────────────────────────────────────────────────────────

interface TargetUrlResult {
  ok: boolean;
  error?: string;
  updated?: number;
}

/** Validate that a URL belongs to the client's domain */
function validateUrlForClient(url: string, clientDomain: string | null): string | null {
  if (!url.trim()) return null; // empty = clear

  try {
    // Add scheme if missing
    const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const parsed = new URL(withScheme);
    const urlDomain = normalizeDomain(parsed.hostname);

    if (!urlDomain) return "URL inválida.";

    if (clientDomain) {
      const normalizedClient = normalizeDomain(clientDomain);
      if (normalizedClient && urlDomain !== normalizedClient) {
        return `La URL no es del dominio del cliente (${normalizedClient}). Dominio de la URL: ${urlDomain}`;
      }
    }

    return null; // valid
  } catch {
    return "URL inválida.";
  }
}

/** Set targetUrl for a single keyword */
export async function actionSetTargetUrl(
  keywordId: string,
  targetUrl: string,
): Promise<TargetUrlResult> {
  const session = await getSession();
  if (!session?.user) return { ok: false, error: "No autenticado." };

  const keyword = await prisma.keyword.findUnique({
    where: { id: keywordId },
    select: { id: true, clientId: true, client: { select: { domain: true } } },
  });
  if (!keyword) return { ok: false, error: "Keyword no encontrada." };

  const cleanUrl = targetUrl.trim();
  const slug = emailToSlug(session.user.email);
  const now = new Date();

  if (cleanUrl) {
    const validationError = validateUrlForClient(cleanUrl, keyword.client.domain);
    if (validationError) return { ok: false, error: validationError };
  }

  await prisma.keyword.update({
    where: { id: keywordId },
    data: {
      targetUrl: cleanUrl || null,
      targetUrlChangedBy: slug,
      targetUrlChangedAt: now,
    },
  });

  return { ok: true, updated: 1 };
}

/** Batch set targetUrl for multiple keywords */
export async function actionBatchSetTargetUrl(
  updates: Array<{ keywordId: string; targetUrl: string }>,
): Promise<TargetUrlResult> {
  const session = await getSession();
  if (!session?.user) return { ok: false, error: "No autenticado." };

  if (updates.length === 0) return { ok: false, error: "No hay cambios." };
  if (updates.length > 200) return { ok: false, error: "Máximo 200 keywords por lote." };

  // Load all keywords with their client domains
  const keywordIds = updates.map((u) => u.keywordId);
  const keywords = await prisma.keyword.findMany({
    where: { id: { in: keywordIds } },
    select: { id: true, clientId: true, client: { select: { domain: true } } },
  });
  const kwMap = new Map(keywords.map((k) => [k.id, k]));

  // Validate all
  const errors: string[] = [];
  for (const { keywordId, targetUrl } of updates) {
    const kw = kwMap.get(keywordId);
    if (!kw) { errors.push(`Keyword ${keywordId.slice(0, 8)} no encontrada.`); continue; }
    const cleanUrl = targetUrl.trim();
    if (cleanUrl) {
      const err = validateUrlForClient(cleanUrl, kw.client.domain);
      if (err) errors.push(`${keywordId.slice(0, 8)}: ${err}`);
    }
  }
  if (errors.length > 0) {
    return { ok: false, error: errors.join(" | ") };
  }

  const slug = emailToSlug(session.user.email);
  const now = new Date();

  // Execute all updates in a transaction
  await prisma.$transaction(
    updates.map(({ keywordId, targetUrl }) =>
      prisma.keyword.update({
        where: { id: keywordId },
        data: {
          targetUrl: targetUrl.trim() || null,
          targetUrlChangedBy: slug,
          targetUrlChangedAt: now,
        },
      })
    )
  );

  return { ok: true, updated: updates.length };
}

// ─── Duplicates ──────────────────────────────────────────────────────────────

import {
  findDuplicateKeywords,
  findDuplicateRuns,
  mergeKeyword,
  deleteDuplicateRuns,
  type DuplicateKeywordGroup,
  type DuplicateRunGroup,
} from "@/lib/keyword-dedup";

export type { DuplicateKeywordGroup, DuplicateRunGroup };

/** Get duplicate keywords and duplicate runs for a client */
export async function actionGetDuplicates(
  clientId: string,
): Promise<{
  keywords: DuplicateKeywordGroup[];
  runs: DuplicateRunGroup[];
}> {
  const session = await getSession();
  if (!session?.user) return { keywords: [], runs: [] };

  const since = new Date(Date.now() - 30 * 86400000); // last 30 days
  const [keywords, runs] = await Promise.all([
    findDuplicateKeywords(clientId),
    findDuplicateRuns(clientId, since),
  ]);

  return { keywords, runs };
}

/** Merge a duplicate keyword into the survivor */
export async function actionMergeKeyword(
  survivorId: string,
  dupeId: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session?.user) return { ok: false, error: "No autenticado." };

  // Verify both exist and belong to same client
  const [survivor, dupe] = await Promise.all([
    prisma.keyword.findUnique({ where: { id: survivorId }, select: { clientId: true } }),
    prisma.keyword.findUnique({ where: { id: dupeId }, select: { clientId: true, deletedAt: true } }),
  ]);
  if (!survivor || !dupe) return { ok: false, error: "Keyword no encontrada." };
  if (survivor.clientId !== dupe.clientId) return { ok: false, error: "Las keywords no son del mismo cliente." };
  if (dupe.deletedAt) return { ok: false, error: "La keyword duplicada ya fue eliminada." };
  if (survivorId === dupeId) return { ok: false, error: "No se puede fusionar una keyword consigo misma." };

  await mergeKeyword(survivorId, dupeId);
  return { ok: true };
}

/** Auto-merge all recommended duplicate keywords for a client */
export async function actionAutoMergeAllKeywords(
  clientId: string,
): Promise<{ ok: boolean; merged: number; error?: string }> {
  const session = await getSession();
  if (!session?.user) return { ok: false, merged: 0, error: "No autenticado." };

  const groups = await findDuplicateKeywords(clientId);
  let merged = 0;

  for (const group of groups) {
    const survivor = group.keywords.find((k) => k.keepRecommended);
    if (!survivor) continue;
    for (const kw of group.keywords) {
      if (kw.id === survivor.id) continue;
      await mergeKeyword(survivor.id, kw.id);
      merged++;
    }
  }

  return { ok: true, merged };
}

/** Clean duplicate runs: keep best, delete rest, for all dupes in last 30 days */
export async function actionCleanDuplicateRuns(
  clientId: string,
): Promise<{ ok: boolean; deleted: number; error?: string }> {
  const session = await getSession();
  if (!session?.user) return { ok: false, deleted: 0, error: "No autenticado." };

  const since = new Date(Date.now() - 30 * 86400000);
  const groups = await findDuplicateRuns(clientId, since);
  let deleted = 0;

  for (const group of groups) {
    const keepId = group.rankings.find((r) => r.keepRecommended)?.id;
    if (!keepId) continue;
    const toDelete = group.rankings.filter((r) => r.id !== keepId).map((r) => r.id);
    deleted += await deleteDuplicateRuns(keepId, toDelete);
  }

  return { ok: true, deleted };
}
