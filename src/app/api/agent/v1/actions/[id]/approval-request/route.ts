export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { createNotionTask } from "@/lib/cerebro-tareas-bridge";

const schema = z.object({
  changeIds: z.array(z.string().max(200)).max(20).optional(),
  prUrl: z.string().url().max(500).optional(),
  previewUrl: z.string().url().max(500).optional(),
  before: z.string().max(10000).optional(),
  after: z.string().max(10000).optional(),
  summary: z.string().max(5000).optional(),
}).strict();

async function handler(
  req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const taskId = params.id;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { changeIds, prUrl, previewUrl, before, after, summary } = parsed.data;

  const task = await prisma.planTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      title: true,
      status: true,
      actionType: true,
      approvedAt: true,
      approvalClass: true,
      changeApprovalNotionId: true,
      changeApprovalStatus: true,
      targetUrl: true,
      plan: {
        select: {
          id: true,
          month: true,
          client: { select: { name: true, cerebroClientId: true } },
        },
      },
    },
  });

  if (!task) {
    return NextResponse.json({ error: "Action not found" }, { status: 404 });
  }

  if (!task.approvedAt) {
    return NextResponse.json(
      { error: "NOT_APPROVED", message: "Action must be approved in the plan first" },
      { status: 409 }
    );
  }

  if (task.status === "DONE" || task.status === "VOIDED") {
    return NextResponse.json(
      { error: "TASK_CLOSED", message: "Cannot request approval for a closed action" },
      { status: 409 }
    );
  }

  // Only for approval class
  if (task.approvalClass === "simple") {
    return NextResponse.json(
      { error: "NOT_REQUIRED", message: "Simple actions don't need change approval" },
      { status: 409 }
    );
  }

  // Idempotent: if already has Notion row, update proposedChange but don't create another
  if (task.changeApprovalNotionId) {
    await prisma.planTask.update({
      where: { id: taskId },
      data: {
        proposedChange: { before, after, previewUrl, prUrl, changeIds, notes: summary },
      },
    });

    return NextResponse.json({
      id: taskId,
      changeApprovalStatus: task.changeApprovalStatus,
      notionId: task.changeApprovalNotionId,
      updated: true,
      created: false,
    });
  }

  // Build Notion task content
  const textParts = [
    `Acción: ${task.actionType ?? "general"} · Plan ${task.plan.month}`,
    task.targetUrl ? `URL: ${task.targetUrl}` : "",
    before ? `Antes: ${before.slice(0, 500)}` : "",
    after ? `Después: ${after.slice(0, 500)}` : "",
    previewUrl ? `Preview: ${previewUrl}` : "",
    prUrl ? `PR: ${prUrl}` : "",
    changeIds?.length ? `Cambios WP: ${changeIds.join(", ")}` : "",
    `Task ID: ${taskId}`,
    "",
    "Cómo aprobar: mueve Status a 'Aprobado'. 'No aplica' = rechazado.",
  ].filter(Boolean).join("\n");

  const notionResult = await createNotionTask({
    clienteNombre: task.plan.client.name,
    clienteId: task.plan.client.cerebroClientId ?? undefined,
    tarea: `[Aprobar] ${task.title}`,
    responsable: "Félix",
    comentarios: textParts,
    servicio: ["seo"],
    tipo: "SEO",
    notionStatus: "Por Aprobar",
  });

  if (notionResult) {
    await prisma.planTask.update({
      where: { id: taskId },
      data: {
        changeApprovalNotionId: notionResult.id,
        changeApprovalNotionUrl: notionResult.url,
        changeApprovalStatus: "pending",
        changeApprovalChangeIds: changeIds ?? [],
        proposedChange: { before, after, previewUrl, prUrl, changeIds, notes: summary },
      },
    });

    return NextResponse.json({
      id: taskId,
      changeApprovalStatus: "pending",
      notionId: notionResult.id,
      notionUrl: notionResult.url,
      created: true,
      updated: false,
    }, { status: 201 });
  }

  return NextResponse.json(
    { error: "NOTION_FAILED", message: "Could not create approval row in Notion" },
    { status: 502 }
  );
}

export const POST = withAgentAuth(handler);
