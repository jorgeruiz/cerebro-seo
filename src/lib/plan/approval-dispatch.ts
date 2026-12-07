/**
 * Servicio de despacho post-aprobación.
 *
 * Cuando Jorge o Felix aprueban un plan o tarea, este servicio:
 * 1. Activa el plan (PLANNING → ACTIVE) si aplica.
 * 2. Mueve tareas aprobadas de WAITING_HUMAN (approval) a READY.
 * 3. Enruta por responsable:
 *    - Ejecutor: queda en READY para la cola Agent API.
 *    - Felix: crea fila en Notion "Solicitudes y Tareas".
 */

import { prisma } from "@/lib/db";
import {
  createNotionTask,
  type NotionTaskResult,
} from "@/lib/cerebro-tareas-bridge";

export interface DispatchInput {
  planId: string;
  taskIds?: string[]; // si se omiten, despacha todas las del plan
  approvedBy: string; // slug del aprobador (cualquier usuario válido)
  source: "task" | "plan" | "batch";
}

export interface DispatchResult {
  planActivated: boolean;
  tasksMovedToReady: number;
  ejecutorTasks: number;
  felixTasks: number;
  felixNotionCreated: number;
  felixNotionFailed: number;
  waitingApproval: number;
  alreadyDispatched: number;
  errors: string[];
}

const PLAN_URL_BASE =
  process.env.NEXTAUTH_URL ?? "https://seo.clicksociety.com.mx";

/**
 * Despacha tareas aprobadas: activa plan, mueve a READY, enruta por responsable.
 * Diseñado para ser idempotente — llamar dos veces no duplica efectos.
 */
export async function dispatchApprovedTasks(
  input: DispatchInput
): Promise<DispatchResult> {
  const result: DispatchResult = {
    planActivated: false,
    tasksMovedToReady: 0,
    ejecutorTasks: 0,
    felixTasks: 0,
    felixNotionCreated: 0,
    felixNotionFailed: 0,
    waitingApproval: 0,
    alreadyDispatched: 0,
    errors: [],
  };

  // ── 1. Cargar plan con tareas ──
  const plan = await prisma.monthlyPlan.findUnique({
    where: { id: input.planId },
    select: {
      id: true,
      status: true,
      source: true,
      month: true,
      client: { select: { id: true, name: true, cerebroClientId: true } },
      tasks: {
        select: {
          id: true,
          title: true,
          objective: true,
          status: true,
          assignee: true,
          requiresApproval: true,
          approvedBy: true,
          approvedAt: true,
          waitingReason: true,
          actionType: true,
          category: true,
          targetUrl: true,
          targetKeyword: true,
          dataSource: true,
          agentSteps: true,
          notionTaskId: true,
          dispatchedAt: true,
          runs: { select: { id: true }, take: 1 },
        },
      },
    },
  });

  if (!plan) {
    result.errors.push("Plan no encontrado");
    return result;
  }

  // ── 2. Activar plan si está en PLANNING ──
  if (plan.status === "PLANNING") {
    // Para planes de agente no exigimos que todas las tareas tengan pasos
    await prisma.monthlyPlan.update({
      where: { id: plan.id },
      data: { status: "ACTIVE" },
    });
    result.planActivated = true;
  }

  // ── 3. Mover tareas aprobadas WAITING_HUMAN(approval) → READY ──
  const tasksToProcess = input.taskIds
    ? plan.tasks.filter((t) => input.taskIds!.includes(t.id))
    : plan.tasks;

  const now = new Date();

  for (const task of tasksToProcess) {
    // Solo mover WAITING_HUMAN con approval reason y sin TaskRun
    if (
      task.status === "WAITING_HUMAN" &&
      task.approvedAt &&
      task.requiresApproval &&
      (task.waitingReason === "approval" || task.waitingReason === null) &&
      task.runs.length === 0
    ) {
      await prisma.planTask.update({
        where: { id: task.id },
        data: {
          status: "READY",
          waitingReason: null,
          statusChangedBy: "dispatch",
          statusChangedAt: now,
          dispatchedAt: now,
        },
      });
      result.tasksMovedToReady++;
      // Update local reference for routing
      task.status = "READY";
    }

    // Marcar dispatchedAt si es READY y aprobada sin despacho previo
    if (
      task.status === "READY" &&
      task.approvedAt &&
      !task.dispatchedAt
    ) {
      await prisma.planTask.update({
        where: { id: task.id },
        data: { dispatchedAt: now },
      });
    } else if (task.status === "READY" && task.approvedAt && task.dispatchedAt) {
      result.alreadyDispatched++;
    }
  }

  // ── 4. Enrutar por responsable ──
  // Recargamos las tareas actualizadas para enrutamiento correcto
  const freshTasks = await prisma.planTask.findMany({
    where: {
      planId: plan.id,
      status: "READY",
      approvedAt: { not: null },
      ...(input.taskIds ? { id: { in: input.taskIds } } : {}),
    },
    select: {
      id: true,
      title: true,
      objective: true,
      assignee: true,
      actionType: true,
      category: true,
      targetUrl: true,
      targetKeyword: true,
      dataSource: true,
      agentSteps: true,
      notionTaskId: true,
    },
  });

  for (const task of freshTasks) {
    const assignee = task.assignee ?? "ejecutor";

    if (assignee === "ejecutor") {
      result.ejecutorTasks++;
      // Ejecutor: la tarea queda en READY para la cola Agent API. No encolamos.
    } else if (assignee === "felix") {
      result.felixTasks++;

      // Felix: crear fila en Notion si no existe
      if (!task.notionTaskId) {
        const notionResult = await createFelixNotionTask(
          task,
          plan.client.name,
          plan.client.cerebroClientId ?? undefined,
          plan.month,
          plan.id
        );

        if (notionResult) {
          await prisma.planTask.update({
            where: { id: task.id },
            data: {
              notionTaskId: notionResult.id,
              notionTaskUrl: notionResult.url,
            },
          });
          result.felixNotionCreated++;
        } else {
          result.felixNotionFailed++;
          result.errors.push(
            `No se pudo crear fila Notion para "${task.title}"`
          );
        }
      }
    }
  }

  // Contar las que siguen esperando aprobación
  result.waitingApproval = plan.tasks.filter(
    (t) => !t.approvedAt && t.status !== "DONE" && t.status !== "VOIDED"
  ).length;

  return result;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function createFelixNotionTask(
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
  clientName: string,
  cerebroClientId: string | undefined,
  month: string,
  planId: string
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
    `\nPlan: ${PLAN_URL_BASE}/clientes/${planId}/plan-mensual`,
    `Task ID: ${task.id}`,
  ]
    .filter(Boolean)
    .join("\n");

  const tipo = mapActionTypeToNotionTipo(task.actionType ?? task.category);

  return createNotionTask({
    clienteNombre: clientName,
    clienteId: cerebroClientId,
    tarea: `[SEO ${month}] ${clientName}: ${task.title}`,
    responsable: "Félix",
    comentarios,
    servicio: ["seo"],
    tipo,
  });
}

function mapActionTypeToNotionTipo(actionType: string): string {
  const map: Record<string, string> = {
    create_blog: "Contenido",
    update_meta: "SEO Técnico",
    schema: "SEO Técnico",
    create_landing: "Contenido",
    keyword_research: "Investigación",
    update_content: "Contenido",
    technical: "SEO Técnico",
    backlinks: "Link Building",
    image_optimization: "SEO Técnico",
  };
  return map[actionType] ?? "SEO";
}
