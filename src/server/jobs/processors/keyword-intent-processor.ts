/**
 * Keyword Intent Classifier
 *
 * Classifies query intents via DataForSEO Labs search_intent endpoint.
 * Global cache (KeywordIntent table) — not per-client.
 * Reclassifies after 180 days. Batches of 700 keywords per API call.
 * Cost: ~$0.0015 per keyword. Guards at $20 total.
 *
 * Also sets isQuestion via regex for Spanish question words.
 */

import { prisma } from "@/lib/db";

const BATCH_SIZE = 700;
const COST_PER_KEYWORD = 0.0015;
const MAX_COST_USD = 20;
const RECLASSIFY_DAYS = 180;

const QUESTION_REGEX = /^(qué|que|cómo|como|cuánto|cuanto|cuántos|cuantos|dónde|donde|por qué|por que|cuál|cual|cuáles|cuales|quién|quien|es\s|son\s|tiene\s|hay\s|se puede|puedo|cuando|cuándo)\b/i;

interface DfsSearchIntentResult {
  keyword: string;
  keyword_intent: {
    label: string;
    probability: number;
  };
  secondary_keyword_intents?: Array<{
    label: string;
    probability: number;
  }>;
}

/**
 * Classify keywords that don't have an intent yet (or are stale).
 * Returns the number of keywords classified and total cost.
 */
export async function classifyKeywordIntents(
  keywords: string[],
  language = "es",
  country = 2484, // Mexico
): Promise<{ classified: number; cost: number; skipped: number }> {
  if (keywords.length === 0) return { classified: 0, cost: 0, skipped: 0 };

  // Deduplicate and lowercase
  const unique = Array.from(new Set(keywords.map((k) => k.toLowerCase().trim()))).filter(Boolean);

  // Check which ones need classification
  const staleDate = new Date(Date.now() - RECLASSIFY_DAYS * 86400000);
  const existing = await prisma.keywordIntent.findMany({
    where: {
      keyword: { in: unique },
      language,
      classifiedAt: { gt: staleDate },
    },
    select: { keyword: true },
  });

  const existingSet = new Set(existing.map((e) => e.keyword));
  const toClassify = unique.filter((k) => !existingSet.has(k));

  if (toClassify.length === 0) {
    return { classified: 0, cost: 0, skipped: unique.length };
  }

  // Cost guard
  const estimatedCost = toClassify.length * COST_PER_KEYWORD;
  if (estimatedCost > MAX_COST_USD) {
    console.warn(
      `[keyword-intent] Cost guard: ${toClassify.length} keywords would cost ~$${estimatedCost.toFixed(2)} (limit: $${MAX_COST_USD}). Stopping.`,
    );
    return { classified: 0, cost: 0, skipped: toClassify.length };
  }

  let classified = 0;
  let totalCost = 0;

  // Process in batches
  for (let i = 0; i < toClassify.length; i += BATCH_SIZE) {
    const batch = toClassify.slice(i, i + BATCH_SIZE);
    const batchCost = batch.length * COST_PER_KEYWORD;

    try {
      const results = await callSearchIntent(batch, language, country);
      totalCost += batchCost;

      // Log API usage
      await logUsage("dataforseo_labs/google/search_intent/live", batchCost);

      for (const result of results) {
        const kw = result.keyword.toLowerCase();
        const mainIntent = result.keyword_intent?.label ?? "informational";
        const secondaryIntents = (result.secondary_keyword_intents ?? [])
          .map((s) => s.label)
          .filter((l) => l !== mainIntent);
        const isQuestion = QUESTION_REGEX.test(kw);

        await prisma.keywordIntent.upsert({
          where: { keyword_language: { keyword: kw, language } },
          create: {
            keyword: kw,
            language,
            mainIntent,
            secondaryIntents,
            isQuestion,
            classifiedAt: new Date(),
          },
          update: {
            mainIntent,
            secondaryIntents,
            isQuestion,
            classifiedAt: new Date(),
          },
        });
        classified++;
      }
    } catch (err) {
      console.error(`[keyword-intent] Batch ${i}-${i + batch.length} failed:`, err);
    }
  }

  console.log(
    `[keyword-intent] Classified ${classified}/${toClassify.length} keywords, cost: $${totalCost.toFixed(4)}`,
  );

  return { classified, cost: totalCost, skipped: existingSet.size };
}

// ─── DataForSEO API call ────────────────────────────────────────────────────

async function callSearchIntent(
  keywords: string[],
  language: string,
  locationCode: number,
): Promise<DfsSearchIntentResult[]> {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) {
    throw new Error("DATAFORSEO_LOGIN/PASSWORD not set");
  }

  const auth = Buffer.from(`${login}:${password}`).toString("base64");
  const res = await fetch(
    "https://api.dataforseo.com/v3/dataforseo_labs/google/search_intent/live",
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        {
          keywords,
          language_code: language,
          location_code: locationCode,
        },
      ]),
      signal: AbortSignal.timeout(60_000),
    },
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`DFS search_intent ${res.status}: ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  const items = data?.tasks?.[0]?.result ?? [];
  return items as DfsSearchIntentResult[];
}

// ─── Usage logging ──────────────────────────────────────────────────────────

async function logUsage(endpoint: string, cost: number): Promise<void> {
  try {
    const { Decimal } = await import("@prisma/client/runtime/library");
    await prisma.apiUsage.create({
      data: {
        provider: "dataforseo",
        endpoint,
        cost: new Decimal(cost.toFixed(6)),
      },
    });
  } catch {
    console.warn(`[keyword-intent] Could not log usage: $${cost.toFixed(4)}`);
  }
}

/**
 * Helper: check if a keyword is a question (Spanish).
 * Exported for use in the UI without DB access.
 */
export function isQuestionKeyword(keyword: string): boolean {
  return QUESTION_REGEX.test(keyword.toLowerCase());
}
