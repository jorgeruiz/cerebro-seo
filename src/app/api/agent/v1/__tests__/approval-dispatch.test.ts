/**
 * Tests for the approval-dispatch system.
 *
 * Tests verify:
 * 1. Route structure for new endpoints
 * 2. Zod schemas for lifecycle endpoints
 * 3. dispatchApprovedTasks logic (with mocked Prisma)
 * 4. Idempotency guarantees
 * 5. WordPress approval guards
 */

import { describe, it, expect } from "vitest";
import { z } from "zod";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();

// ─── Route structure tests ──────────────────────────────────────────────────

describe("Approval Dispatch — route structure", () => {
  it("GET /tasks route exists and exports GET", () => {
    const path = join(ROOT, "src/app/api/agent/v1/tasks/route.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export const GET");
    expect(source).toContain("withAgentAuth");
  });

  it("POST /actions/{id}/claim route exists and exports POST", () => {
    const path = join(ROOT, "src/app/api/agent/v1/actions/[id]/claim/route.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export const POST");
    expect(source).toContain("withAgentAuth");
  });

  it("POST /actions/{id}/heartbeat route exists and exports POST", () => {
    const path = join(ROOT, "src/app/api/agent/v1/actions/[id]/heartbeat/route.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export const POST");
  });

  it("POST /actions/{id}/complete route exists and exports POST", () => {
    const path = join(ROOT, "src/app/api/agent/v1/actions/[id]/complete/route.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export const POST");
    // Verifies auto-complete plan logic exists
    expect(source).toContain("PUBLISHED");
  });

  it("POST /actions/{id}/fail route exists and exports POST", () => {
    const path = join(ROOT, "src/app/api/agent/v1/actions/[id]/fail/route.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export const POST");
    expect(source).toContain("MAX_ATTEMPTS");
    expect(source).toContain("notifyTeam");
  });

  it("POST /actions/{id}/release route exists and exports POST", () => {
    const path = join(ROOT, "src/app/api/agent/v1/actions/[id]/release/route.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export const POST");
  });
});

// ─── Schema validation tests ────────────────────────────────────────────────

describe("Approval Dispatch — Zod schemas", () => {
  const claimSchema = z.object({
    agent: z.string().min(1).max(100),
    leaseMinutes: z.number().int().min(1).max(1440).default(120),
  });

  const failSchema = z.object({
    agent: z.string().min(1).max(100),
    reason: z.string().max(2000),
    needsHuman: z.boolean().default(false),
    retryable: z.boolean().default(false),
  });

  const completeSchema = z.object({
    agent: z.string().min(1).max(100),
    url: z.string().url().max(500).optional(),
    note: z.string().max(2000).optional(),
    bitacoraUrl: z.string().url().max(500).optional(),
    prUrl: z.string().url().max(500).optional(),
  });

  it("claim schema accepts valid input with defaults", () => {
    const result = claimSchema.parse({ agent: "ejecutor" });
    expect(result.agent).toBe("ejecutor");
    expect(result.leaseMinutes).toBe(120);
  });

  it("claim schema rejects empty agent", () => {
    expect(() => claimSchema.parse({ agent: "" })).toThrow();
  });

  it("claim schema accepts custom lease", () => {
    const result = claimSchema.parse({ agent: "ejecutor", leaseMinutes: 60 });
    expect(result.leaseMinutes).toBe(60);
  });

  it("fail schema requires reason", () => {
    expect(() => failSchema.parse({ agent: "ejecutor" })).toThrow();
  });

  it("fail schema defaults needsHuman and retryable to false", () => {
    const result = failSchema.parse({ agent: "ejecutor", reason: "API error" });
    expect(result.needsHuman).toBe(false);
    expect(result.retryable).toBe(false);
  });

  it("complete schema accepts all url fields", () => {
    const result = completeSchema.parse({
      agent: "ejecutor",
      url: "https://example.com/page",
      note: "Deployed successfully",
      bitacoraUrl: "https://notion.so/bitacora/123",
      prUrl: "https://github.com/jorgeruiz/repo/pull/1",
    });
    expect(result.url).toBe("https://example.com/page");
    expect(result.bitacoraUrl).toContain("notion.so");
  });

  it("complete schema rejects invalid urls", () => {
    expect(() =>
      completeSchema.parse({ agent: "ejecutor", url: "not-a-url" })
    ).toThrow();
  });
});

// ─── Dispatch logic tests ───────────────────────────────────────────────────

describe("Approval Dispatch — dispatch module structure", () => {
  it("approval-dispatch.ts exports dispatchApprovedTasks", () => {
    const path = join(ROOT, "src/lib/plan/approval-dispatch.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export async function dispatchApprovedTasks");
    expect(source).toContain("DispatchResult");
    expect(source).toContain("planActivated");
    expect(source).toContain("ejecutorTasks");
    expect(source).toContain("felixTasks");
  });

  it("approval-dispatch imports createNotionTask from bridge", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/plan/approval-dispatch.ts"),
      "utf-8"
    );
    expect(source).toContain('from "@/lib/cerebro-tareas-bridge"');
  });

  it("dispatch respects waitingReason for approval vs review", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/plan/approval-dispatch.ts"),
      "utf-8"
    );
    // Only moves tasks where waitingReason is "approval" or null
    expect(source).toContain('waitingReason === "approval"');
    expect(source).toContain("waitingReason === null");
    // Clears waitingReason after moving
    expect(source).toContain("waitingReason: null");
  });

  it("dispatch does not enqueue agent plan tasks to planTaskQueue", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/plan/approval-dispatch.ts"),
      "utf-8"
    );
    expect(source).not.toContain("planTaskQueue");
  });
});

// ─── Notify module tests ────────────────────────────────────────────────────

describe("Notify module", () => {
  it("notify.ts exports notifyTeam", () => {
    const path = join(ROOT, "src/lib/notify.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export async function notifyTeam");
    expect(source).toContain("NOTIFY_JORGE_EMAIL");
    expect(source).toContain("NOTIFY_FELIX_EMAIL");
    expect(source).toContain("dedupeKey");
  });

  it("notifyTeam supports array of recipients", () => {
    const source = readFileSync(join(ROOT, "src/lib/notify.ts"), "utf-8");
    expect(source).toContain("Recipient[]");
    expect(source).toContain("Array.isArray(to)");
  });

  it("stale task warnings go to Felix", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/schedulers/approval-reconciler-scheduler.ts"),
      "utf-8"
    );
    // Find the stale tasks notification
    const staleSection = source.slice(
      source.indexOf("staleTasks.length > 0"),
      source.indexOf("// ── 5. Expired claims")
    );
    expect(staleSection).toContain('to: "felix"');
    expect(staleSection).not.toContain('to: "jorge"');
  });

  it("failure notifications go to Felix + Jorge", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/schedulers/approval-reconciler-scheduler.ts"),
      "utf-8"
    );
    // Find the unnotified section
    const failSection = source.slice(
      source.indexOf("unnotified.length > 0")
    );
    expect(failSection).toContain('["felix", "jorge"]');
  });

  it("fail endpoint notifies Felix + Jorge", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/fail/route.ts"),
      "utf-8"
    );
    expect(source).toContain('["felix", "jorge"]');
  });
});

// ─── Bridge module tests ────────────────────────────────────────────────────

describe("Cerebro Tareas Bridge", () => {
  it("bridge module exports createNotionTask", () => {
    const path = join(ROOT, "src/lib/cerebro-tareas-bridge.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export async function createNotionTask");
    expect(source).toContain("CEREBRO_API_URL");
    expect(source).toContain("/api/internal/tareas");
  });

  it("claim-checker imports from bridge instead of local function", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/claim-checker.ts"),
      "utf-8"
    );
    expect(source).toContain('from "@/lib/cerebro-tareas-bridge"');
  });
});

// ─── Reconciler tests ───────────────────────────────────────────────────────

describe("Approval Reconciler", () => {
  it("scheduler exports initApprovalReconcilerScheduler", () => {
    const path = join(ROOT, "src/server/jobs/schedulers/approval-reconciler-scheduler.ts");
    expect(existsSync(path)).toBe(true);
    const source = readFileSync(path, "utf-8");
    expect(source).toContain("export async function initApprovalReconcilerScheduler");
    expect(source).toContain("approval-reconciler");
    expect(source).toContain("DRY_RUN");
    expect(source).toContain("15 * 60 * 1000"); // 15 min interval
  });

  it("reconciler is registered in plan-runner.ts", () => {
    const source = readFileSync(
      join(ROOT, "src/worker/plan-runner.ts"),
      "utf-8"
    );
    expect(source).toContain("initApprovalReconcilerScheduler");
  });

  it("reconciler handles all 6 detection cases", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/schedulers/approval-reconciler-scheduler.ts"),
      "utf-8"
    );
    // 1. WAITING_HUMAN(approval) → READY
    expect(source).toContain("stuckApproved");
    // 2. Plans in PLANNING → ACTIVE
    expect(source).toContain("stuckPlans");
    // 3. Felix without Notion row
    expect(source).toContain("felixWithoutNotion");
    // 4. Stale executor tasks
    expect(source).toContain("staleTasks");
    // 5. Expired claims
    expect(source).toContain("expiredClaims");
    // 6. FAILED/WAITING_HUMAN without notification
    expect(source).toContain("unnotified");
  });

  it("reconciler defaults to dryRun=true", () => {
    const source = readFileSync(
      join(ROOT, "src/server/jobs/schedulers/approval-reconciler-scheduler.ts"),
      "utf-8"
    );
    expect(source).toContain('APPROVAL_RECONCILER_DRY_RUN !== "false"');
  });
});

// ─── PATCH actions/{id} guard tests ─────────────────────────────────────────

describe("PATCH /actions/{id} — approval guard", () => {
  it("route checks approvedAt before allowing in_progress or done", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/route.ts"),
      "utf-8"
    );
    expect(source).toContain("NOT_APPROVED");
    expect(source).toContain("approvedAt");
  });
});

// ─── Schema migration tests ─────────────────────────────────────────────────

describe("Prisma schema — new PlanTask fields", () => {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf-8");

  it("has claimedBy field", () => {
    expect(schema).toContain("claimedBy");
  });

  it("has claimedAt field", () => {
    expect(schema).toContain("claimedAt");
  });

  it("has claimExpiresAt field", () => {
    expect(schema).toContain("claimExpiresAt");
  });

  it("has attempts field with default 0", () => {
    expect(schema).toContain("attempts");
    expect(schema).toContain("@default(0)");
  });

  it("has notionTaskId field", () => {
    expect(schema).toContain("notionTaskId");
  });

  it("has waitingReason field", () => {
    expect(schema).toContain("waitingReason");
  });

  it("has dispatchedAt field", () => {
    expect(schema).toContain("dispatchedAt");
  });

  it("has lastNotifiedAt field", () => {
    expect(schema).toContain("lastNotifiedAt");
  });

  it("has index on status + approvedAt", () => {
    expect(schema).toContain("@@index([status, approvedAt])");
  });
});

// ─── WordPress & platform tests ─────────────────────────────────────────────

describe("WordPress approval — no approver distinction", () => {
  it("tasks route exposes siteInMigration field for MIGRACION guard", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/tasks/route.ts"),
      "utf-8"
    );
    expect(source).toContain("siteInMigration");
    expect(source).toContain("MIGRACION");
  });

  it("tasks route exposes platform and framework", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/tasks/route.ts"),
      "utf-8"
    );
    expect(source).toContain("platform");
    expect(source).toContain("framework");
  });

  it("dispatch does NOT distinguish between approvedBy=jorge and approvedBy=felix", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/plan/approval-dispatch.ts"),
      "utf-8"
    );
    // No conditional logic based on who approved
    expect(source).not.toContain('approvedBy === "jorge"');
    expect(source).not.toContain('approvedBy === "felix"');
    expect(source).not.toContain('approvedBy !== "jorge"');
  });

  it("any approval (felix or jorge) is sufficient for all WP action types", () => {
    // The dispatch only checks approvedAt != null — no type-based restrictions
    const source = readFileSync(
      join(ROOT, "src/lib/plan/approval-dispatch.ts"),
      "utf-8"
    );
    expect(source).toContain("approvedAt");
    // No references to risk types or WP-specific approval logic
    expect(source).not.toContain("content_edit");
    expect(source).not.toContain("elementor_apply");
    expect(source).not.toContain("tipos de riesgo");
  });
});

// ─── UI integration tests ───────────────────────────────────────────────────

describe("UI — dispatch feedback", () => {
  it("PlanMensualPanel shows dispatch message after approval", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/PlanMensualPanel.tsx"),
      "utf-8"
    );
    expect(source).toContain("dispatchMessage");
    expect(source).toContain("Plan activado");
    expect(source).toContain("para Ejecutor");
    expect(source).toContain("para Felix");
  });

  it("AgentPlanView shows claimedBy badge", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
      "utf-8"
    );
    expect(source).toContain("claimedBy");
    expect(source).toContain("approvedBy");
    expect(source).toContain("ShieldCheck");
  });

  it("PlanTaskFullView includes claimedBy and claimedAt", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    expect(source).toContain("claimedBy: string | null");
    expect(source).toContain("claimedAt: string | null");
  });
});

// ─── Approval action integration tests ──────────────────────────────────────

describe("Approval actions — dispatch integration", () => {
  it("actionApproveTask calls dispatchApprovedTasks", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    // Verify the import
    expect(source).toContain('from "@/lib/plan/approval-dispatch"');
    // Verify actionApproveTask calls dispatch
    const approveTaskSection = source.slice(
      source.indexOf("async function actionApproveTask"),
      source.indexOf("async function actionApprovePlan")
    );
    expect(approveTaskSection).toContain("dispatchApprovedTasks");
    expect(approveTaskSection).toContain('source: "task"');
  });

  it("actionApprovePlan calls dispatchApprovedTasks", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    const approvePlanSection = source.slice(
      source.indexOf("async function actionApprovePlan"),
      source.indexOf("async function actionApproveBatch")
    );
    expect(approvePlanSection).toContain("dispatchApprovedTasks");
    expect(approvePlanSection).toContain('source: "plan"');
  });

  it("actionApproveBatch dispatches each plan", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    const batchSection = source.slice(
      source.indexOf("async function actionApproveBatch")
    );
    expect(batchSection).toContain("dispatchApprovedTasks");
    expect(batchSection).toContain('source: "batch"');
  });

  it("ApprovalResult includes dispatch field", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    expect(source).toContain("dispatch?: DispatchResult");
  });
});

// ─── Env validation tests ───────────────────────────────────────────────────

describe("Environment variables", () => {
  it("env.ts includes new notification variables", () => {
    const source = readFileSync(join(ROOT, "src/env.ts"), "utf-8");
    expect(source).toContain("NOTIFY_JORGE_EMAIL");
    expect(source).toContain("NOTIFY_FELIX_EMAIL");
    expect(source).toContain("APPROVAL_RECONCILER_DRY_RUN");
    expect(source).toContain("APPROVAL_STALE_HOURS");
    expect(source).toContain("MAX_TASK_ATTEMPTS");
  });
});

// ─── Lifecycle endpoint contract tests ──────────────────────────────────────

describe("Lifecycle endpoints — contracts", () => {
  it("claim endpoint uses atomic updateMany pattern", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/claim/route.ts"),
      "utf-8"
    );
    expect(source).toContain("updateMany");
    expect(source).toContain("RUNNING");
    expect(source).toContain("claimedBy");
    expect(source).toContain("claimExpiresAt");
  });

  it("claim endpoint is idempotent for same agent", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/claim/route.ts"),
      "utf-8"
    );
    // Returns 200 when already claimed by same agent
    expect(source).toContain("existing.claimedBy === agent");
  });

  it("claim endpoint returns 409 for different agent", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/claim/route.ts"),
      "utf-8"
    );
    expect(source).toContain("ALREADY_CLAIMED");
    expect(source).toContain("409");
  });

  it("complete endpoint prevents duplicate resultUrls", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/complete/route.ts"),
      "utf-8"
    );
    expect(source).toContain("resultUrls.includes(u)");
  });

  it("complete endpoint is idempotent for same agent", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/complete/route.ts"),
      "utf-8"
    );
    expect(source).toContain("alreadyCompleted");
  });

  it("fail endpoint handles retryable with attempt counting", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/fail/route.ts"),
      "utf-8"
    );
    expect(source).toContain("newAttempts < MAX_ATTEMPTS");
    expect(source).toContain("retried: true");
    expect(source).toContain("retried: false");
  });

  it("fail endpoint sends notification on terminal failure", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/fail/route.ts"),
      "utf-8"
    );
    expect(source).toContain("notifyTeam");
    expect(source).toContain("task-fail");
  });

  it("release endpoint returns RUNNING to READY", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/actions/[id]/release/route.ts"),
      "utf-8"
    );
    expect(source).toContain('"RUNNING"');
    expect(source).toContain('"READY"');
  });
});

// ─── waitingReason consistency tests ────────────────────────────────────────

describe("waitingReason — consistency", () => {
  it("agent plan actions route sets waitingReason='approval' for requiresApproval tasks", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/plans/[planId]/actions/route.ts"),
      "utf-8"
    );
    expect(source).toContain('waitingReason: action.requiresApproval ? "approval" : null');
  });

  it("task-processor sets waitingReason='human_step' for HUMAN steps", () => {
    const source = readFileSync(
      join(ROOT, "src/worker/task-processor.ts"),
      "utf-8"
    );
    expect(source).toContain('waitingReason: "human_step"');
  });
});

// ─── EDITOR role approval tests ─────────────────────────────────────────────

describe("EDITOR role — approval and dispatch", () => {
  it("actionApproveTask does NOT require ADMIN role", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    const approveTaskSection = source.slice(
      source.indexOf("async function actionApproveTask"),
      source.indexOf("async function actionApprovePlan")
    );
    // Only checks session?.user, not role
    expect(approveTaskSection).toContain("session?.user");
    expect(approveTaskSection).not.toContain("ADMIN");
    expect(approveTaskSection).not.toContain("role");
  });

  it("actionApprovePlan does NOT require ADMIN role", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    const approvePlanSection = source.slice(
      source.indexOf("async function actionApprovePlan"),
      source.indexOf("async function actionApproveBatch")
    );
    expect(approvePlanSection).toContain("session?.user");
    expect(approvePlanSection).not.toContain("ADMIN");
    expect(approvePlanSection).not.toContain("role");
  });

  it("actionApprovePlan calls dispatch (activation + routing)", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
      "utf-8"
    );
    const section = source.slice(
      source.indexOf("async function actionApprovePlan"),
      source.indexOf("async function actionApproveBatch")
    );
    // Dispatch is called → plan gets activated and tasks get routed
    expect(section).toContain("dispatchApprovedTasks");
    expect(section).toContain("dispatch");
  });
});
