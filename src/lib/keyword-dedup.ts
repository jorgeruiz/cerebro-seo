/**
 * Keyword deduplication logic.
 *
 * Duplicate keyword = same clientId + normalized term + same country + same language.
 * Duplicate run = more than one ranking for the same keyword on the same day.
 */

import { prisma } from "@/lib/db";

/** Normalize keyword term for comparison: lowercase, trim, collapse whitespace, strip accents */
export function normalizeKeywordTerm(term: string): string {
  return term
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export interface DuplicateKeywordGroup {
  normalizedTerm: string;
  country: string;
  language: string;
  keywords: Array<{
    id: string;
    term: string;
    isPriority: boolean;
    targetUrl: string | null;
    category: string | null;
    createdAt: Date;
    rankingCount: number;
    latestRankingDate: Date | null;
    /** true = this is the recommended survivor */
    keepRecommended: boolean;
  }>;
}

export interface DuplicateRunGroup {
  keywordId: string;
  keywordTerm: string;
  date: string; // YYYY-MM-DD
  rankings: Array<{
    id: string;
    position: number | null;
    rankingUrl: string | null;
    fetchStatus: string | null;
    checkedAt: Date | null;
    /** true = recommended to keep */
    keepRecommended: boolean;
  }>;
}

/**
 * Find duplicate keywords for a client.
 * Groups keywords with the same normalized term + country + language.
 */
export async function findDuplicateKeywords(clientId: string): Promise<DuplicateKeywordGroup[]> {
  const keywords = await prisma.keyword.findMany({
    where: { clientId, deletedAt: null },
    select: {
      id: true,
      term: true,
      country: true,
      language: true,
      isPriority: true,
      targetUrl: true,
      category: true,
      createdAt: true,
      _count: { select: { rankings: true } },
      rankings: {
        orderBy: { date: "desc" },
        take: 1,
        select: { date: true },
      },
    },
  });

  // Group by normalized key
  const groups = new Map<string, typeof keywords>();
  for (const kw of keywords) {
    const key = `${normalizeKeywordTerm(kw.term)}|${kw.country}|${kw.language}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(kw);
  }

  const duplicates: DuplicateKeywordGroup[] = [];
  for (const [key, group] of Array.from(groups.entries())) {
    if (group.length < 2) continue;

    const [normTerm, country, language] = key.split("|");

    // Pick recommended survivor: prefer priority, then most rankings, then oldest
    const sorted = [...group].sort((a, b) => {
      if (a.isPriority !== b.isPriority) return a.isPriority ? -1 : 1;
      if (a._count.rankings !== b._count.rankings) return b._count.rankings - a._count.rankings;
      return +a.createdAt - +b.createdAt;
    });
    const survivorId = sorted[0].id;

    duplicates.push({
      normalizedTerm: normTerm,
      country,
      language,
      keywords: sorted.map((kw) => ({
        id: kw.id,
        term: kw.term,
        isPriority: kw.isPriority,
        targetUrl: kw.targetUrl,
        category: kw.category,
        createdAt: kw.createdAt,
        rankingCount: kw._count.rankings,
        latestRankingDate: kw.rankings[0]?.date ?? null,
        keepRecommended: kw.id === survivorId,
      })),
    });
  }

  return duplicates.sort((a, b) => b.keywords.length - a.keywords.length);
}

/**
 * Find duplicate runs (>1 ranking per keyword per day) for a client in a date range.
 */
export async function findDuplicateRuns(
  clientId: string,
  since: Date,
): Promise<DuplicateRunGroup[]> {
  // Get all rankings in the period
  const rankings = await prisma.keywordRanking.findMany({
    where: {
      keyword: { clientId, deletedAt: null },
      date: { gte: since },
    },
    select: {
      id: true,
      keywordId: true,
      date: true,
      position: true,
      rankingUrl: true,
      fetchStatus: true,
      checkedAt: true,
      keyword: { select: { term: true } },
    },
    orderBy: [{ keywordId: "asc" }, { date: "asc" }],
  });

  // Group by keywordId + date (day)
  const groups = new Map<string, typeof rankings>();
  for (const r of rankings) {
    const dayKey = `${r.keywordId}|${r.date.toISOString().slice(0, 10)}`;
    if (!groups.has(dayKey)) groups.set(dayKey, []);
    groups.get(dayKey)!.push(r);
  }

  const duplicates: DuplicateRunGroup[] = [];
  for (const [key, group] of Array.from(groups.entries())) {
    if (group.length < 2) continue;

    const [keywordId, dateStr] = key.split("|");

    // Pick best to keep: OK > NOT_IN_TOP_N > FAILED, then most recent checkedAt
    const statusPriority: Record<string, number> = { OK: 0, NOT_IN_TOP_N: 1, FAILED: 2, SKIPPED: 3 };
    const sorted = [...group].sort((a, b) => {
      const aP = statusPriority[a.fetchStatus ?? "OK"] ?? 1;
      const bP = statusPriority[b.fetchStatus ?? "OK"] ?? 1;
      if (aP !== bP) return aP - bP;
      // Most recent checkedAt wins
      return +(b.checkedAt ?? b.date) - +(a.checkedAt ?? a.date);
    });
    const keepId = sorted[0].id;

    duplicates.push({
      keywordId,
      keywordTerm: group[0].keyword.term,
      date: dateStr,
      rankings: sorted.map((r) => ({
        id: r.id,
        position: r.position,
        rankingUrl: r.rankingUrl,
        fetchStatus: r.fetchStatus,
        checkedAt: r.checkedAt,
        keepRecommended: r.id === keepId,
      })),
    });
  }

  return duplicates.sort((a, b) => b.rankings.length - a.rankings.length);
}

/**
 * Merge duplicate keywords: move all rankings from dupeId to survivorId, then soft-delete dupeId.
 * Also transfers task relationships.
 */
export async function mergeKeyword(survivorId: string, dupeId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Transfer rankings
    await tx.keywordRanking.updateMany({
      where: { keywordId: dupeId },
      data: { keywordId: survivorId },
    });

    // Transfer task relationships: load dupe's tasks, connect to survivor
    const dupe = await tx.keyword.findUnique({
      where: { id: dupeId },
      select: { affectedByTasks: { select: { id: true } } },
    });
    if (dupe?.affectedByTasks.length) {
      await tx.keyword.update({
        where: { id: survivorId },
        data: {
          affectedByTasks: {
            connect: dupe.affectedByTasks.map((t) => ({ id: t.id })),
          },
        },
      });
    }

    // Preserve targetUrl if survivor doesn't have one but dupe does
    const [survivor, dupeData] = await Promise.all([
      tx.keyword.findUnique({ where: { id: survivorId }, select: { targetUrl: true, isPriority: true } }),
      tx.keyword.findUnique({ where: { id: dupeId }, select: { targetUrl: true, isPriority: true, category: true } }),
    ]);
    const updates: Record<string, unknown> = {};
    if (!survivor?.targetUrl && dupeData?.targetUrl) {
      updates.targetUrl = dupeData.targetUrl;
    }
    if (!survivor?.isPriority && dupeData?.isPriority) {
      updates.isPriority = true;
    }
    if (Object.keys(updates).length > 0) {
      await tx.keyword.update({ where: { id: survivorId }, data: updates });
    }

    // Soft-delete the dupe
    await tx.keyword.update({
      where: { id: dupeId },
      data: { deletedAt: new Date() },
    });
  });
}

/**
 * Delete duplicate ranking runs: remove all but the keeper for a keyword+day combo.
 */
export async function deleteDuplicateRuns(keepId: string, deleteIds: string[]): Promise<number> {
  if (deleteIds.length === 0) return 0;
  const { count } = await prisma.keywordRanking.deleteMany({
    where: { id: { in: deleteIds } },
  });
  return count;
}
