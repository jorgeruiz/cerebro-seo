import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();

// ─── Point 1: Middleware callbackUrl ────────────────────────────────────────

describe("Middleware — callbackUrl uses public host", () => {
  it("reads X-Forwarded-Host and X-Forwarded-Proto", () => {
    const source = readFileSync(join(ROOT, "src/middleware.ts"), "utf-8");
    expect(source).toContain("x-forwarded-host");
    expect(source).toContain("x-forwarded-proto");
  });

  it("falls back to NEXTAUTH_URL", () => {
    const source = readFileSync(join(ROOT, "src/middleware.ts"), "utf-8");
    expect(source).toContain("NEXTAUTH_URL");
  });

  it("never uses request.url directly for callbackUrl", () => {
    const source = readFileSync(join(ROOT, "src/middleware.ts"), "utf-8");
    expect(source).not.toContain('request.url');
  });
});

// ─── Point 2: Error propagation ─────────────────────────────────────────────

describe("Research actions — no silent error swallowing", () => {
  it("getKeywordIdeas does NOT .catch to empty array", () => {
    const source = readFileSync(join(ROOT, "src/app/(admin)/research/actions.ts"), "utf-8");
    // Should NOT have .catch(() => []) after getKeywordIdeas
    expect(source).not.toMatch(/getKeywordIdeas\([^)]*\)\s*\.catch/);
  });

  it("getQuestionKeywords does NOT .catch to empty array", () => {
    const source = readFileSync(join(ROOT, "src/app/(admin)/research/actions.ts"), "utf-8");
    expect(source).not.toMatch(/getQuestionKeywords\([^)]*\)\s*\.catch/);
  });

  it("shows empty state when 0 ideas", () => {
    const source = readFileSync(join(ROOT, "src/app/(admin)/research/ResearchPanel.tsx"), "utf-8");
    expect(source).toContain("Sin ideas de keyword");
    expect(source).toContain("DataForSEO no devolvió");
  });
});

// ─── Point 3: assertTaskOk ──────────────────────────────────────────────────

describe("DataForSEO — assertTaskOk applied", () => {
  it("calls assertTaskOk in getKeywordIdeas", () => {
    const source = readFileSync(join(ROOT, "src/server/providers/dataforseo.ts"), "utf-8");
    // Find assertTaskOk inside the getKeywordIdeas method (after the API call)
    const methodStart = source.indexOf("async getKeywordIdeas");
    const methodBody = source.slice(methodStart, methodStart + 1500);
    expect(methodBody).toContain("assertTaskOk");
  });

  it("calls assertTaskOk in getSerpQuestions", () => {
    const source = readFileSync(join(ROOT, "src/server/providers/dataforseo.ts"), "utf-8");
    const idx = source.indexOf("organic/live/advanced");
    const assertIdx = source.indexOf("assertTaskOk", idx);
    expect(assertIdx).toBeGreaterThan(idx);
    expect(assertIdx).toBeLessThan(idx + 300);
  });
});

// ─── Point 4: SERP advanced + PAA + featured + ai_overview ──────────────────

describe("DataForSEO — SERP advanced with nested PAA", () => {
  it("getSerpQuestions uses /serp/google/organic/live/advanced", () => {
    const source = readFileSync(join(ROOT, "src/server/providers/dataforseo.ts"), "utf-8");
    // Find getSerpQuestions method and verify it uses advanced
    const methodStart = source.indexOf("async getSerpQuestions");
    const methodEnd = source.indexOf("return questions;", methodStart);
    const methodBody = source.slice(methodStart, methodEnd);
    expect(methodBody).toContain("/serp/google/organic/live/advanced");
    expect(methodBody).not.toContain("/serp/google/organic/live/regular");
  });

  it("extracts nested PAA items", () => {
    const source = readFileSync(join(ROOT, "src/server/providers/dataforseo.ts"), "utf-8");
    expect(source).toContain("people_also_ask");
    expect(source).toContain("nested");
  });

  it("extracts featured_snippet and ai_overview", () => {
    const source = readFileSync(join(ROOT, "src/server/providers/dataforseo.ts"), "utf-8");
    expect(source).toContain("featured_snippet");
    expect(source).toContain("ai_overview");
    expect(source).toContain("serp_featured");
    expect(source).toContain("serp_ai_overview");
  });

  it("includes country and language in cache keys", () => {
    const source = readFileSync(join(ROOT, "src/server/providers/dataforseo.ts"), "utf-8");
    // getQuestionKeywords cache key should include location and language
    expect(source).toMatch(/aeo:questions:.*\$\{loc\}/);
    // getSerpQuestions cache key should include language
    expect(source).toMatch(/aeo:paa:.*\$\{language\}/);
  });
});

// ─── Point 5: ResearchReport persistence ────────────────────────────────────

describe("Research persistence", () => {
  it("ResearchReport has optional clientId and siteId", () => {
    const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf-8");
    // clientId should be String? (optional)
    const model = schema.slice(schema.indexOf("model ResearchReport"), schema.indexOf("model ResearchReport") + 500);
    expect(model).toContain("clientId      String?");
    expect(model).toContain("siteId        String?");
  });

  it("ResearchReport has seeds, country, language, type fields", () => {
    const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf-8");
    const model = schema.slice(schema.indexOf("model ResearchReport"), schema.indexOf("model ResearchReport") + 500);
    expect(model).toContain("seeds");
    expect(model).toContain("country");
    expect(model).toContain("language");
    expect(model).toContain("type");
  });

  it("actions.ts persists research to ResearchReport", () => {
    const source = readFileSync(join(ROOT, "src/app/(admin)/research/actions.ts"), "utf-8");
    expect(source).toContain("researchReport.create");
    expect(source).toContain("reportId");
  });
});

// ─── Point 6: GEO with DataForSEO LLM ──────────────────────────────────────

describe("GEO — DataForSEO LLM Mentions", () => {
  it("getLlmMentions method exists", () => {
    const source = readFileSync(join(ROOT, "src/server/providers/dataforseo.ts"), "utf-8");
    expect(source).toContain("getLlmMentions");
    expect(source).toContain("ai_overview");
  });

  it("ai-search worker calls DataForSEO alongside Claude", () => {
    const source = readFileSync(join(ROOT, "src/server/jobs/workers/ai-search-worker.ts"), "utf-8");
    expect(source).toContain("getLlmMentions");
    expect(source).toContain('llmSource: "ai_overview"');
  });
});

// ─── Point 7: Agent API research routes ─────────────────────────────────────

describe("Agent API — research routes", () => {
  it("GET /research/reports exists", () => {
    const source = readFileSync(join(ROOT, "src/app/api/agent/v1/research/reports/route.ts"), "utf-8");
    expect(source).toContain("export const GET");
    expect(source).toContain("researchReport.findMany");
  });

  it("GET /research/reports/{id} exists", () => {
    const source = readFileSync(join(ROOT, "src/app/api/agent/v1/research/reports/[id]/route.ts"), "utf-8");
    expect(source).toContain("export const GET");
    expect(source).toContain("researchReport.findUnique");
  });

  it("POST /research/keywords requires approved: true", () => {
    const source = readFileSync(join(ROOT, "src/app/api/agent/v1/research/keywords/route.ts"), "utf-8");
    expect(source).toContain("z.literal(true)");
    expect(source).toContain("approved");
    expect(source).toContain("export const POST");
  });

  it("GET /clients/{id}/research exists", () => {
    const source = readFileSync(join(ROOT, "src/app/api/agent/v1/clients/[id]/research/route.ts"), "utf-8");
    expect(source).toContain("export const GET");
    expect(source).toContain("researchReport.findMany");
  });
});

// ─── Point 8: Extras ────────────────────────────────────────────────────────

describe("Extras — insights CRITICAL type fix", () => {
  it("maps CRITICAL to WARNING before persisting", () => {
    const source = readFileSync(join(ROOT, "src/server/jobs/processors/insights-processor.ts"), "utf-8");
    expect(source).toContain("VALID_TYPES");
    expect(source).toContain('"CRITICAL"');
    expect(source).toContain('"WARNING"');
  });
});

describe("Extras — health/jobs per-job stale thresholds", () => {
  it("uses per-frequency stale thresholds", () => {
    const source = readFileSync(join(ROOT, "src/app/api/agent/v1/health/jobs/route.ts"), "utf-8");
    expect(source).toContain("STALE_MS");
    expect(source).toContain("weekly:");
    expect(source).toContain("biweekly:");
    expect(source).toContain("staleThreshold");
  });

  it("monitors dashboard:snapshot", () => {
    const source = readFileSync(join(ROOT, "src/app/api/agent/v1/health/jobs/route.ts"), "utf-8");
    expect(source).toContain("dashboard:snapshot");
  });
});
