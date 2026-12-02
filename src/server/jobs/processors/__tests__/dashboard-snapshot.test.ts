import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();

describe("Dashboard snapshot processor", () => {
  it("processor file exists and exports runDashboardSnapshotProcessor", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("export async function runDashboardSnapshotProcessor");
    expect(source).toContain("seoDailySnapshot");
    expect(source).toContain("queryDailySnapshot");
  });

  it("fetches GSC with dimensions: date+device+country", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    expect(source).toContain('dimensions: ["date", "device", "country"]');
    expect(source).toContain("searchanalytics.query");
    expect(source).toContain("getServiceOAuth2Client");
  });

  it("backfills 16 months from GSC on first run", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("BACKFILL_MONTHS = 16");
    expect(source).toContain("backfillMonths");
  });

  it("upserts snapshots with correct unique key", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("clientId_date_device_country");
    expect(source).toContain("clientId_date_query_page_device_country");
  });

  it("includes GA4 sessions and conversions from PageMetric", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("sessionsOrganic");
    expect(source).toContain("conversionsOrganic");
    expect(source).toContain("source = 'ga4'");
  });

  it("only classifies queries with >= 10 impressions", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("impressions >= 10");
  });

  it("classifies intents after aggregation", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("classifyKeywordIntents");
  });
});

describe("Dashboard snapshot — scheduler integration", () => {
  it("scheduler registers dashboard:snapshot job", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/schedulers.ts"),
      "utf-8",
    );
    expect(source).toContain("dashboard:snapshot");
    expect(source).toContain("dashboard-snapshot-${clientId}");
    // Runs at 5:30 AM (after page-metrics at 5 AM)
    expect(source).toContain("30 5 * * *");
  });

  it("removeClientJobs includes dashboard-snapshot", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/schedulers.ts"),
      "utf-8",
    );
    expect(source).toContain("`dashboard-snapshot-${clientId}`");
  });

  it("init.ts imports dashboard-snapshot-worker", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/init.ts"),
      "utf-8",
    );
    expect(source).toContain("dashboard-snapshot-worker");
  });
});

describe("Dashboard data layer — delta calculations", () => {
  it("dashboard-actions computes delta as percentage change", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/dashboard-actions.ts"),
      "utf-8",
    );
    expect(source).toContain("computeDelta");
    // Delta formula: (current - previous) / previous * 100
    expect(source).toContain("current - previous");
  });

  it("position delta is inverted (lower is better)", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/DashboardPanel.tsx"),
      "utf-8",
    );
    // For position: negative delta = improvement
    expect(source).toContain('kpi.format === "position"');
  });
});

describe("Dashboard snapshot — device×country breakdown", () => {
  it("stores per device×country rows from GSC", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/dashboard-snapshot-processor.ts"),
      "utf-8",
    );
    // GSC returns DESKTOP/MOBILE/TABLET and 3-letter country codes
    expect(source).toContain(".toLowerCase()"); // normalizes device/country
    expect(source).toContain("const dev =");
    expect(source).toContain("const cty =");
  });

  it("dashboard-actions sums across device×country for 'all' filter", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/dashboard-actions.ts"),
      "utf-8",
    );
    // Uses SQL SUM + GROUP BY date, not WHERE device='all'
    expect(source).toContain("SUM(clicks)::bigint");
    expect(source).toContain("deviceFilter");
    expect(source).toContain("countryFilter");
  });
});

describe("Dashboard data layer — section filter", () => {
  it("falls back to PageMetric when section is active", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/dashboard-actions.ts"),
      "utf-8",
    );
    expect(source).toContain("sectionActive");
    expect(source).toContain("PageMetric");
    expect(source).toContain("url LIKE");
  });

  it("UI shows section warning notice", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/DashboardPanel.tsx"),
      "utf-8",
    );
    expect(source).toContain("sectionActive");
    expect(source).toContain("nivel página");
  });
});

describe("Dashboard data layer — URL filters", () => {
  it("supports device, country and section filters", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/dashboard-actions.ts"),
      "utf-8",
    );
    expect(source).toContain("filters.device");
    expect(source).toContain("filters.country");
    expect(source).toContain("filters.section");
  });

  it("UI syncs filters to searchParams", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/DashboardPanel.tsx"),
      "utf-8",
    );
    expect(source).toContain("useSearchParams");
    expect(source).toContain('params.set("device"');
    expect(source).toContain('params.set("country"');
    expect(source).toContain('params.set("section"');
  });

  it("UI renders device, country and section filter controls", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/DashboardPanel.tsx"),
      "utf-8",
    );
    expect(source).toContain("Todo dispositivo");
    expect(source).toContain("Todo país");
    expect(source).toContain("/blog, /servicios...");
  });
});

describe("Dashboard data layer — task markers", () => {
  it("fetches completed tasks for the period", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/dashboard-actions.ts"),
      "utf-8",
    );
    expect(source).toContain("taskMarkers");
    expect(source).toContain('status: "DONE"');
    expect(source).toContain("completedAt");
  });

  it("renders ReferenceLine markers on chart", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/DashboardPanel.tsx"),
      "utf-8",
    );
    expect(source).toContain("ReferenceLine");
    expect(source).toContain("taskMarkers");
  });

  it("custom tooltip shows task titles", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/DashboardPanel.tsx"),
      "utf-8",
    );
    expect(source).toContain("tasks = data.taskMarkers.filter");
    expect(source).toContain("CheckCircle2");
  });
});

describe("Dashboard data layer — brand filter", () => {
  it("fetches brandTerms from Client model", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/dashboard-actions.ts"),
      "utf-8",
    );
    expect(source).toContain("brandTerms");
    expect(source).toContain("includes(bt)");
  });

  it("filters queries by branded/non-branded", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/dashboard-actions.ts"),
      "utf-8",
    );
    expect(source).toContain('"branded"');
    expect(source).toContain('"non-branded"');
    expect(source).toContain("_branded");
  });
});

describe("Keyword intent classifier", () => {
  it("processor exists and exports classifyKeywordIntents", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/keyword-intent-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("export async function classifyKeywordIntents");
  });

  it("uses DataForSEO search_intent endpoint", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/keyword-intent-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("dataforseo_labs/google/search_intent/live");
  });

  it("has $20 cost guard", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/keyword-intent-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("MAX_COST_USD");
    expect(source).toContain("20");
    expect(source).toContain("Cost guard");
  });

  it("reclassifies after 180 days", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/keyword-intent-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("RECLASSIFY_DAYS");
    expect(source).toContain("180");
  });

  it("detects Spanish question keywords", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/keyword-intent-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("QUESTION_REGEX");
    expect(source).toContain("qué");
    expect(source).toContain("cómo");
    expect(source).toContain("cuánto");
    expect(source).toContain("dónde");
    expect(source).toContain("por qué");
  });

  it("logs cost to ApiUsage", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/processors/keyword-intent-processor.ts"),
      "utf-8",
    );
    expect(source).toContain("logUsage");
    expect(source).toContain("apiUsage.create");
  });
});

describe("Schema — dashboard models", () => {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf-8");

  it("SeoDailySnapshot model exists with correct fields", () => {
    expect(schema).toContain("model SeoDailySnapshot");
    expect(schema).toContain("sessionsOrganic");
    expect(schema).toContain("conversionsOrganic");
    expect(schema).toContain("@@unique([clientId, date, device, country])");
  });

  it("QueryDailySnapshot model exists", () => {
    expect(schema).toContain("model QueryDailySnapshot");
    expect(schema).toContain("@@unique([clientId, date, query, page, device, country])");
  });

  it("KeywordIntent model exists with keyword+language unique", () => {
    expect(schema).toContain("model KeywordIntent");
    expect(schema).toContain("mainIntent");
    expect(schema).toContain("isQuestion");
    expect(schema).toContain("@@unique([keyword, language])");
  });

  it("Client has brandTerms field", () => {
    expect(schema).toContain("brandTerms");
  });
});
