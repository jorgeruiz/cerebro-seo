export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { ACTION_TYPES } from "@/lib/plan/task-catalog";
import { resolveDefaultAssignee } from "@/lib/plan/default-assignee";
import { resolveApprovalClass } from "@/lib/plan/approval-policy";
import { notifyTeam } from "@/lib/notify";

const proposedSchema = z.object({
  before: z.string().max(10000).optional(),
  after: z.string().max(10000).optional(),
  proposedText: z.string().max(10000).optional(),
  previewUrl: z.string().max(500).optional(),
}).optional();

const actionSchema = z.object({
  type: z.string().min(1),
  title: z.string().min(1).max(500),
  description: z.string().max(10000).optional(),
  url: z.string().max(500).optional(),
  targetKeyword: z.string().max(200).optional(),
  priority: z.number().int().min(1).max(10).default(5),
  category: z.enum(["technical", "content", "setup"]).default("technical"),
  mode: z.enum(["AI", "HYBRID", "HUMAN"]).default("HYBRID"),
  assignee: z.enum(["ejecutor", "felix"]).optional(),
  requiresApproval: z.boolean().default(false),
  approvalClass: z.enum(["simple", "approval"]).optional(),
  dataSource: z.string().max(2000).optional(),
  steps: z.array(z.string().max(1000)).max(20).optional(),
  proposed: proposedSchema,
});

const batchSchema = z.array(actionSchema).min(1).max(50);

const CATEGORY_TO_KIND: Record<string, string> = {
  technical: "CODE",
  content: "CONTENT",
  setup: "SETUP",
};

async function handlePost(
  req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const planId = params.planId;

  const plan = await prisma.monthlyPlan.findUnique({
    where: { id: planId },
    select: {
      id: true,
      status: true,
      clientId: true,
      approvedAt: true,
      month: true,
      client: {
        select: {
          name: true,
          sites: { select: { id: true, platform: true }, take: 1 },
        },
      },
      _count: { select: { tasks: true } },
    },
  });
  if (!plan) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  }

  // Allow PLANNING and ACTIVE; reject others
  if (plan.status !== "PLANNING" && plan.status !== "ACTIVE") {
    return NextResponse.json(
      { error: `Cannot add actions to plan in status "${plan.status}"`, planStatus: plan.status },
      { status: 409 }
    );
  }

  const isActivePlan = plan.status === "ACTIVE";
  const siteId = plan.client.sites[0]?.id;
  if (!siteId) {
    return NextResponse.json({ error: "Client has no site configured" }, { status: 422 });
  }

  const sitePlatform = plan.client.sites[0]?.platform ?? null;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const validTypes = new Set<string>(ACTION_TYPES);
  const errors: Array<{ index: number; type: string; error: string }> = [];
  const validActions: Array<z.infer<typeof actionSchema> & { index: number }> = [];

  for (let i = 0; i < parsed.data.length; i++) {
    const action = parsed.data[i];
    if (!validTypes.has(action.type)) {
      errors.push({
        index: i,
        type: action.type,
        error: `Unknown action type "${action.type}". Valid types: ${ACTION_TYPES.join(", ")}`,
      });
    } else {
      validActions.push({ ...action, index: i });
    }
  }

  if (errors.length > 0) {
    return NextResponse.json(
      { error: "Invalid action types in batch", invalidActions: errors },
      { status: 400 }
    );
  }

  // Resolve assignees and collect warnings
  const warnings: string[] = [];
  const resolvedActions = validActions.map((action) => {
    const analystSentAssignee = action.assignee; // undefined if not sent

    if (!analystSentAssignee) {
      // Not sent — use default map
      const resolved = resolveDefaultAssignee(action.type, sitePlatform);
      if (resolved.warning) warnings.push(resolved.warning);
      return { ...action, assignee: resolved.assignee };
    }

    // Analyst sent explicit assignee — check against map for WP
    if (sitePlatform === "WORDPRESS") {
      const mapped = resolveDefaultAssignee(action.type, sitePlatform);
      if (mapped.fromMap && mapped.assignee !== analystSentAssignee) {
        warnings.push(
          `Acción "${action.title}" (${action.type}): analista asignó "${analystSentAssignee}", mapa sugiere "${mapped.assignee}"`
        );
      }
    }

    return { ...action, assignee: analystSentAssignee };
  });

  if (warnings.length > 0) {
    for (const w of warnings) console.warn(`[actions-post] ${w}`);
  }

  const startOrder = plan._count.tasks;
  const created = await prisma.$transaction(
    resolvedActions.map((action, i) => {
      // In ACTIVE plan: new actions require approval, regardless of requiresApproval flag
      const needsApproval = isActivePlan ? true : action.requiresApproval;

      // Resolve approval class
      let resolved = resolveApprovalClass(action.type, action.proposed);
      // Analyst can't downgrade approval → simple
      if (action.approvalClass === "simple" && resolved.approvalClass === "approval") {
        warnings.push(`Acción "${action.title}": analista pidió simple, pero tipo "${action.type}" requiere approval`);
      } else if (action.approvalClass === "simple" && resolved.approvalClass === "simple") {
        // OK, analyst confirmed
      } else if (action.approvalClass === "approval") {
        resolved = { approvalClass: "approval", reason: "Analista forzó approval" };
      }

      // Validate proposed payload size (max 20KB)
      const proposedJson = action.proposed ? JSON.stringify(action.proposed) : null;
      if (proposedJson && proposedJson.length > 20480) {
        warnings.push(`Acción "${action.title}": proposed excede 20KB, truncado`);
      }

      return prisma.planTask.create({
        data: {
          planId,
          siteId,
          order: startOrder + i,
          title: action.title,
          objective: action.description ?? "",
          prompt: "",
          mode: action.mode,
          kind: CATEGORY_TO_KIND[action.category] as "CODE" | "CONTENT" | "SETUP",
          priority: action.priority,
          category: action.category,
          actionType: action.type,
          targetKeyword: action.targetKeyword ?? null,
          targetUrl: action.url ?? null,
          status: needsApproval ? "WAITING_HUMAN" : "READY",
          waitingReason: needsApproval ? "approval" : null,
          assignee: action.assignee ?? "ejecutor",
          requiresApproval: needsApproval,
          dataSource: action.dataSource ?? null,
          agentSteps: action.steps ?? undefined,
          approvalClass: resolved.approvalClass,
          approvalReason: resolved.reason,
          proposedChange: action.proposed ?? undefined,
        },
        select: {
          id: true,
          title: true,
          actionType: true,
          status: true,
          assignee: true,
          priority: true,
          order: true,
        },
      });
    })
  );

  // Notify Felix about new actions in active plan
  if (isActivePlan && created.length > 0) {
    const titles = created.map((t) => `- ${t.title}`).join("\n");
    notifyTeam({
      to: "felix",
      title: `${created.length} acciones nuevas en plan aprobado`,
      body: `${plan.client.name} (${plan.month}):\n${titles}\n\nRequieren aprobación.`,
      url: `${process.env.NEXTAUTH_URL ?? ""}/clientes/${plan.clientId}/plan-mensual`,
      dedupeKey: `new-actions:${planId}:${new Date().toISOString().slice(0, 13)}`,
    }).catch(() => {}); // best effort
  }

  const STATUS_REVERSE: Record<string, string> = {
    READY: "pending",
    WAITING_HUMAN: "waiting_approval",
  };

  return NextResponse.json({
    created: created.map((t) => ({
      id: t.id,
      title: t.title,
      type: t.actionType,
      status: STATUS_REVERSE[t.status] ?? t.status.toLowerCase(),
      assignee: t.assignee,
      priority: t.priority,
      order: t.order,
      pendingApproval: isActivePlan,
    })),
    count: created.length,
    ...(warnings.length > 0 ? { warnings } : {}),
  }, { status: 201 });
}

export const POST = withAgentAuth(handlePost);
