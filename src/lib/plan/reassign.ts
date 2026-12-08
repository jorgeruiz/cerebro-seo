/**
 * Servicio de reasignación de tareas (Ejecutor ↔ Felix).
 * Una sola función para UI (server action) y API (PATCH).
 */

import { prisma } from "@/lib/db";
import {
  createNotionTask,
  type NotionTaskResult,
} from "@/lib/cerebro-tareas-bridge";

export interface ReassignInput {
  taskId: string;
  newAssignee: "ejecutor" | "felix";
  changedBy: string;
}

export interface ReassignResult {
  ok: boolean;
  changed: boolean;
  error?: string;
  errorCode?: "TASK_NOT_FOUND" | "TASK_CLOSED" | "TASK_CLAIMED";
  notionCreated?: boolean;
}

const PLAN_URL_BASE =
  process.env.NEXTAUTH_URL ?? "https://seo.clicksociety.com.mx";

export async function reassignTask(input: ReassignInput): Promise<ReassignResult> {
  const { taskId, newAssignee, changedBy } = input;

  const task = await prisma.planTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      title: true,
      objective: true,
      status: true,
      assignee: true,
      approvedAt: true,
      approvedBy: true,
      claimedBy: true,
      claimExpiresAt: true,
      requiresApproval: true,
      waitingReason: true,
      notionTaskId: true,
      dispatchedAt: true,
      statusNote: true,
      actionType: true,
      category: true,
      targetUrl: true,
      targetKeyword: true,
      dataSource: true,
      agentSteps: true,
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
    return { ok: false, changed: false, error: "Tarea no encontrada", errorCode: "TASK_NOT_FOUND" };
  }

  // Idempotent
  const currentAssignee = task.assignee ?? "ejecutor";
  if (currentAssignee === newAssignee) {
    return { ok: true, changed: false };
  }

  // Block closed tasks
  if (task.status === "DONE" || task.status === "VOIDED") {
    return { ok: false, changed: false, error: "No se puede reasignar una tarea cerrada", errorCode: "TASK_CLOSED" };
  }

  // Block RUNNING tasks
  if (task.status === "RUNNING") {
    return { ok: false, changed: false, error: "No se puede reasignar una tarea en ejecución", errorCode: "TASK_CLOSED" };
  }

  // Block claimed tasks with active lease
  if (task.claimedBy && task.claimExpiresAt && task.claimExpiresAt > new Date()) {
    return {
      ok: false,
      changed: false,
      error: `Tarea tomada por "${task.claimedBy}" hasta ${task.claimExpiresAt.toISOString()}`,
      errorCode: "TASK_CLAIMED",
    };
  }

  const now = new Date();
  const updateData: Record<string, unknown> = {
    assignee: newAssignee,
    reassignedBy: changedBy,
    reassignedAt: now,
    previousAssignee: currentAssignee,
  };

  // If approved and moving to Ejecutor: ensure READY + dispatchedAt
  if (task.approvedAt && newAssignee === "ejecutor") {
    if (task.status === "WAITING_HUMAN" && (task.waitingReason === "approval" || !task.waitingReason)) {
      updateData.status = "READY";
      updateData.waitingReason = null;
      updateData.statusChangedBy = "reassign";
      updateData.statusChangedAt = now;
    }
    if (!task.dispatchedAt) {
      updateData.dispatchedAt = now;
    }
  }

  // If approved and moving to Felix: ensure Notion row
  let notionCreated = false;
  if (task.approvedAt && newAssignee === "felix" && !task.notionTaskId) {
    const notionResult = await createFelixNotionRow(task, task.plan);
    if (notionResult) {
      updateData.notionTaskId = notionResult.id;
      updateData.notionTaskUrl = notionResult.url;
      notionCreated = true;
    }
  }

  // If had Notion row and moving to Ejecutor: mark in statusNote (if empty)
  if (currentAssignee === "felix" && newAssignee === "ejecutor" && task.notionTaskId) {
    const monterreyTime = now.toLocaleString("es-MX", { timeZone: "America/Monterrey" });
    const mark = `Reasignada al Ejecutor (${changedBy}, ${monterreyTime})`;
    // Only set statusNote if it was empty — don't overwrite existing notes
    if (!task.statusNote) {
      updateData.statusNote = mark;
    }
  }

  await prisma.planTask.update({
    where: { id: taskId },
    data: updateData,
  });

  return { ok: true, changed: true, notionCreated };
}

// ─── Helpers ──────────────────────────────────────────────────────────────

async function createFelixNotionRow(
  task: {
    id: string;
    title: string;
    objective: string | null;
    actionType: string | null;
    category: string;
    targetUrl: string | null;
    targetKeyword: string | null;
    dataSource: string | null;
    agentSteps: unknown;
  },
  plan: {
    id: string;
    month: string;
    client: { name: string; cerebroClientId: string | null };
  }
): Promise<NotionTaskResult | null> {
  const steps = Array.isArray(task.agentSteps)
    ? (task.agentSteps as string[]).map((s, i) => `${i + 1}. ${s}`).join("\n")
    : "";

  const comentarios = [
    task.objective ?? "",
    task.targetUrl ? `URL objetivo: ${task.targetUrl}` : "",
    task.targetKeyword ? `Keyword: ${task.targetKeyword}` : "",
    task.dataSource ? `Fuente: ${task.dataSource}` : "",
    steps ? `\nPasos:\n${steps}` : "",
    `\nPlan: ${PLAN_URL_BASE}/clientes/${plan.id}/plan-mensual`,
    `Task ID: ${task.id}`,
  ]
    .filter(Boolean)
    .join("\n");

  const map: Record<string, string> = {
    create_blog: "Contenido",
    update_meta: "SEO Técnico",
    schema: "SEO Técnico",
    create_landing: "Contenido",
    keyword_research: "Investigación",
    update_content: "Contenido",
    technical: "SEO Técnico",
    backlinks: "Link Building",
  };
  const tipo = map[task.actionType ?? task.category] ?? "SEO";

  return createNotionTask({
    clienteNombre: plan.client.name,
    clienteId: plan.client.cerebroClientId ?? undefined,
    tarea: `[SEO ${plan.month}] ${plan.client.name}: ${task.title}`,
    responsable: "Félix",
    comentarios,
    servicio: ["seo"],
    tipo,
  });
}
