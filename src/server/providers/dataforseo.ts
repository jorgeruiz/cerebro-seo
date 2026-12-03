import { redis } from "@/lib/redis";
import {
  SeoDataProvider,
  RankingResult,
  KeywordQuery,
  BacklinkOptions,
  BacklinkResult,
  BacklinksSummary,
  KeywordSuggestion,
  KeywordVolume,
  CompetitorData,
  SerpResult,
} from "./seo-data";

// ─── Config ───────────────────────────────────────────────────────────────────

const DFS_BASE_URL = "https://api.dataforseo.com/v3";

// Cache TTLs (seconds)
const TTL = {
  domainAuthority: 7 * 24 * 3600,   // 7 días
  backlinksSummary: 24 * 3600,       // 24 horas
  keywordVolume: 30 * 24 * 3600,     // 30 días
  // SERP tracking: NO cache (necesitamos histórico diario)
} as const;

// ─── HTTP helpers ─────────────────────────────────────────────────────────────

function getAuthHeader(): string {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) {
    throw new Error("DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD must be set in environment");
  }
  return "Basic " + Buffer.from(`${login}:${password}`).toString("base64");
}

interface DfsResponse<T> {
  status_code: number;
  status_message: string;
  tasks?: Array<{
    id: string;
    status_code: number;
    status_message: string;
    cost: number;
    result_count: number;
    result: T[] | null;
  }>;
  cost?: number;
}

/** Returns true if the HTTP status code is retryable (429 or 5xx). */
function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/** Adds jitter to exponential backoff delay. */
function backoffWithJitter(attempt: number): number {
  const base = Math.pow(2, attempt) * 1000;
  const jitter = Math.random() * 500;
  return base + jitter;
}

/**
 * Error class for non-retryable DataForSEO errors (4xx except 429).
 * Preserves the full error body for diagnostics.
 */
export class DfsClientError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly path: string,
    public readonly responseBody: string,
  ) {
    super(`DataForSEO HTTP ${httpStatus} on ${path}: ${responseBody.slice(0, 500)}`);
    this.name = "DfsClientError";
  }
}

/**
 * Validates that a DataForSEO task completed successfully.
 * task.status_code 20000 = OK.
 * Throws DfsTaskError if the task failed.
 */
export function assertTaskOk(task: { id: string; status_code: number; status_message: string }, path: string): void {
  if (task.status_code !== 20000) {
    throw new DfsTaskError(task.id, task.status_code, task.status_message, path);
  }
}

export class DfsTaskError extends Error {
  constructor(
    public readonly taskId: string,
    public readonly statusCode: number,
    public readonly statusMessage: string,
    public readonly path: string,
  ) {
    super(`DataForSEO task ${taskId} failed (${statusCode}): ${statusMessage} [${path}]`);
    this.name = "DfsTaskError";
  }
}

/**
 * Executes a DataForSEO POST request with smart retry:
 * - Retries on 429, 5xx, and network errors (3 attempts with jittered backoff).
 * - Fails fast on 4xx (client errors like 400, 401, 403, 404).
 * - Preserves full error body for diagnostics.
 */
async function dfsPost<T>(
  path: string,
  body: unknown,
  attempt = 1
): Promise<{ data: DfsResponse<T>; durationMs: number; cost: number }> {
  const start = Date.now();
  try {
    const res = await fetch(`${DFS_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: getAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      // 4xx (except 429) = client error, fail fast
      if (!isRetryableStatus(res.status)) {
        throw new DfsClientError(res.status, path, errText);
      }
      throw new Error(`DataForSEO HTTP ${res.status} on ${path}: ${errText.slice(0, 500)}`);
    }

    const data = (await res.json()) as DfsResponse<T>;
    const durationMs = Date.now() - start;

    const cost =
      data.tasks?.reduce((sum, t) => sum + (t.cost ?? 0), 0) ??
      data.cost ??
      0;

    return { data, durationMs, cost };
  } catch (err) {
    // Don't retry client errors
    if (err instanceof DfsClientError) throw err;

    if (attempt < 3) {
      const delayMs = backoffWithJitter(attempt);
      await new Promise((r) => setTimeout(r, delayMs));
      return dfsPost<T>(path, body, attempt + 1);
    }
    throw err;
  }
}

/**
 * Executes a DataForSEO GET request with smart retry (same policy as dfsPost).
 */
async function dfsGet<T>(
  path: string,
  attempt = 1
): Promise<{ data: DfsResponse<T>; durationMs: number; cost: number }> {
  const start = Date.now();
  try {
    const res = await fetch(`${DFS_BASE_URL}${path}`, {
      method: "GET",
      headers: { Authorization: getAuthHeader() },
    });

    if (!res.ok) {
      const errText = await res.text();
      if (!isRetryableStatus(res.status)) {
        throw new DfsClientError(res.status, path, errText);
      }
      throw new Error(`DataForSEO HTTP ${res.status} on ${path}: ${errText.slice(0, 500)}`);
    }

    const data = (await res.json()) as DfsResponse<T>;
    const durationMs = Date.now() - start;
    const cost =
      data.tasks?.reduce((sum, t) => sum + (t.cost ?? 0), 0) ??
      data.cost ??
      0;

    return { data, durationMs, cost };
  } catch (err) {
    if (err instanceof DfsClientError) throw err;

    if (attempt < 3) {
      const delayMs = backoffWithJitter(attempt);
      await new Promise((r) => setTimeout(r, delayMs));
      return dfsGet<T>(path, attempt + 1);
    }
    throw err;
  }
}

/**
 * Logs a DataForSEO API call to the ApiUsage table.
 * If the database is not available (e.g., during local dev before migration),
 * logs a warning to console and skips silently.
 */
async function logUsage(params: {
  endpoint: string;
  cost: number;
  clientId?: string;
}): Promise<void> {
  try {
    // Dynamic import to avoid crashing if Prisma client isn't generated yet
    const { prisma } = await import("@/lib/db");
    const { Decimal } = await import("@prisma/client/runtime/library");
    await prisma.apiUsage.create({
      data: {
        provider: "dataforseo",
        endpoint: params.endpoint,
        cost: new Decimal(params.cost.toFixed(6)),
        clientId: params.clientId ?? null,
      },
    });
  } catch {
    // DB not available (Docker not running, migration not applied, etc.)
    console.warn(
      `[ApiUsage] Could not log to DB — endpoint=${params.endpoint} cost=$${params.cost.toFixed(4)}`
    );
  }
}

// ─── DataForSeoProvider ───────────────────────────────────────────────────────

export class DataForSeoProvider implements SeoDataProvider {
  readonly name = "dataforseo";

  // ── getKeywordRanking ──────────────────────────────────────────────────────
  // SERP API, Live mode. Usado para verificaciones puntuales on-demand.
  // Costo: $0.002/req. NO se cachea — necesitamos histórico diario.

  async getKeywordRanking(params: {
    keyword: string;
    domain: string;
    country: string;
    language: string;
  }): Promise<RankingResult> {
    const { keyword, domain, country, language } = params;

    const { data, cost } = await dfsPost<DfsSerpItem>(
      "/serp/google/organic/live/regular",
      [
        {
          keyword,
          location_code: locationCode(country),
          language_code: language,
          depth: 100,
        },
      ]
    );

    void logUsage({ endpoint: "serp/organic/live", cost });

    const task = data.tasks?.[0];
    if (!task?.result) {
      return { keyword, domain, position: null, rankingUrl: null, searchEngine: "google", country, language, checkedAt: new Date() };
    }

    // Find the domain in the SERP results
    for (const item of task.result) {
      const items = (item as unknown as DfsSerpResult).items ?? [];
      for (const entry of items) {
        if (entry.type !== "organic") continue;
        const url: string = entry.url ?? "";
        if (domainMatches(url, domain, entry.breadcrumb)) {
          const isGoogleRedirect = url.includes("google.com/goto");
          const realUrl = isGoogleRedirect && entry.breadcrumb
            ? entry.breadcrumb.split(/\s*›/)[0].trim()
            : url;
          return {
            keyword,
            domain,
            position: entry.rank_absolute ?? null,
            rankingUrl: realUrl,
            searchEngine: "google",
            country,
            language,
            checkedAt: new Date(),
          };
        }
      }
    }

    return { keyword, domain, position: null, rankingUrl: null, searchEngine: "google", country, language, checkedAt: new Date() };
  }

  // ── bulkGetRankings ────────────────────────────────────────────────────────
  // SERP API, Standard Queue. Usado para tracking masivo programado.
  // Costo por depth: base $0.0006 (depth:10) + $0.0015 × (depth-10)/10
  //   depth:30 ≈ $0.00195/req  ← default para tracking
  //   depth:100 ≈ $0.0051/req  ← evitar en bulk
  // Envía las tasks y luego hace polling hasta que completan.

  async bulkGetRankings(keywords: KeywordQuery[], depth = 30, options?: { loadAsyncAiOverview?: boolean }): Promise<BulkRankingResult[]> {
    if (keywords.length === 0) return [];

    // Build a lookup by index for tag-based matching
    const keywordByIndex = new Map<number, KeywordQuery>();
    keywords.forEach((kw, i) => keywordByIndex.set(i, kw));

    // 1. Post tasks in batches of 100, using tag field with keyword index
    const BATCH_SIZE = 100;
    const taskIdToIndex = new Map<string, number>();

    for (let i = 0; i < keywords.length; i += BATCH_SIZE) {
      const batch = keywords.slice(i, i + BATCH_SIZE);
      const { data, cost } = await dfsPost<{ id: string }>(
        "/serp/google/organic/task_post",
        batch.map((kw, batchIdx) => ({
          keyword: kw.keyword,
          location_code: locationCode(kw.country),
          language_code: kw.language,
          depth,
          tag: String(i + batchIdx), // Use keyword index as tag for reliable matching
          ...(options?.loadAsyncAiOverview && { load_async_ai_overview: true }),
        }))
      );

      void logUsage({ endpoint: "serp/organic/task_post", cost });

      // Map task IDs to keyword indices
      if (data.tasks) {
        for (let j = 0; j < data.tasks.length; j++) {
          const task = data.tasks[j];
          if (task.id) {
            taskIdToIndex.set(task.id, i + j);
          }
        }
      }
    }

    // 2. Poll for results (max 10 min, checking every 15s)
    const results: BulkRankingResult[] = [];
    const processedIndices = new Set<number>();
    const remaining = new Set(taskIdToIndex.keys());
    const deadline = Date.now() + 10 * 60 * 1000;

    while (remaining.size > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15_000));

      let readyIds: string[];
      try {
        const { data, cost } = await dfsGet<DfsSerpResult>(
          "/serp/google/organic/tasks_ready"
        );
        void logUsage({ endpoint: "serp/organic/tasks_ready", cost });
        readyIds = data.tasks?.flatMap((t) =>
          (t.result ?? []).map((r) => r.id)
        ) ?? [];
      } catch (err) {
        console.warn("[bulkGetRankings] tasks_ready error, will retry:", (err as Error).message);
        continue;
      }

      for (const id of readyIds) {
        if (!remaining.has(id)) continue;

        try {
          const { data: taskData, cost: taskCost } = await dfsGet<DfsSerpResult>(
            "/serp/google/organic/task_get/regular/" + id
          );
          void logUsage({ endpoint: "serp/organic/task_get", cost: taskCost });

          const task = taskData.tasks?.[0];
          remaining.delete(id);

          // Match by tag (keyword index) first, fallback to keyword text
          const tagIndex = task?.result?.[0]
            ? parseInt((task.result[0] as unknown as { tag?: string }).tag ?? "", 10)
            : NaN;
          const kwIndex = !isNaN(tagIndex) ? tagIndex : taskIdToIndex.get(id);

          if (kwIndex === undefined) continue;
          if (processedIndices.has(kwIndex)) continue;
          processedIndices.add(kwIndex);

          const kw = keywordByIndex.get(kwIndex);
          if (!kw) continue;

          if (!task?.result) {
            // Task completed but no result — record as FAILED
            results.push({
              keyword: kw.keyword,
              domain: kw.domain,
              position: null,
              rankingUrl: null,
              searchEngine: "google",
              country: kw.country,
              language: kw.language,
              checkedAt: new Date(),
              fetchStatus: "FAILED" as const,
              fetchError: `task ${id}: no result`,
              depth,
            });
            continue;
          }

          // Search for domain in SERP
          const serpItems = task.result[0]?.items ?? [];
          let found = false;

          // Extract AI Overview data if present
          let aiOverview: AiOverviewData | undefined;
          if (options?.loadAsyncAiOverview) {
            const aiItem = serpItems.find((item) => item.type === "ai_overview");
            const resultMeta = task.result[0] as unknown as { asynchronous_ai_overview?: boolean } | undefined;
            if (aiItem) {
              // Parse references/citations from AI Overview
              const refs: AiOverviewCitation[] = [];
              const aiRefs = (aiItem as unknown as { references?: Array<{ url?: string; position?: number }> }).references ?? [];
              for (let ri = 0; ri < aiRefs.length; ri++) {
                const ref = aiRefs[ri];
                if (ref.url) refs.push({ url: ref.url, position: ri + 1 });
              }
              // Also check items within the AI Overview block
              const aiItems = (aiItem as unknown as { items?: Array<{ url?: string }> }).items ?? [];
              for (let ri = 0; ri < aiItems.length; ri++) {
                const sub = aiItems[ri];
                if (sub.url && !refs.some((r) => r.url === sub.url)) {
                  refs.push({ url: sub.url, position: refs.length + 1 });
                }
              }
              const domainCited = kw.domain
                ? refs.some((r) => domainMatches(r.url, kw.domain, undefined))
                : false;
              aiOverview = {
                hasAiOverview: true,
                aiOverviewAsync: !!resultMeta?.asynchronous_ai_overview,
                cited: domainCited,
                citations: domainCited ? refs.filter((r) => domainMatches(r.url, kw.domain, undefined)) : [],
              };
            } else {
              aiOverview = {
                hasAiOverview: false,
                aiOverviewAsync: !!resultMeta?.asynchronous_ai_overview,
                cited: false,
                citations: [],
              };
            }
          }

          for (const entry of serpItems) {
            if (entry.type !== "organic") continue;
            const url: string = entry.url ?? "";
            if (kw.domain && domainMatches(url, kw.domain, entry.breadcrumb)) {
              const isGoogleRedirect = url.includes("google.com/goto");
              const realUrl = isGoogleRedirect && entry.breadcrumb
                ? entry.breadcrumb.split(/\s*›/)[0].trim()
                : url;
              results.push({
                keyword: kw.keyword,
                domain: kw.domain,
                position: entry.rank_absolute ?? null,
                rankingUrl: realUrl,
                searchEngine: "google",
                country: kw.country,
                language: kw.language,
                checkedAt: new Date(),
                fetchStatus: "OK" as const,
                fetchError: null,
                depth,
                aiOverview,
              });
              found = true;
              break;
            }
          }

          if (!found) {
            results.push({
              keyword: kw.keyword,
              domain: kw.domain,
              position: null,
              rankingUrl: null,
              searchEngine: "google",
              country: kw.country,
              language: kw.language,
              checkedAt: new Date(),
              fetchStatus: "NOT_IN_TOP_N" as const,
              fetchError: null,
              depth,
              aiOverview,
            });
          }
        } catch (err) {
          remaining.delete(id);
          const kwIndex = taskIdToIndex.get(id);
          if (kwIndex !== undefined && !processedIndices.has(kwIndex)) {
            processedIndices.add(kwIndex);
            const kw = keywordByIndex.get(kwIndex);
            if (kw) {
              results.push({
                keyword: kw.keyword,
                domain: kw.domain,
                position: null,
                rankingUrl: null,
                searchEngine: "google",
                country: kw.country,
                language: kw.language,
                checkedAt: new Date(),
                fetchStatus: "FAILED" as const,
                fetchError: (err as Error).message?.slice(0, 300) ?? "task_get error",
                depth,
              });
            }
          }
        }
      }
    }

    // 3. Mark keywords that timed out as FAILED
    for (const [index, kw] of Array.from(keywordByIndex.entries())) {
      if (!processedIndices.has(index)) {
        results.push({
          keyword: kw.keyword,
          domain: kw.domain,
          position: null,
          rankingUrl: null,
          searchEngine: "google",
          country: kw.country,
          language: kw.language,
          checkedAt: new Date(),
          fetchStatus: "FAILED" as const,
          fetchError: "polling deadline exceeded (10 min)",
          depth,
        });
      }
    }

    return results;
  }

  // ── getDomainAuthority ─────────────────────────────────────────────────────
  // DataForSEO Labs Domain Rank Overview.
  // Costo: ~$0.02/req. Cache: 7 días.

  async getDomainAuthority(domain: string): Promise<number | null> {
    const cacheKey = `cache:dataforseo:domain:${domain}:rank`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return parseInt(cached, 10);
    } catch { /* Redis caído — continuar sin caché */ }

    const { data, cost } = await dfsPost<DfsDomainRankResult>(
      "/dataforseo_labs/google/domain_rank_overview/live",
      [{ target: domain, location_code: 2484, language_code: "es" }]
    );

    void logUsage({ endpoint: "labs/domain_rank_overview", cost });

    const rank =
      data.tasks?.[0]?.result?.[0]?.items?.[0]?.rank_group ?? null;

    if (rank !== null) {
      try {
        await redis.setex(cacheKey, TTL.domainAuthority, String(rank));
      } catch { /* Redis caído — devolver datos sin cachear */ }
    }

    return rank;
  }

  // ── getBacklinks (full list) ───────────────────────────────────────────────
  // Backlinks API — Live list endpoint.
  // Costo: ~$0.10/req. Cache: 24 horas.

  async getBacklinks(domain: string, options?: BacklinkOptions): Promise<BacklinkResult[]> {
    const limit = options?.limit ?? 100;
    const cacheKey = `cache:dataforseo:backlinks:${domain}:list:${limit}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as BacklinkResult[];
    } catch { /* Redis caído — continuar sin caché */ }

    const { data, cost } = await dfsPost<DfsBacklinksLiveResult>(
      "/backlinks/backlinks/live",
      [{ target: domain, limit, mode: "as_is", order_by: ["domain_from_rank,desc"] }]
    );

    void logUsage({ endpoint: "backlinks/live", cost: cost || 0.10 });

    const items: DfsBacklinkItem[] = data.tasks?.[0]?.result?.[0]?.items ?? [];

    const results: BacklinkResult[] = items.map((item) => ({
      sourceDomain: item.domain_from ?? "",
      sourceUrl: item.url_from ?? "",
      targetUrl: item.url_to ?? "",
      anchorText: item.anchor ?? null,
      followType: item.dofollow ? "follow" : "nofollow",
      domainAuthority: item.domain_from_rank ?? null,
      firstSeen: item.first_seen ? new Date(item.first_seen) : new Date(),
      lastSeen: item.last_seen ? new Date(item.last_seen) : new Date(),
    }));

    try {
      await redis.setex(cacheKey, 24 * 3600, JSON.stringify(results));
    } catch { /* Redis caído — devolver datos sin cachear */ }

    return results;
  }

  async getBacklinksSummary(domain: string): Promise<BacklinksSummary> {
    const cacheKey = `cache:dataforseo:backlinks:${domain}:summary`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as BacklinksSummary;
    } catch { /* Redis caído — continuar sin caché */ }

    const { data, cost } = await dfsPost<DfsBacklinkSummaryResult>(
      "/backlinks/summary/live",
      [{ target: domain, include_subdomains: true }]
    );

    void logUsage({ endpoint: "backlinks/summary", cost });

    const result = data.tasks?.[0]?.result?.[0];
    const summary: BacklinksSummary = {
      domain,
      totalBacklinks: result?.backlinks ?? 0,
      referringDomains: result?.referring_domains ?? 0,
      domainAuthority: result?.rank ?? null,
      spamScore: result?.spam_score ?? null,
      checkedAt: new Date(),
    };

    try {
      await redis.setex(cacheKey, TTL.backlinksSummary, JSON.stringify(summary));
    } catch { /* Redis caído — devolver datos sin cachear */ }

    return summary;
  }

  // ── getDomainRankOverview ──────────────────────────────────────────────────
  // DataForSEO Labs — Domain Rank Overview (para análisis de competidores).
  // Costo: ~$0.02/req. Cache: 7 días.

  async getDomainRankOverview(
    domain: string,
    clientId?: string
  ): Promise<DomainRankOverview> {
    const cacheKey = `cache:dataforseo:domain:${domain}:overview`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as DomainRankOverview;
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsDomainRankOverviewResult>(
      "/dataforseo_labs/google/domain_rank_overview/live",
      [{ target: domain, location_name: "Mexico", language_name: "Spanish" }]
    );

    void logUsage({ endpoint: "labs/domain_rank_overview", cost: cost || 0.02, clientId });

    const item = data.tasks?.[0]?.result?.[0]?.items?.[0];
    const overview: DomainRankOverview = {
      domain,
      domainRank: item?.rank_group ?? null,
      rankedKeywords: item?.metrics?.organic?.count ?? 0,
      estimatedTraffic: item?.metrics?.organic?.etv ?? 0,
    };

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(overview));
    } catch { /* Redis caído */ }

    return overview;
  }

  // ── getKeywordGaps ─────────────────────────────────────────────────────────
  // DataForSEO Labs — Domain Intersection (keyword gaps entre cliente y competidor).
  // Costo: ~$0.02/req. Cache: 7 días.

  async getKeywordGaps(
    clientDomain: string,
    competitorDomain: string,
    options?: {
      limit?: number;
      minSearchVolume?: number;
    },
    clientId?: string
  ): Promise<KeywordGapResult> {
    const limit = options?.limit ?? 100;
    const minVol = options?.minSearchVolume ?? 10;
    const cacheKey = `cache:dataforseo:gaps:${clientDomain}:${competitorDomain}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as KeywordGapResult;
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsDomainIntersectionResult>(
      "/dataforseo_labs/google/domain_intersection/live",
      [{
        target1: clientDomain,
        target2: competitorDomain,
        location_name: "Mexico",
        language_name: "Spanish",
        limit,
        intersections: true,
        include_intersections: true,
      }]
    );

    void logUsage({ endpoint: "labs/domain_intersection", cost: cost || 0.02, clientId });

    const items: DfsDomainIntersectionItem[] = data.tasks?.[0]?.result?.[0]?.items ?? [];

    const competitorOnly: KeywordGapResult["competitorOnly"] = [];
    const both: KeywordGapResult["both"] = [];
    const clientOnly: KeywordGapResult["clientOnly"] = [];

    for (const item of items) {
      const vol = item.keyword_data?.search_volume ?? null;
      const kd = item.keyword_data?.keyword_difficulty ?? null;
      const intent = item.keyword_data?.search_intent ?? null;
      const kw = item.keyword ?? "";

      const t1Pos = item.first_position ?? null;   // cliente
      const t2Pos = item.second_position ?? null;  // competidor

      if (t2Pos !== null && t1Pos === null) {
        // competidor rankea, cliente no → gap
        if ((vol ?? 0) >= minVol) {
          competitorOnly.push({
            keyword: kw,
            competitorPosition: t2Pos,
            searchVolume: vol,
            keywordDifficulty: kd,
            intent,
          });
        }
      } else if (t1Pos !== null && t2Pos !== null) {
        both.push({
          keyword: kw,
          clientPosition: t1Pos,
          competitorPosition: t2Pos,
          searchVolume: vol,
        });
      } else if (t1Pos !== null && t2Pos === null) {
        clientOnly.push({
          keyword: kw,
          clientPosition: t1Pos,
          searchVolume: vol,
        });
      }
    }

    const result: KeywordGapResult = { competitorOnly, both, clientOnly };

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(result));
    } catch { /* Redis caído */ }

    return result;
  }

  // ── Stubs ──────────────────────────────────────────────────────────────────

  async getKeywordSuggestions(_seed: string, _country: string): Promise<KeywordSuggestion[]> {
    throw new Error("getKeywordSuggestions: not implemented yet — Fase 2");
  }

  /**
   * Fetches search volume + KD for a list of keywords.
   * Uses DataForSEO Labs — Search Volume (live).
   * Cost: ~$0.02/req (batch up to 700 keywords per request).
   * Cache: 30 days per batch hash.
   */
  async getKeywordVolume(
    keywords: string[],
    country = "MX",
    clientId?: string
  ): Promise<KeywordVolume[]> {
    if (keywords.length === 0) return [];

    const locationName = country === "MX" ? "Mexico" : country === "US" ? "United States" : "Mexico";
    const sorted = [...keywords].sort();
    const batchHash = sorted.join("|").slice(0, 200);
    const cacheKey = `cache:dataforseo:keyword-volume:${batchHash}:${country}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as KeywordVolume[];
    } catch { /* Redis down */ }

    // Keywords Data — Search Volume (live) — up to 700 keywords per task
    const batches: string[][] = [];
    for (let i = 0; i < sorted.length; i += 700) {
      batches.push(sorted.slice(i, i + 700));
    }

    const allResults: KeywordVolume[] = [];
    let totalCost = 0;

    for (const batch of batches) {
      const { data, cost } = await dfsPost<DfsSearchVolumeResult>(
        "/keywords_data/google_ads/search_volume/live",
        [{
          keywords: batch,
          location_name: locationName,
          language_name: "Spanish",
        }]
      );
      totalCost += cost || 0.02;

      for (const task of data.tasks ?? []) {
        for (const result of task.result ?? []) {
          for (const item of (result as DfsSearchVolumeResult).items ?? []) {
            allResults.push({
              keyword: item.keyword ?? "",
              searchVolume: item.search_volume ?? null,
              cpc: item.cpc ?? null,
              competition: item.competition ?? null,
              keywordDifficulty: item.keyword_difficulty ?? null,
            });
          }
        }
      }
    }

    void logUsage({ endpoint: "labs/search_volume", cost: totalCost, clientId });

    try {
      await redis.set(cacheKey, JSON.stringify(allResults), "EX", 30 * 24 * 3600);
    } catch { /* Redis down */ }

    return allResults;
  }

  async getCompetitorOverview(_domain: string, _referenceKeywords: string[]): Promise<CompetitorData> {
    throw new Error("getCompetitorOverview: not implemented yet — Fase 3");
  }

  // ── getOrganicCompetitors ─────────────────────────────────────────────────
  // DataForSEO Labs — Competitors Domain. Retorna dominios competidores orgánicos
  // con métricas de intersección y tráfico.
  // Costo: ~$0.05/req. Cache: 7 días.

  async getOrganicCompetitors(
    domain: string,
    options?: { limit?: number; clientId?: string }
  ): Promise<OrganicCompetitor[]> {
    const limit = options?.limit ?? 5;
    const cacheKey = `cache:dataforseo:competitors:${domain}:${limit}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as OrganicCompetitor[];
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsCompetitorsDomainResult>(
      "/dataforseo_labs/google/competitors_domain/live",
      [{
        target: domain,
        location_name: "Mexico",
        language_name: "Spanish",
        limit,
        filters: ["relevant_serp_items", ">", 10],
        order_by: ["intersections,desc"],
      }]
    );

    void logUsage({ endpoint: "labs/competitors_domain", cost: cost || 0.05, clientId: options?.clientId });

    const items = data.tasks?.[0]?.result?.[0]?.items ?? [];

    const results: OrganicCompetitor[] = items
      .filter((item) => item.domain && item.domain !== domain)
      .map((item) => {
        const metrics = item.full_domain_metrics?.google?.organic;
        return {
          domain: item.domain!,
          avgPosition: item.avg_position ?? 0,
          serpCount: metrics?.count ?? 0,
          intersections: item.intersections ?? 0,
          estimatedTraffic: metrics?.etv ?? 0,
          rankedKeywords: metrics?.count ?? 0,
        };
      });

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(results));
    } catch { /* Redis caído */ }

    return results;
  }

  // ── getCompetitorPages ────────────────────────────────────────────────────
  // DataForSEO Labs — Relevant Pages. Retorna las páginas de un competidor
  // con mayor tráfico orgánico estimado.
  // Costo: ~$0.05/req. Cache: 7 días.

  async getCompetitorPages(
    domain: string,
    options?: { limit?: number; clientId?: string }
  ): Promise<CompetitorPage[]> {
    const limit = options?.limit ?? 10;
    const cacheKey = `cache:dataforseo:pages:${domain}:${limit}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as CompetitorPage[];
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsRelevantPagesResult>(
      "/dataforseo_labs/google/relevant_pages/live",
      [{
        target: domain,
        location_name: "Mexico",
        language_name: "Spanish",
        limit,
        order_by: ["metrics.organic.etv,desc"],
      }]
    );

    void logUsage({ endpoint: "labs/relevant_pages", cost: cost || 0.05, clientId: options?.clientId });

    const items = data.tasks?.[0]?.result?.[0]?.items ?? [];

    const results: CompetitorPage[] = items
      .filter((item) => item.page_address)
      .map((item) => ({
        url: item.page_address!,
        mainKeyword: item.page_metrics?.[0]?.keyword ?? null,
        position: item.page_metrics?.[0]?.rank_group ?? null,
        estimatedTraffic: item.metrics?.organic?.etv ?? 0,
        keywordCount: item.metrics?.organic?.count ?? 0,
      }));

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(results));
    } catch { /* Redis caído */ }

    return results;
  }

  // ── getStrikingDistanceKeywords ───────────────────────────────────────────
  // DataForSEO Labs — Ranked Keywords filtradas a posiciones 4-20.
  // Para encontrar keywords en striking distance de la primera página.
  // Costo: ~$0.05/req. Cache: 7 días.

  async getStrikingDistanceKeywords(
    domain: string,
    options?: { limit?: number; maxPosition?: number; clientId?: string }
  ): Promise<StrikingDistanceKeyword[]> {
    const limit = options?.limit ?? 50;
    const maxPos = options?.maxPosition ?? 20;
    const cacheKey = `cache:dataforseo:striking:${domain}:${limit}:${maxPos}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as StrikingDistanceKeyword[];
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsRankedKeywordsResult>(
      "/dataforseo_labs/google/ranked_keywords/live",
      [{
        target: domain,
        location_name: "Mexico",
        language_name: "Spanish",
        limit,
        order_by: ["keyword_data.keyword_info.search_volume,desc"],
        filters: [
          ["ranked_serp_element.serp_item.rank_group", ">=", 4],
          "and",
          ["ranked_serp_element.serp_item.rank_group", "<=", maxPos],
        ],
      }]
    );

    void logUsage({ endpoint: "labs/ranked_keywords/striking", cost: cost || 0.05, clientId: options?.clientId });

    const items: DfsRankedKeywordItem[] = data.tasks?.[0]?.result?.[0]?.items ?? [];

    const results: StrikingDistanceKeyword[] = items
      .filter((item) => item.keyword_data?.keyword)
      .map((item) => ({
        keyword: item.keyword_data!.keyword!,
        position: item.ranked_serp_element?.serp_item?.rank_group ?? 0,
        searchVolume: item.keyword_data?.keyword_info?.search_volume ?? null,
        keywordDifficulty: (item as Record<string, unknown> & { keyword_data?: { keyword_properties?: { keyword_difficulty?: number | null } } }).keyword_data?.keyword_properties?.keyword_difficulty ?? null,
        url: (item.ranked_serp_element?.serp_item as Record<string, unknown> | undefined)?.relative_url as string | null ?? null,
        intent: null,
      }));

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(results));
    } catch { /* Redis caído */ }

    return results;
  }

  async getSerp(_keyword: string, _country: string): Promise<SerpResult> {
    throw new Error("getSerp: not implemented yet — Fase 2");
  }

  // ── getKeywordIdeas ────────────────────────────────────────────────────────
  // DataForSEO Labs — Keyword Suggestions. Dado un seed keyword, retorna ideas
  // relacionadas con volumen, KD, CPC e intención de búsqueda.
  // Costo: ~$0.025/req (Standard Queue). Cache: 7 días.

  async getKeywordIdeas(
    seeds: string[],
    options?: { limit?: number; locationName?: string; languageName?: string },
    clientId?: string
  ): Promise<KeywordIdea[]> {
    if (seeds.length === 0) return [];

    const limit = options?.limit ?? 100;
    const location = options?.locationName ?? "Mexico";
    const language = options?.languageName ?? "Spanish";
    const cacheKey = `cache:dataforseo:keyword-ideas:${seeds.join(",").slice(0, 80)}:${location}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as KeywordIdea[];
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsKeywordSuggestionsResult>(
      "/dataforseo_labs/google/related_keywords/live",
      seeds.slice(0, 5).map((seed) => ({
        keyword: seed,
        location_name: location,
        language_name: language,
        limit,
      }))
    );

    void logUsage({ endpoint: "labs/related_keywords", cost: cost || 0.025, clientId });

    const seen = new Set<string>();
    const ideas: KeywordIdea[] = [];

    for (const task of data.tasks ?? []) {
      assertTaskOk(task, "/dataforseo_labs/google/related_keywords/live");
      for (const result of task.result ?? []) {
        // related_keywords returns items with keyword_data nested inside
        const resultAny = result as Record<string, unknown>;
        const items = (resultAny.items ?? []) as Array<Record<string, unknown>>;

        for (const item of items) {
          // Try direct fields first (keyword_suggestions format)
          let kw = (item.keyword as string) ?? "";
          let kwInfo = item.keyword_info as Record<string, unknown> | undefined;
          let kwProps = item.keyword_properties as Record<string, unknown> | undefined;
          let intentInfo = item.search_intent_info as Record<string, unknown> | undefined;

          // related_keywords nests data under keyword_data
          const kwData = item.keyword_data as Record<string, unknown> | undefined;
          if (kwData) {
            kw = (kwData.keyword as string) ?? kw;
            kwInfo = (kwData.keyword_info as Record<string, unknown>) ?? kwInfo;
            kwProps = (kwData.keyword_properties as Record<string, unknown>) ?? kwProps;
            intentInfo = (kwData.search_intent_info as Record<string, unknown>) ?? intentInfo;
          }

          if (!kw || seen.has(kw)) continue;
          seen.add(kw);

          const monthly = (kwInfo?.monthly_searches as Array<{ search_volume?: number }>) ?? null;
          const trend = monthly
            ? monthly.slice(-12).map((m) => m.search_volume ?? 0)
            : null;

          ideas.push({
            keyword: kw,
            searchVolume: (kwInfo?.search_volume as number) ?? null,
            cpc: (kwInfo?.cpc as number) ?? null,
            competition: (kwInfo?.competition as number) ?? null,
            keywordDifficulty: (kwProps?.keyword_difficulty as number) ?? null,
            intent: (intentInfo?.main_intent as string) ?? null,
            trend,
          });
        }
      }
    }

    // Ordenar por volumen descendente
    ideas.sort((a, b) => (b.searchVolume ?? 0) - (a.searchVolume ?? 0));

    try {
      await redis.set(cacheKey, JSON.stringify(ideas), "EX", 7 * 24 * 3600);
    } catch { /* Redis caído */ }

    return ideas;
  }

  // ── getQuestionKeywords ────────────────────────────────────────────────────
  // Reutiliza keyword_suggestions (vía getKeywordIdeas) y filtra a preguntas.
  // Costo: ~$0.025/req. Cache dedicado: 7 días.

  async getQuestionKeywords(
    seeds: string[],
    options?: { limit?: number; locationName?: string; languageName?: string },
    clientId?: string
  ): Promise<QuestionKeyword[]> {
    const loc = options?.locationName ?? "Mexico";
    const lang = options?.languageName ?? "Spanish";
    const seedsHash = seeds.slice(0, 5).join(",").slice(0, 80);
    const cacheKey = `aeo:questions:${seedsHash}:${loc}:${lang}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as QuestionKeyword[];
    } catch { /* Redis caído */ }

    // Obtiene 3× el límite para tener margen al filtrar
    const allIdeas = await this.getKeywordIdeas(
      seeds,
      {
        limit: (options?.limit ?? 100) * 3,
        locationName: options?.locationName,
        languageName: options?.languageName,
      },
      clientId
    );

    const QUESTION_RE =
      /^(qué\s|que\s|cómo\s|como\s|por qué\s|por que\s|cuándo\s|cuando\s|dónde\s|donde\s|cuál\s|cual\s|quién\s|quien\s|cuánto\s|cuanto\s|para qué\s|para que\s|es\s|son\s|puede\s|pueden\s|hay\s|tiene\s|tienen\s|cuesta\s|vale\s|sirve\s|funciona\s)/i;

    const questions: QuestionKeyword[] = allIdeas
      .filter((idea) => QUESTION_RE.test((idea.keyword.trim() + " ").toLowerCase()))
      .slice(0, options?.limit ?? 100)
      .map((idea) => ({
        keyword: idea.keyword,
        volume: idea.searchVolume,
        kd: idea.keywordDifficulty,
        cpc: idea.cpc,
        intent: idea.intent,
        source: "labs" as const,
      }));

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(questions));
    } catch { /* Redis caído */ }

    return questions;
  }

  // ── getSerpQuestions ───────────────────────────────────────────────────────
  // SERP API Live — extrae ítems People Also Ask de la SERP de una keyword.
  // Costo: ~$0.002/req. Cache: 7 días.

  async getSerpQuestions(
    keyword: string,
    country = "MX",
    language = "es",
    clientId?: string
  ): Promise<QuestionKeyword[]> {
    const cacheKey = `aeo:paa:${keyword}:${country}:${language}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as QuestionKeyword[];
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsSerpItem>(
      "/serp/google/organic/live/advanced",
      [{ keyword, location_code: locationCode(country), language_code: language, depth: 20 }]
    );

    void logUsage({ endpoint: "serp/organic/live/advanced", cost, clientId });

    const task = data.tasks?.[0];
    if (task) assertTaskOk(task, "/serp/google/organic/live/advanced");
    const items: DfsSerpItem[] =
      (task?.result?.[0] as unknown as { items?: DfsSerpItem[] })?.items ?? [];

    // Extract PAA questions (nested in advanced SERP)
    const questions: QuestionKeyword[] = [];
    for (const item of items) {
      // PAA: items can contain nested items array
      if (item.type === "people_also_ask") {
        const nested = (item as unknown as { items?: Array<{ title?: string }> }).items;
        if (Array.isArray(nested)) {
          for (const sub of nested) {
            if (sub.title) {
              questions.push({ keyword: sub.title, volume: null, kd: null, cpc: null, intent: "informational", source: "serp_paa" as const });
            }
          }
        } else if (item.title) {
          questions.push({ keyword: item.title, volume: null, kd: null, cpc: null, intent: "informational", source: "serp_paa" as const });
        }
      }
      // Featured snippet
      if (item.type === "featured_snippet" && item.title) {
        questions.push({ keyword: item.title, volume: null, kd: null, cpc: null, intent: "informational", source: "serp_featured" as const });
      }
      // AI Overview
      if (item.type === "ai_overview" && item.title) {
        questions.push({ keyword: item.title, volume: null, kd: null, cpc: null, intent: "informational", source: "serp_ai_overview" as const });
      }
    }

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(questions));
    } catch { /* Redis caído */ }

    return questions;
  }
  // ── getLlmMentions ───────────────────────────────────────────────────────
  // DataForSEO AI Overview / LLM endpoint. Checks if a brand is mentioned
  // in LLM responses for given keywords. Used for GEO measurement.
  // Cost: ~$0.002/keyword. Cache: 7 days.

  async getLlmMentions(
    keyword: string,
    brand: string,
    options?: { llmSource?: string; country?: string; language?: string },
    clientId?: string,
  ): Promise<{ mentioned: boolean; position: number | null; context: string | null; llmSource: string }> {
    const llmSource = options?.llmSource ?? "chatgpt";
    const country = options?.country ?? "MX";
    const language = options?.language ?? "es";
    const cacheKey = `cache:dataforseo:llm-mention:${keyword}:${brand}:${llmSource}:${country}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached);
    } catch { /* Redis caído */ }

    // DataForSEO AI Overview endpoint
    const path = "/dataforseo_labs/google/ai_overview/live";
    try {
      const { data, cost } = await dfsPost<Record<string, unknown>>(path, [{
        keyword,
        location_code: locationCode(country),
        language_code: language,
      }]);

      void logUsage({ endpoint: "labs/ai_overview", cost, clientId });

      const task = data.tasks?.[0] as Record<string, unknown> | undefined;
      if (task) assertTaskOk(task as { id: string; status_code: number; status_message: string }, path);

      const result = (task?.result as Array<Record<string, unknown>>)?.[0];
      const items = (result?.items ?? []) as Array<Record<string, unknown>>;
      const text = items.map((i) => String(i.text ?? i.description ?? "")).join(" ").toLowerCase();
      const brandLower = brand.toLowerCase();
      const mentioned = text.includes(brandLower);
      const context = mentioned ? text.slice(0, 500) : null;

      const out = { mentioned, position: null, context, llmSource };
      try { await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(out)); } catch { /* */ }
      return out;
    } catch (err) {
      console.warn(`[dataforseo] getLlmMentions failed for "${keyword}":`, err instanceof Error ? err.message : err);
      return { mentioned: false, position: null, context: null, llmSource };
    }
  }

  // ── getTopKeywords ──────────────────────────────────────────────────────
  // DataForSEO Labs — Ranked Keywords. Devuelve las top N keywords por las
  // que un dominio rankea, ordenadas por volumen de búsqueda descendente.
  // Costo: ~$0.05/req. Cache: 7 días.

  async getTopKeywords(
    domain: string,
    limit = 5
  ): Promise<TopKeywordResult[]> {
    const cacheKey = `cache:dataforseo:topkw:${domain}:${limit}`;

    try {
      const cached = await redis.get(cacheKey);
      if (cached !== null) return JSON.parse(cached) as TopKeywordResult[];
    } catch { /* Redis caído */ }

    const { data, cost } = await dfsPost<DfsRankedKeywordsResult>(
      "/dataforseo_labs/google/ranked_keywords/live",
      [{
        target: domain,
        location_name: "Mexico",
        language_name: "Spanish",
        limit,
        order_by: ["keyword_data.keyword_info.search_volume,desc"],
        filters: [
          "ranked_serp_element.serp_item.rank_group", "<=", 100,
        ],
      }]
    );

    void logUsage({ endpoint: "labs/ranked_keywords", cost: cost || 0.05 });

    const items: DfsRankedKeywordItem[] = data.tasks?.[0]?.result?.[0]?.items ?? [];

    const results: TopKeywordResult[] = items.map((item) => ({
      keyword: item.keyword_data?.keyword ?? "",
      position: item.ranked_serp_element?.serp_item?.rank_group ?? null,
      searchVolume: item.keyword_data?.keyword_info?.search_volume ?? null,
    })).filter((r) => r.keyword.length > 0);

    try {
      await redis.setex(cacheKey, 7 * 24 * 3600, JSON.stringify(results));
    } catch { /* Redis caído */ }

    return results;
  }
}

// ─── Singleton export ──────────────────────────────────────────────────────

export const dataForSeoProvider = new DataForSeoProvider();

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function locationCode(country: string): number {
  const codes: Record<string, number> = {
    MX: 2484,
    US: 2840,
    ES: 2724,
    AR: 2032,
    CO: 2170,
    CL: 2152,
  };
  return codes[country.toUpperCase()] ?? 2484;
}

/**
 * Checks if a URL belongs to a domain. Handles Google redirect URLs
 * (google.com/goto?url=...) by falling back to breadcrumb field.
 */
function domainMatches(url: string, domain: string, breadcrumb?: string): boolean {
  const clean = domain.replace(/^www\./, "").toLowerCase();

  // Try the direct URL first
  try {
    const hostname = new URL(url.startsWith("http") ? url : `https://${url}`).hostname;
    const hostClean = hostname.replace(/^www\./, "").toLowerCase();
    if (hostClean === clean) return true;
    // If URL is a Google redirect, it won't match — fall through to breadcrumb
    if (!hostname.includes("google.com")) return false;
  } catch { /* invalid URL */ }

  // Google SERP sometimes wraps organic results in google.com/goto redirects.
  // The breadcrumb field contains the real URL path like "https://www.example.com › page".
  if (breadcrumb) {
    try {
      // breadcrumb format: "https://www.example.com › path › page"
      const breadcrumbUrl = breadcrumb.split(/\s*›/)[0].trim();
      const bcHostname = new URL(
        breadcrumbUrl.startsWith("http") ? breadcrumbUrl : `https://${breadcrumbUrl}`
      ).hostname;
      return bcHostname.replace(/^www\./, "").toLowerCase() === clean;
    } catch { /* invalid breadcrumb */ }
  }

  return false;
}

// ─── AEO Research types ─────────────────────────────────────────────────────

export interface QuestionKeyword {
  keyword: string;
  volume: number | null;
  kd: number | null;
  cpc: number | null;
  intent: string | null;
  source: "labs" | "serp_paa" | "serp_featured" | "serp_ai_overview";
}

// ─── DataForSEO response types (partial) ──────────────────────────────────────

interface DfsSerpItem {
  type: string;
  rank_absolute: number | null;
  url?: string;
  domain?: string;
  breadcrumb?: string;
  title?: string; // presente en items de tipo people_also_ask
}

interface DfsSerpResult {
  id: string;
  keyword?: string;
  items?: DfsSerpItem[];
}

interface DfsDomainRankItem {
  rank_group: number;
}

interface DfsDomainRankResult {
  items?: DfsDomainRankItem[];
}

interface DfsBacklinkSummaryResult {
  backlinks?: number;
  referring_domains?: number;
  rank?: number;
  spam_score?: number;
}

interface DfsBacklinkItem {
  domain_from?: string;
  url_from?: string;
  url_to?: string;
  anchor?: string | null;
  dofollow?: boolean;
  domain_from_rank?: number | null;
  first_seen?: string | null;
  last_seen?: string | null;
}

interface DfsBacklinksLiveResult {
  items?: DfsBacklinkItem[];
}

// ─── Competitor analysis types ─────────────────────────────────────────────

export interface DomainRankOverview {
  domain: string;
  domainRank: number | null;
  rankedKeywords: number;
  estimatedTraffic: number;
}

export interface KeywordGapResult {
  competitorOnly: {
    keyword: string;
    competitorPosition: number;
    searchVolume: number | null;
    keywordDifficulty: number | null;
    intent: string | null;
  }[];
  both: {
    keyword: string;
    clientPosition: number;
    competitorPosition: number;
    searchVolume: number | null;
  }[];
  clientOnly: {
    keyword: string;
    clientPosition: number;
    searchVolume: number | null;
  }[];
}

interface DfsDomainRankOverviewItem {
  rank_group?: number;
  metrics?: {
    organic?: {
      count?: number;
      etv?: number;
    };
  };
}

interface DfsDomainRankOverviewResult {
  items?: DfsDomainRankOverviewItem[];
}

interface DfsDomainIntersectionKeywordData {
  search_volume?: number | null;
  keyword_difficulty?: number | null;
  search_intent?: string | null;
}

interface DfsDomainIntersectionItem {
  keyword?: string;
  first_position?: number | null;
  second_position?: number | null;
  keyword_data?: DfsDomainIntersectionKeywordData;
}

interface DfsDomainIntersectionResult {
  items?: DfsDomainIntersectionItem[];
}

// ─── Keyword Ideas types ────────────────────────────────────────────────────

export interface KeywordIdea {
  keyword: string;
  searchVolume: number | null;
  cpc: number | null;
  competition: number | null;      // 0-1
  keywordDifficulty: number | null; // 0-100
  intent: string | null;
  trend: number[] | null;           // últimos 12 meses
}

interface DfsKeywordSuggestionsItem {
  keyword?: string;
  keyword_info?: {
    search_volume?: number | null;
    cpc?: number | null;
    competition?: number | null;
    monthly_searches?: Array<{ search_volume?: number }> | null;
  };
  keyword_properties?: {
    keyword_difficulty?: number | null;
  };
  search_intent_info?: {
    main_intent?: string | null;
  };
}

interface DfsKeywordSuggestionsResult {
  items?: DfsKeywordSuggestionsItem[];
}

interface DfsSearchVolumeItem {
  keyword?: string;
  search_volume?: number | null;
  cpc?: number | null;
  competition?: number | null;
  keyword_difficulty?: number | null;
}

interface DfsSearchVolumeResult {
  items?: DfsSearchVolumeItem[];
}

// ─── Ranked Keywords types ───────────────────────────────────────────────

export interface TopKeywordResult {
  keyword: string;
  position: number | null;
  searchVolume: number | null;
}

interface DfsRankedKeywordItem {
  keyword_data?: {
    keyword?: string;
    keyword_info?: {
      search_volume?: number | null;
    };
  };
  ranked_serp_element?: {
    serp_item?: {
      rank_group?: number | null;
    };
  };
}

interface DfsRankedKeywordsResult {
  items?: DfsRankedKeywordItem[];
}

// ─── Organic Competitors types ──────────────────────────────────────────────

export interface OrganicCompetitor {
  domain: string;
  avgPosition: number;
  serpCount: number;
  intersections: number;
  estimatedTraffic: number;
  rankedKeywords: number;
}

interface DfsCompetitorsDomainItem {
  domain?: string;
  avg_position?: number;
  se_type?: string;
  intersections?: number;
  full_domain_metrics?: Record<string, {
    organic?: { count?: number; etv?: number; is_up?: number; is_down?: number };
  }>;
}

interface DfsCompetitorsDomainResult {
  items?: DfsCompetitorsDomainItem[];
}

// ─── Competitor Pages types ─────────────────────────────────────────────────

export interface CompetitorPage {
  url: string;
  mainKeyword: string | null;
  position: number | null;
  estimatedTraffic: number;
  keywordCount: number;
}

interface DfsRelevantPagesItem {
  page_address?: string;
  metrics?: {
    organic?: {
      count?: number;
      etv?: number;
      is_up?: number;
      is_down?: number;
    };
  };
  page_metrics?: Array<{
    keyword?: string;
    rank_group?: number;
  }>;
}

interface DfsRelevantPagesResult {
  items?: DfsRelevantPagesItem[];
}

// ─── Striking Distance types ────────────────────────────────────────────────

export interface StrikingDistanceKeyword {
  keyword: string;
  position: number;
  searchVolume: number | null;
  keywordDifficulty: number | null;
  url: string | null;
  intent: string | null;
}

// ─── Bulk Ranking Result (with fetch status) ────────────────────────────────

export type RankingFetchStatus = "OK" | "NOT_IN_TOP_N" | "FAILED" | "SKIPPED";

export interface AiOverviewCitation {
  url: string;
  position: number;
}

export interface AiOverviewData {
  hasAiOverview: boolean;
  aiOverviewAsync: boolean;
  cited: boolean;
  citations: AiOverviewCitation[];
}

export interface BulkRankingResult extends RankingResult {
  fetchStatus: RankingFetchStatus;
  fetchError: string | null;
  depth: number;
  aiOverview?: AiOverviewData;
}
