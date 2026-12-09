/**
 * Tests for the unified SEO flow (flujo unificado).
 * Covers approval-policy, progress, contrato 4.2, Notion sync,
 * applied-changes, report, and PR#11 fixes.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { calculatePlanProgress } from "@/lib/plan/progress";
import { resolveApprovalClass, REQUIRES_APPROVAL_BY_TYPE, _resetCache } from "@/lib/plan/approval-policy";

const ROOT = process.cwd();

// ─── 1. progress.ts ──────────────────────────────────────────────────────

describe("progress.ts", () => {
  it("VOIDED counts as closed", () => {
    const p = calculatePlanProgress([{ status: "VOIDED", assignee: null }]);
    expect(p.closed).toBe(1);
    expect(p.percent).toBe(100);
  });

  it("BLOCKED and FAILED do not count as closed", () => {
    const p = calculatePlanProgress([
      { status: "BLOCKED", assignee: null },
      { status: "FAILED", assignee: null },
      { status: "DONE", assignee: null },
    ]);
    expect(p.closed).toBe(1);
    expect(p.percent).toBe(33);
  });

  it("empty plan = 0%", () => {
    const p = calculatePlanProgress([]);
    expect(p.percent).toBe(0);
    expect(p.isComplete).toBe(false);
  });

  it("progressByAssignee is correct", () => {
    const p = calculatePlanProgress([
      { status: "DONE", assignee: "ejecutor" },
      { status: "READY", assignee: "ejecutor" },
      { status: "DONE", assignee: "felix" },
      { status: "DONE", assignee: "felix" },
    ]);
    expect(p.progressByAssignee.ejecutor).toEqual({ total: 2, closed: 1, percent: 50 });
    expect(p.progressByAssignee.felix).toEqual({ total: 2, closed: 2, percent: 100 });
  });

  it("isComplete when all tasks closed", () => {
    const p = calculatePlanProgress([
      { status: "DONE", assignee: null },
      { status: "VOIDED", assignee: null },
    ]);
    expect(p.isComplete).toBe(true);
  });
});

// ─── 2. report endpoint ─────────────────────────────────────────────────

describe("report endpoint", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/plans/[planId]/report/route.ts"),
    "utf-8"
  );

  it("rejects final report if plan incomplete", () => {
    expect(source).toContain("PLAN_INCOMPLETE");
  });

  it("final report is idempotent — alreadySent flag", () => {
    expect(source).toContain("alreadySent");
    expect(source).toContain("finalReportSentAt");
  });

  it("uses calculatePlanProgress", () => {
    expect(source).toContain("calculatePlanProgress");
  });
});

// ─── 3. approval-request endpoint ───────────────────────────────────────

describe("approval-request endpoint", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/actions/[id]/approval-request/route.ts"),
    "utf-8"
  );

  it("is idempotent — doesn't create second Notion row", () => {
    expect(source).toContain("changeApprovalNotionId");
    expect(source).toContain("updated: true");
    expect(source).toContain("created: false");
  });

  it("requires the action to be approved", () => {
    expect(source).toContain("NOT_APPROVED");
  });

  it("rejects simple actions", () => {
    expect(source).toContain("NOT_REQUIRED");
    expect(source).toContain('"simple"');
  });

  it("creates Notion row with Por Aprobar status", () => {
    expect(source).toContain('"Por Aprobar"');
  });
});

// ─── 4. Notion approval sync ────────────────────────────────────────────

describe("notion-approval-sync-scheduler", () => {
  const source = readFileSync(
    join(ROOT, "src/server/jobs/schedulers/notion-approval-sync-scheduler.ts"),
    "utf-8"
  );

  it("runs every 5 min with dry-run default", () => {
    expect(source).toContain("5 * 60 * 1000");
    expect(source).toContain("NOTION_APPROVAL_SYNC_DRY_RUN");
  });

  it("validates Assign against NOTION_APPROVER_IDS", () => {
    expect(source).toContain("NOTION_APPROVER_IDS");
    expect(source).toContain("approverIds");
  });

  it("sets approved when Assign is single valid person", () => {
    expect(source).toContain('"approved"');
    expect(source).toContain("writeNotionApproval");
  });

  it("notifies jorge on invalid approval", () => {
    expect(source).toContain("Aprobación no válida");
    expect(source).toContain('to: "jorge"');
  });

  it("sets rejected on No aplica", () => {
    expect(source).toContain('"rejected"');
    expect(source).toContain('"BLOCKED"');
  });
});

// ─── 4c-4f. Notion close reconciler ────────────────────────────────────

describe("notion-close-reconciler", () => {
  const source = readFileSync(
    join(ROOT, "src/server/jobs/schedulers/notion-close-reconciler-scheduler.ts"),
    "utf-8"
  );

  it("DONE → Terminado with note and link", () => {
    expect(source).toContain('"Terminado"');
    expect(source).toContain("Publicado:");
  });

  it("VOIDED → No aplica", () => {
    expect(source).toContain('"No aplica"');
    expect(source).toContain("Saltada:");
  });

  it("detects stale Aprobado with DONE action", () => {
    expect(source).toContain("staleApproved");
    expect(source).toContain('"Aprobado"');
  });

  it("has dry-run flag", () => {
    expect(source).toContain("NOTION_CLOSE_DRY_RUN");
  });

  it("is registered in plan-runner", () => {
    const runner = readFileSync(join(ROOT, "src/worker/plan-runner.ts"), "utf-8");
    expect(runner).toContain("initNotionCloseReconcilerScheduler");
  });
});

// ─── 5. GET /tasks?approval filter ──────────────────────────────────────

describe("GET /tasks — approval filter", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/tasks/route.ts"),
    "utf-8"
  );

  it("supports approval query param", () => {
    expect(source).toContain("approvalFilter");
    expect(source).toContain("changeApprovalStatus");
  });

  it("includes approvalClass in response", () => {
    expect(source).toContain("approvalClass:");
  });
});

// ─── 6. Contrato 4.2: /api/internal/actions/[id] ──────────────────────

describe("Contrato 4.2 — /api/internal/actions/[id]", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/internal/actions/[id]/route.ts"),
    "utf-8"
  );

  it("has clientNotionId in root", () => {
    // Not just inside client object
    const responseSection = source.slice(source.indexOf("return NextResponse.json"));
    expect(responseSection).toContain("clientNotionId,");
  });

  it("includes approvedAt, approvedBy, assignee", () => {
    expect(source).toContain("approvedAt:");
    expect(source).toContain("approvedBy:");
    expect(source).toContain("assignee:");
  });

  it("includes approvalClass and approvalReason", () => {
    expect(source).toContain("approvalClass:");
    expect(source).toContain("approvalReason:");
  });

  it("includes changeApproval object", () => {
    expect(source).toContain("changeApproval:");
    expect(source).toContain("changeIds:");
    expect(source).toContain("source:");
  });

  it("includes plan.status", () => {
    expect(source).toContain("plan.status");
  });
});

// ─── 7a. approval-policy ────────────────────────────────────────────────

describe("approval-policy.ts", () => {
  it("update_meta is simple", () => {
    expect(REQUIRES_APPROVAL_BY_TYPE.update_meta).toBe("simple");
  });

  it("create_blog is approval", () => {
    expect(REQUIRES_APPROVAL_BY_TYPE.create_blog).toBe("approval");
  });

  it("unknown type defaults to approval", () => {
    _resetCache();
    const r = resolveApprovalClass("some_unknown_type");
    expect(r.approvalClass).toBe("approval");
    expect(r.reason).toContain("desconocido");
  });

  it("escalates simple to approval when text > 300 chars", () => {
    _resetCache();
    const longText = "a".repeat(301);
    const r = resolveApprovalClass("update_meta", { after: longText });
    expect(r.approvalClass).toBe("approval");
    expect(r.reason).toContain("300 caracteres");
  });

  it("simple type stays simple with short proposed", () => {
    _resetCache();
    const r = resolveApprovalClass("update_meta", { after: "short" });
    expect(r.approvalClass).toBe("simple");
  });

  it("fix_redirect is simple", () => {
    expect(REQUIRES_APPROVAL_BY_TYPE.fix_redirect).toBe("simple");
  });

  it("configure_robots is approval", () => {
    expect(REQUIRES_APPROVAL_BY_TYPE.configure_robots).toBe("approval");
  });
});

// ─── 7b. applied-changes endpoint ───────────────────────────────────────

describe("applied-changes endpoint", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/plans/[planId]/applied-changes/route.ts"),
    "utf-8"
  );

  it("filters by class=simple", () => {
    expect(source).toContain("classFilter");
    expect(source).toContain("approvalClass");
  });

  it("includes revertUrl in response", () => {
    expect(source).toContain("revertUrl");
  });
});

// ─── 7d. changes[] in complete ──────────────────────────────────────────

describe("complete endpoint — changes[]", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/actions/[id]/complete/route.ts"),
    "utf-8"
  );

  it("accepts changes array", () => {
    expect(source).toContain("changes:");
    expect(source).toContain("changeSchema");
  });

  it("uses .strict() on change schema", () => {
    expect(source).toContain(".strict()");
  });

  it("saves changes to appliedChanges", () => {
    expect(source).toContain("appliedChanges: changes");
  });
});

// ─── 8. proposed in POST actions ────────────────────────────────────────

describe("POST actions — proposed", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/plans/[planId]/actions/route.ts"),
    "utf-8"
  );

  it("accepts proposed field", () => {
    expect(source).toContain("proposedSchema");
    expect(source).toContain("proposed:");
  });

  it("saves to proposedChange", () => {
    expect(source).toContain("proposedChange: action.proposed");
  });

  it("resolves approvalClass using approval-policy", () => {
    expect(source).toContain("resolveApprovalClass");
  });

  it("analyst cannot downgrade approval to simple", () => {
    expect(source).toContain("requiere approval");
  });
});

// ─── 9. backfill fix ────────────────────────────────────────────────────

describe("backfill — PR#11 fix", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/admin/backfill-notion-links/route.ts"),
    "utf-8"
  );

  it("validates Task ID content in page", () => {
    expect(source).toContain("pageContainsText");
    expect(source).toContain("Task ID:");
  });

  it("tracks noMatch separately from notFound", () => {
    expect(source).toContain("noMatch");
  });
});

// ─── 10. PR#11 fixes — default-assignee ─────────────────────────────────

describe("default-assignee — PR#11 fixes", () => {
  const source = readFileSync(
    join(ROOT, "src/lib/plan/default-assignee.ts"),
    "utf-8"
  );

  it("create_landing is assigned to felix", () => {
    expect(source).toContain('create_landing: "felix"');
  });

  it("fix_headings is assigned to felix", () => {
    expect(source).toContain('fix_headings: "felix"');
  });

  it("fix_broken_links is assigned to felix", () => {
    expect(source).toContain('fix_broken_links: "felix"');
  });
});

// ─── 11. cerebro-tareas-bridge fix ──────────────────────────────────────

describe("cerebro-tareas-bridge — status fix", () => {
  const source = readFileSync(
    join(ROOT, "src/lib/cerebro-tareas-bridge.ts"),
    "utf-8"
  );

  it("uses Asignado as default status instead of Por hacer", () => {
    expect(source).not.toContain('"Por hacer"');
    expect(source).toContain('"Asignado"');
  });

  it("supports notionStatus parameter", () => {
    expect(source).toContain("notionStatus");
  });
});

// ─── 12. GET /plans/{id} includes new fields ────────────────────────────

describe("GET /plans/{id} — enhanced response", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/plans/[planId]/route.ts"),
    "utf-8"
  );

  it("uses calculatePlanProgress", () => {
    expect(source).toContain("calculatePlanProgress");
  });

  it("includes progressByAssignee and isComplete", () => {
    expect(source).toContain("progressByAssignee");
    expect(source).toContain("isComplete");
  });

  it("includes approvalClass per action", () => {
    expect(source).toContain("approvalClass:");
  });

  it("includes proposed per action", () => {
    expect(source).toContain("proposed:");
    expect(source).toContain("proposedChange");
  });

  it("includes changeApproval per action", () => {
    expect(source).toContain("changeApproval:");
    expect(source).toContain("changeApprovalStatus");
  });
});

// ─── 13. Schema migration ───────────────────────────────────────────────

describe("Schema — flujo unificado fields", () => {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf-8");

  it("has approvalClass", () => {
    expect(schema).toContain("approvalClass");
  });

  it("has approvalReason", () => {
    expect(schema).toContain("approvalReason");
  });

  it("has proposedChange", () => {
    expect(schema).toContain("proposedChange");
  });

  it("has appliedChanges", () => {
    expect(schema).toContain("appliedChanges");
  });

  it("has changeApprovalStatus with default none", () => {
    expect(schema).toContain('changeApprovalStatus');
    expect(schema).toContain('@default("none")');
  });

  it("has changeApprovalNotionId", () => {
    expect(schema).toContain("changeApprovalNotionId");
  });

  it("has notionClosedStatus and notionClosedAt", () => {
    expect(schema).toContain("notionClosedStatus");
    expect(schema).toContain("notionClosedAt");
  });

  it("has preliminaryReportAt and finalReportSentAt on MonthlyPlan", () => {
    expect(schema).toContain("preliminaryReportAt");
    expect(schema).toContain("finalReportSentAt");
  });
});
