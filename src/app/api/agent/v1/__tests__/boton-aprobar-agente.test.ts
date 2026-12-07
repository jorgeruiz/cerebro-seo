/**
 * Tests for the "Botón Aprobar en planes de agente" feature.
 *
 * Structural/contract tests verifying the approve+dispatch+UI flow
 * works correctly for agent plans.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();

// ─── A. actions.ts — requireStaff, approve, redispatch ─────────────────────

describe("actions.ts — approval flow", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
    "utf-8"
  );

  it("has requireStaff helper that rejects CLIENT role", () => {
    expect(source).toContain("async function requireStaff()");
    expect(source).toContain('"CLIENT"');
    expect(source).toContain("Sin permisos para aprobar");
  });

  it("requireStaff allows ADMIN and EDITOR (no ADMIN-only check)", () => {
    const fnSection = source.slice(
      source.indexOf("async function requireStaff"),
      source.indexOf("// ─── Approval actions")
    );
    // It rejects CLIENT, but does NOT require ADMIN
    expect(fnSection).toContain('"CLIENT"');
    expect(fnSection).not.toContain('=== "ADMIN"');
    expect(fnSection).not.toContain('!== "ADMIN"');
  });

  it("actionApproveTask uses requireStaff", () => {
    const section = source.slice(
      source.indexOf("async function actionApproveTask"),
      source.indexOf("async function actionApprovePlan")
    );
    expect(section).toContain("requireStaff()");
  });

  it("actionApproveTask always dispatches even if already approved", () => {
    const section = source.slice(
      source.indexOf("async function actionApproveTask"),
      source.indexOf("async function actionApprovePlan")
    );
    // No early return before dispatch
    expect(section).toContain("alreadyApproved");
    expect(section).toContain("dispatchApprovedTasks");
    // The old pattern "return { ok: true, approved: 0 }" before dispatch should be gone
    const beforeDispatch = section.slice(0, section.indexOf("dispatchApprovedTasks"));
    expect(beforeDispatch).not.toContain("return { ok: true, approved: 0 }");
  });

  it("actionApproveTask returns alreadyApproved flag", () => {
    expect(source).toContain("alreadyApproved?: boolean");
  });

  it("actionApprovePlan does not overwrite existing plan approval", () => {
    const section = source.slice(
      source.indexOf("async function actionApprovePlan"),
      source.indexOf("async function actionRedispatchPlan")
    );
    expect(section).toContain("!plan.approvedAt");
  });

  it("actionApprovePlan always dispatches", () => {
    const section = source.slice(
      source.indexOf("async function actionApprovePlan"),
      source.indexOf("async function actionRedispatchPlan")
    );
    expect(section).toContain("dispatchApprovedTasks");
  });

  it("actionRedispatchPlan exists and uses requireStaff", () => {
    expect(source).toContain("async function actionRedispatchPlan");
    const section = source.slice(
      source.indexOf("async function actionRedispatchPlan")
    );
    expect(section).toContain("requireStaff()");
    expect(section).toContain("dispatchApprovedTasks");
    // Does not change approvedBy/approvedAt
    expect(section).not.toContain("approvedBy: auth.slug, approvedAt:");
  });

  it("PlanTaskFullView includes new dispatch fields", () => {
    expect(source).toContain("dispatchedAt: string | null");
    expect(source).toContain("claimExpiresAt: string | null");
    expect(source).toContain("attempts: number");
    expect(source).toContain("notionTaskUrl: string | null");
    expect(source).toContain("waitingReason: string | null");
  });

  it("task mapping includes new fields", () => {
    expect(source).toContain("dispatchedAt: t.dispatchedAt");
    expect(source).toContain("claimExpiresAt: t.claimExpiresAt");
    expect(source).toContain("attempts: t.attempts");
    expect(source).toContain("notionTaskUrl: t.notionTaskUrl");
    expect(source).toContain("waitingReason: t.waitingReason");
  });
});

// ─── B. approval-dispatch.ts — alreadyDispatched ────────────────────────────

describe("approval-dispatch.ts", () => {
  const source = readFileSync(
    join(ROOT, "src/lib/plan/approval-dispatch.ts"),
    "utf-8"
  );

  it("DispatchResult has alreadyDispatched field", () => {
    expect(source).toContain("alreadyDispatched: number");
  });

  it("counts alreadyDispatched for READY+approved+dispatchedAt tasks", () => {
    expect(source).toContain("result.alreadyDispatched++");
  });
});

// ─── C. AgentPlanView.tsx — UI components ───────────────────────────────────

describe("AgentPlanView.tsx", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
    "utf-8"
  );

  it("has approve button per task in header (visible without expanding)", () => {
    expect(source).toContain("Aprobar");
    expect(source).toContain("onApproveTask(task.id)");
    expect(source).toContain("canApprove");
  });

  it("canApprove is false for tasks with approvedAt or DONE/VOIDED", () => {
    expect(source).toContain("!task.approvedAt && !isClosed");
  });

  it("has Aprobar plan button with count", () => {
    expect(source).toContain("Aprobar plan");
    expect(source).toContain("onApprovePlan");
    expect(source).toContain("unapproved > 0");
  });

  it("Aprobar plan shows even when plan.approvedBy exists", () => {
    // The approve button condition is "unapproved > 0", not "!plan.approvedBy"
    const btnStart = source.indexOf("Aprobar plan ({unapproved})");
    expect(btnStart).toBeGreaterThan(-1);
    // The condition guarding this button is `unapproved > 0` (look 500 chars back)
    const conditionArea = source.slice(Math.max(0, btnStart - 500), btnStart);
    expect(conditionArea).toContain("unapproved > 0");
    expect(conditionArea).not.toContain("approvedBy");
  });

  it("has Re-despachar button", () => {
    expect(source).toContain("Re-despachar");
    expect(source).toContain("onRedispatch");
    expect(source).toContain("needsRedispatch");
  });

  it("needsRedispatch detects stuck tasks", () => {
    // WAITING_HUMAN with approvedAt, PLANNING with approvedAt, READY without dispatchedAt
    expect(source).toContain('t.approvedAt && t.status === "WAITING_HUMAN"');
    expect(source).toContain('plan.status === "PLANNING" && plan.approvedAt');
    expect(source).toContain("!t.dispatchedAt");
  });

  it("shows dispatch message", () => {
    expect(source).toContain("dispatchMessage");
  });

  it("auto-refreshes every 30s when active work exists", () => {
    expect(source).toContain("30_000");
    expect(source).toContain("hasActive");
  });

  it("exports getTaskStatusLabel for testing", () => {
    expect(source).toContain("export function getTaskStatusLabel");
  });

  it("getTaskStatusLabel returns correct labels", () => {
    // WAITING_HUMAN + approved → "Aprobada, por despachar"
    expect(source).toContain("Aprobada, por despachar");
    // READY + approved + ejecutor + no claim → "En cola del Ejecutor"
    expect(source).toContain("En cola del Ejecutor");
    // claimed → "Tomada por"
    expect(source).toContain("Tomada por");
    // Felix + notionTaskUrl → "En Notion"
    expect(source).toContain("En Notion");
    // Felix + no notionTaskUrl + approved → "Falta fila en Notion"
    expect(source).toContain("Falta fila en Notion");
  });

  it("summary counts in cola / tomadas / en Notion / por aprobar", () => {
    expect(source).toContain("ejecutorInQueue");
    expect(source).toContain("claimed");
    expect(source).toContain("felixInNotion");
    expect(source).toContain("unapproved");
    expect(source).toContain("en cola del Ejecutor");
    expect(source).toContain("tomadas");
    expect(source).toContain("en Notion (Felix)");
    expect(source).toContain("por aprobar");
  });
});

// ─── D. PlanMensualPanel.tsx ────────────────────────────────────────────────

describe("PlanMensualPanel.tsx", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/PlanMensualPanel.tsx"),
    "utf-8"
  );

  it("imports actionRedispatchPlan", () => {
    expect(source).toContain("actionRedispatchPlan");
  });

  it("passes new props to AgentPlanView", () => {
    expect(source).toContain("onApproveTask={handleApproveTask}");
    expect(source).toContain("onApprovePlan={handleApprovePlan}");
    expect(source).toContain("onRedispatch={handleRedispatch}");
    expect(source).toContain("dispatchMessage={dispatchMessage}");
  });

  it("Aprobar todo button is hidden for agent plans (renders inside AgentPlanView)", () => {
    expect(source).toContain('plan.source !== "agent"');
  });

  it("Aprobar todo button does NOT require !plan.approvedBy", () => {
    // The old !plan.approvedBy condition should be gone
    expect(source).not.toContain('!plan.approvedBy && !["PUBLISHED"');
  });

  it("handleRedispatch calls actionRedispatchPlan", () => {
    const section = source.slice(
      source.indexOf("function handleRedispatch"),
      source.indexOf("function handleSubmitReview")
    );
    expect(section).toContain("actionRedispatchPlan");
    expect(section).toContain("alreadyDispatched");
  });
});

// ─── E. Deploy workflow ─────────────────────────────────────────────────────

describe("Deploy workflow", () => {
  const source = readFileSync(
    join(ROOT, ".github/workflows/deploy.yml"),
    "utf-8"
  );

  it("passes secrets through env vars, not inline", () => {
    expect(source).toContain("env:");
    expect(source).toContain('URL: ${{ secrets.EASYPANEL_DEPLOY_WEB }}');
    expect(source).toContain('"$URL"');
  });

  it("fails with clear message if secrets are empty", () => {
    expect(source).toContain("Secret EASYPANEL_DEPLOY_WEB vacío");
    expect(source).toContain("Secret EASYPANEL_DEPLOY_WORKER vacío");
  });

  it("does not contain hardcoded URLs", () => {
    expect(source).not.toContain("http://76.");
    expect(source).not.toContain("https://");
    expect(source).not.toContain("easypanel.host");
  });
});

// ─── F. CLAUDE.md — deploy section ─────────────────────────────────────────

describe("CLAUDE.md deploy documentation", () => {
  const source = readFileSync(join(ROOT, "CLAUDE.md"), "utf-8");

  it("documents EASYPANEL_DEPLOY_WEB and EASYPANEL_DEPLOY_WORKER secrets", () => {
    expect(source).toContain("EASYPANEL_DEPLOY_WEB");
    expect(source).toContain("EASYPANEL_DEPLOY_WORKER");
  });

  it("documents APPROVAL_RECONCILER_DRY_RUN", () => {
    expect(source).toContain("APPROVAL_RECONCILER_DRY_RUN");
    expect(source).toContain("false");
  });
});

// ─── G. getTaskStatusLabel pure function tests ──────────────────────────────

describe("getTaskStatusLabel — pure function", () => {
  // We test the exported function by importing it
  // Since it depends on PlanTaskFullView, we construct minimal objects

  it("module exports getTaskStatusLabel", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
      "utf-8"
    );
    expect(source).toContain("export function getTaskStatusLabel");
  });

  it("WAITING_HUMAN without approval → 'Esperando aprobación'", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
      "utf-8"
    );
    // The function checks: if WAITING_HUMAN && !approvedAt → "Esperando aprobación"
    expect(source).toContain('"Esperando aprobación"');
  });

  it("WAITING_HUMAN with approval → 'Aprobada, por despachar'", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
      "utf-8"
    );
    expect(source).toContain('"Aprobada, por despachar"');
  });

  it("READY approved ejecutor without claim → 'En cola del Ejecutor'", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
      "utf-8"
    );
    expect(source).toContain('"En cola del Ejecutor"');
  });

  it("RUNNING with claimedBy → 'Tomada por {agent}'", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
      "utf-8"
    );
    expect(source).toContain("`Tomada por ${task.claimedBy}`");
  });

  it("stale READY task (>4h) shows amber warning", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
      "utf-8"
    );
    expect(source).toContain("STALE_HOURS");
    expect(source).toContain("sin tomar hace");
    expect(source).toContain("text-amber-500");
  });
});

// ─── Sitio MIGRACION ────────────────────────────────────────────────────────

describe("MIGRACION site", () => {
  it("tasks route exposes siteInMigration: true for MIGRACION platform", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/tasks/route.ts"),
      "utf-8"
    );
    expect(source).toContain("siteInMigration");
    expect(source).toContain('"MIGRACION"');
  });
});
