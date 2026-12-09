export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

/**
 * GET /api/agent/v1/tasks
 *
 * Cola del Ejecutor: devuelve acciones aprobadas listas para ejecutar.
 * Query params: status=ready, assignee=ejecutor|felix, clientId?, planId?, limit?
 */
async function handler(req: NextRequest) {
  const url = req.nextUrl;
  const statusFilter = url.searchParams.get("status") ?? "ready";
  const assigneeFilter = url.searchParams.get("assignee") ?? "ejecutor";
  const clientId = url.searchParams.get("clientId");
  const planId = url.searchParams.get("planId");
  const approvalFilter = url.searchParams.get("approval"); // approved|pending|rejected
  const limit = Math.min(Number(url.searchParams.get("limit") ?? "50"), 200);

  // Map external status to DB status
  const dbStatusMap: Record<string, string[]> = {
    ready: ["READY"],
    pending: ["READY", "PLANNING"],
  };
  const dbStatuses = dbStatusMap[statusFilter];
  if (!dbStatuses) {
    return NextResponse.json(
      { error: `Invalid status filter: ${statusFilter}. Use "ready" or "pending".` },
      { status: 400 }
    );
  }

  const tasks = await prisma.planTask.findMany({
    where: {
      status: { in: dbStatuses as ("READY" | "PLANNING")[] },
      approvedAt: { not: null },
      ...(assigneeFilter === "ejecutor"
        ? { OR: [{ assignee: null }, { assignee: "ejecutor" }] }
        : { assignee: assigneeFilter }),
      ...(approvalFilter ? { changeApprovalStatus: approvalFilter } : {}),
      plan: {
        status: { in: ["ACTIVE", "IN_REVIEW"] },
        ...(clientId ? { clientId } : {}),
        ...(planId ? { id: planId } : {}),
      },
    },
    orderBy: [{ priority: "asc" }, { approvedAt: "asc" }],
    take: limit,
    select: {
      id: true,
      planId: true,
      title: true,
      objective: true,
      actionType: true,
      category: true,
      priority: true,
      targetUrl: true,
      targetKeyword: true,
      agentSteps: true,
      dataSource: true,
      assignee: true,
      notionTaskId: true,
      notionTaskUrl: true,
      approvalClass: true,
      changeApprovalStatus: true,
      approvedBy: true,
      approvedAt: true,
      claimedBy: true,
      claimedAt: true,
      claimExpiresAt: true,
      attempts: true,
      plan: {
        select: {
          clientId: true,
          month: true,
          client: { select: { name: true } },
        },
      },
      site: {
        select: {
          platform: true,
          framework: true,
        },
      },
    },
  });

  const items = tasks.map((t) => ({
    id: t.id,
    planId: t.planId,
    clientId: t.plan.clientId,
    clientName: t.plan.client.name,
    month: t.plan.month,
    title: t.title,
    description: t.objective || null,
    type: t.actionType ?? t.category,
    category: t.category,
    priority: t.priority,
    targetUrl: t.targetUrl,
    targetKeyword: t.targetKeyword,
    steps: t.agentSteps ?? null,
    dataSource: t.dataSource,
    assignee: t.assignee ?? "ejecutor",
    platform: t.site.platform ?? null,
    framework: t.site.framework ?? null,
    siteInMigration: t.site.platform === "MIGRACION",
    notionTaskId: t.notionTaskId,
    notionTaskUrl: t.notionTaskUrl,
    approvalClass: t.approvalClass ?? "approval",
    changeApprovalStatus: t.changeApprovalStatus ?? "none",
    approvedBy: t.approvedBy,
    approvedAt: t.approvedAt?.toISOString() ?? null,
    claimedBy: t.claimedBy,
    claimedAt: t.claimedAt?.toISOString() ?? null,
    claimExpiresAt: t.claimExpiresAt?.toISOString() ?? null,
    attempts: t.attempts,
  }));

  return NextResponse.json({ tasks: items, count: items.length });
}

export const GET = withAgentAuth(handler);
