/**
 * Tests for reassignment, PATCH strict, POST to active plans,
 * default assignee, and Notion link backfill.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();

// ─── 1. Reassign service ────────────────────────────────────────────────────

describe("reassign.ts — service", () => {
  const source = readFileSync(join(ROOT, "src/lib/plan/reassign.ts"), "utf-8");

  it("exports reassignTask function", () => {
    expect(source).toContain("export async function reassignTask");
  });

  it("is idempotent — returns changed:false if same assignee", () => {
    expect(source).toContain("changed: false");
    expect(source).toContain("currentAssignee === newAssignee");
  });

  it("blocks DONE, VOIDED, and RUNNING tasks", () => {
    expect(source).toContain("TASK_CLOSED");
    expect(source).toContain('"DONE"');
    expect(source).toContain('"VOIDED"');
    expect(source).toContain('"RUNNING"');
  });

  it("blocks tasks with active claim", () => {
    expect(source).toContain("TASK_CLAIMED");
    expect(source).toContain("claimExpiresAt");
  });

  it("preserves approval — never sets approvedBy/approvedAt in updateData", () => {
    // The updateData object never assigns approvedBy or approvedAt
    const updateSection = source.slice(source.indexOf("const updateData"));
    expect(updateSection).not.toContain("approvedBy:");
    expect(updateSection).not.toContain("approvedAt:");
  });

  it("sets dispatchedAt when moving to Ejecutor", () => {
    expect(source).toContain("updateData.dispatchedAt = now");
  });

  it("creates Notion row when moving to Felix without notionTaskId", () => {
    expect(source).toContain("createFelixNotionRow");
    expect(source).toContain("!task.notionTaskId");
  });

  it("records reassignment metadata", () => {
    expect(source).toContain("reassignedBy");
    expect(source).toContain("reassignedAt");
    expect(source).toContain("previousAssignee");
  });

  it("marks statusNote when moving from Felix to Ejecutor with existing Notion row", () => {
    expect(source).toContain("Reasignada al Ejecutor");
    expect(source).toContain("America/Monterrey");
  });
});

// ─── 2. PATCH /actions/{id} — strict, assignee, optional status ──────────

describe("PATCH /actions/{id} — updated schema", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/actions/[id]/route.ts"),
    "utf-8"
  );

  it("uses .strict() on patchSchema", () => {
    expect(source).toContain(".strict()");
  });

  it("status is optional", () => {
    expect(source).toContain("status: z.enum(");
    expect(source).toContain(").optional()");
  });

  it("supports assignee field", () => {
    expect(source).toContain('assignee: z.enum(["ejecutor", "felix"]).optional()');
  });

  it("returns unrecognized field names on unknown keys", () => {
    expect(source).toContain("unrecognized_keys");
    expect(source).toContain("unknownFields");
  });

  it("does not wipe statusNote when note is not provided", () => {
    expect(source).toContain("note !== undefined");
  });

  it("calls reassignTask when assignee is provided", () => {
    expect(source).toContain("reassignTask");
  });

  it("response includes assignee, reassignedBy, notionTaskUrl", () => {
    expect(source).toContain("assignee:");
    expect(source).toContain("reassignedBy:");
    expect(source).toContain("notionTaskUrl:");
  });
});

// ─── 3. POST actions to ACTIVE plans ────────────────────────────────────────

describe("POST /plans/{planId}/actions — active plan support", () => {
  const source = readFileSync(
    join(ROOT, "src/app/api/agent/v1/plans/[planId]/actions/route.ts"),
    "utf-8"
  );

  it("allows PLANNING and ACTIVE plans", () => {
    expect(source).toContain('"PLANNING"');
    expect(source).toContain('"ACTIVE"');
    expect(source).not.toContain("Can only add actions to draft plans");
  });

  it("rejects IN_REVIEW, PUBLISHED, ARCHIVED", () => {
    expect(source).toContain('plan.status !== "PLANNING" && plan.status !== "ACTIVE"');
  });

  it("forces WAITING_HUMAN for actions in active plan", () => {
    expect(source).toContain("isActivePlan ? true : action.requiresApproval");
  });

  it("notifies Felix about new actions in active plan", () => {
    expect(source).toContain("notifyTeam");
    expect(source).toContain("acciones nuevas en plan aprobado");
  });

  it("includes pendingApproval flag in response", () => {
    expect(source).toContain("pendingApproval");
  });
});

// ─── 4. Default assignee by type (WordPress) ───────────────────────────────

describe("default-assignee.ts", () => {
  const source = readFileSync(
    join(ROOT, "src/lib/plan/default-assignee.ts"),
    "utf-8"
  );

  it("maps refresh_content to ejecutor", () => {
    expect(source).toContain('refresh_content: "ejecutor"');
  });

  it("maps setup_gbp to felix", () => {
    expect(source).toContain('setup_gbp: "felix"');
  });

  it("maps create_blog to ejecutor", () => {
    expect(source).toContain('create_blog: "ejecutor"');
  });

  it("maps link_building to felix", () => {
    expect(source).toContain('link_building: "felix"');
  });

  it("only applies to WORDPRESS platform", () => {
    expect(source).toContain('"WORDPRESS"');
  });

  it("falls back to felix for unknown types with warning", () => {
    expect(source).toContain('assignee: "felix"');
    expect(source).toContain("no está en el mapa");
  });

  it("POST actions route uses resolveDefaultAssignee", () => {
    const actionsSource = readFileSync(
      join(ROOT, "src/app/api/agent/v1/plans/[planId]/actions/route.ts"),
      "utf-8"
    );
    expect(actionsSource).toContain("resolveDefaultAssignee");
  });

  it("POST actions route collects warnings when analyst contradicts map", () => {
    const actionsSource = readFileSync(
      join(ROOT, "src/app/api/agent/v1/plans/[planId]/actions/route.ts"),
      "utf-8"
    );
    expect(actionsSource).toContain("warnings");
    expect(actionsSource).toContain("mapa sugiere");
  });
});

// ─── 5. Notion link exposure ────────────────────────────────────────────────

describe("Notion links — API exposure", () => {
  it("GET /tasks includes notionTaskId and notionTaskUrl", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/tasks/route.ts"),
      "utf-8"
    );
    expect(source).toContain("notionTaskId");
    expect(source).toContain("notionTaskUrl");
  });

  it("GET /plans/{planId} includes notionTaskId and notionTaskUrl in actions", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent/v1/plans/[planId]/route.ts"),
      "utf-8"
    );
    expect(source).toContain("notionTaskId");
    expect(source).toContain("notionTaskUrl");
  });

  it("backfill endpoint exists", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/admin/backfill-notion-links/route.ts"),
      "utf-8"
    );
    expect(source).toContain("ADMIN_SECRET");
    expect(source).toContain("dryRun");
    expect(source).toContain("Task ID:");
    expect(source).toContain("linked");
    expect(source).toContain("ambiguous");
  });

  it("backfill never creates rows", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/admin/backfill-notion-links/route.ts"),
      "utf-8"
    );
    expect(source).not.toContain("createNotionTask");
  });
});

// ─── 6. UI ──────────────────────────────────────────────────────────────────

describe("AgentPlanView — reassign UI", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentPlanView.tsx"),
    "utf-8"
  );

  it("has reassign button in ActionRow header", () => {
    expect(source).toContain("onReassignTask");
    expect(source).toContain("ArrowRightLeft");
    expect(source).toContain("→ Ejecutor");
    expect(source).toContain("→ Felix");
  });

  it("disables reassign for closed/running/claimed tasks", () => {
    expect(source).toContain("canReassign");
    expect(source).toContain("!isClosed");
    expect(source).toContain("!hasClaim");
  });

  it("shows reassignment indicator", () => {
    expect(source).toContain("reassignedBy");
    expect(source).toContain("previousAssignee");
  });

  it("asks for confirmation before reassigning", () => {
    expect(source).toContain("confirm(");
    expect(source).toContain("Se conserva la aprobación");
  });
});

describe("PlanMensualPanel — reassign integration", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/PlanMensualPanel.tsx"),
    "utf-8"
  );

  it("imports actionReassignTask", () => {
    expect(source).toContain("actionReassignTask");
  });

  it("passes onReassignTask to AgentPlanView", () => {
    expect(source).toContain("onReassignTask={handleReassignTask}");
  });
});

// ─── 7. Schema migration ────────────────────────────────────────────────────

describe("Schema — reassignment fields", () => {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf-8");

  it("has reassignedBy field", () => {
    expect(schema).toContain("reassignedBy");
  });

  it("has reassignedAt field", () => {
    expect(schema).toContain("reassignedAt");
  });

  it("has previousAssignee field", () => {
    expect(schema).toContain("previousAssignee");
  });
});

// ─── 8. PlanTaskFullView fields ─────────────────────────────────────────────

describe("PlanTaskFullView — new fields", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
    "utf-8"
  );

  it("includes reassignedBy, reassignedAt, previousAssignee", () => {
    expect(source).toContain("reassignedBy: string | null");
    expect(source).toContain("reassignedAt: string | null");
    expect(source).toContain("previousAssignee: string | null");
  });

  it("maps reassignment fields in getPlanData", () => {
    expect(source).toContain("reassignedBy: t.reassignedBy");
    expect(source).toContain("reassignedAt: t.reassignedAt");
    expect(source).toContain("previousAssignee: t.previousAssignee");
  });
});

// ─── 9. actionReassignTask server action ────────────────────────────────────

describe("actionReassignTask", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/actions.ts"),
    "utf-8"
  );

  it("exists and uses requireStaff", () => {
    expect(source).toContain("async function actionReassignTask");
    const section = source.slice(
      source.indexOf("async function actionReassignTask"),
      source.indexOf("async function actionApproveBatch")
    );
    expect(section).toContain("requireStaff()");
    expect(section).toContain("reassignTask");
  });
});
