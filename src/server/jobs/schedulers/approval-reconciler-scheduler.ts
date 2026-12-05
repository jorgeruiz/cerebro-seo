/**
 * Reconciliador de aprobaciones: corre cada 15 minutos.
 *
 * Detecta y corrige:
 * 1. Acciones aprobadas stuck en WAITING_HUMAN(approval) → READY
 * 2. Planes aprobados en PLANNING → ACTIVE
 * 3. Acciones de Felix sin fila Notion → reintenta
 * 4. Acciones del Ejecutor aprobadas sin claim → aviso
 * 5. Claims vencidos → libera
 * 6. Acciones FAILED/WAITING_HUMAN sin aviso → notifica
 *
 * dryRun = true por defecto en primer despliegue.
 */

import { Queue, Worker } from "bullmq";
import { redisBullMQ } from "@/lib/redis-connection";
import { prisma } from "@/lib/db";
import { notifyTeam } from "@/lib/notify";
import { createNotionTask } from "@/lib/cerebro-tareas-bridge";

const QUEUE_NAME = "approval-reconciler";
const DRY_RUN = process.env.APPROVAL_RECONCILER_DRY_RUN !== "false"; // default true
const STALE_HOURS = Number(process.env.APPROVAL_STALE_HOURS ?? "4");
const MAX_ATTEMPTS = Number(process.env.MAX_TASK_ATTEMPTS ?? "2");
const PLAN_URL_BASE = process.env.NEXTAUTH_URL ?? "https://seo.clicksociety.com.mx";

const queue = new Queue(QUEUE_NAME, {
  connection: redisBullMQ,
  defaultJobOptions: {
    removeOnComplete: { count: 10 },
    removeOnFail: { count: 20 },
  },
});

interface ReconcileResult {
  dryRun: boolean;
  tasksMovedToReady: number;
  plansActivated: number;
  felixNotionRetried: number;
  staleWarnings: number;
  expiredClaims: number;
  failureNotifications: number;
}

async function reconcile(): Promise<ReconcileResult> {
  const result: ReconcileResult = {
    dryRun: DRY_RUN,
    tasksMovedToReady: 0,
    plansActivated: 0,
    felixNotionRetried: 0,
    staleWarnings: 0,
    expiredClaims: 0,
    failureNotifications: 0,
  };

  const now = new Date();

  // ── 1. WAITING_HUMAN(approval) with approvedAt → READY ──
  const stuckApproved = await prisma.planTask.findMany({
    where: {
      status: "WAITING_HUMAN",
      requiresApproval: true,
      approvedAt: { not: null },
      OR: [
        { waitingReason: "approval" },
        { waitingReason: null },
      ],
      runs: { none: {} },
    },
    select: { id: true, title: true },
  });

  for (const task of stuckApproved) {
    if (!DRY_RUN) {
      await prisma.planTask.update({
        where: { id: task.id },
        data: {
          status: "READY",
          waitingReason: null,
          statusChangedBy: "reconciler",
          statusChangedAt: now,
          dispatchedAt: now,
        },
      });
    }
    result.tasksMovedToReady++;
  }

  // ── 2. Plans approved in PLANNING → ACTIVE ──
  const stuckPlans = await prisma.monthlyPlan.findMany({
    where: {
      status: "PLANNING",
      approvedAt: { not: null },
    },
    select: { id: true },
  });

  for (const plan of stuckPlans) {
    if (!DRY_RUN) {
      await prisma.monthlyPlan.update({
        where: { id: plan.id },
        data: { status: "ACTIVE" },
      });
    }
    result.plansActivated++;
  }

  // ── 3. Felix tasks without Notion row ──
  const felixWithoutNotion = await prisma.planTask.findMany({
    where: {
      status: "READY",
      assignee: "felix",
      approvedAt: { not: null, lt: new Date(now.getTime() - 30 * 60 * 1000) },
      notionTaskId: null,
    },
    select: {
      id: true,
      title: true,
      objective: true,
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
    take: 10, // max per cycle
  });

  if (!DRY_RUN) {
    for (const task of felixWithoutNotion) {
      const steps = Array.isArray(task.agentSteps)
        ? (task.agentSteps as string[]).map((s, i) => `${i + 1}. ${s}`).join("\n")
        : "";

      const comentarios = [
        task.objective ?? "",
        task.targetUrl ? `URL: ${task.targetUrl}` : "",
        steps ? `\nPasos:\n${steps}` : "",
        `\nTask ID: ${task.id}`,
      ].filter(Boolean).join("\n");

      const notionResult = await createNotionTask({
        clienteNombre: task.plan.client.name,
        clienteId: task.plan.client.cerebroClientId ?? undefined,
        tarea: `[SEO ${task.plan.month}] ${task.plan.client.name}: ${task.title}`,
        responsable: "Félix",
        comentarios,
        servicio: ["seo"],
        tipo: "SEO",
      });

      if (notionResult) {
        await prisma.planTask.update({
          where: { id: task.id },
          data: {
            notionTaskId: notionResult.id,
            notionTaskUrl: notionResult.url,
          },
        });
      }
      result.felixNotionRetried++;
    }
  } else {
    result.felixNotionRetried = felixWithoutNotion.length;
  }

  // ── 4. Stale executor tasks (approved, READY, no claim) ──
  const staleThreshold = new Date(now.getTime() - STALE_HOURS * 60 * 60 * 1000);
  const staleTasks = await prisma.planTask.findMany({
    where: {
      status: "READY",
      OR: [{ assignee: null }, { assignee: "ejecutor" }],
      approvedAt: { not: null, lt: staleThreshold },
      claimedBy: null,
      lastNotifiedAt: null,
    },
    select: {
      id: true,
      title: true,
      plan: { select: { client: { select: { name: true } } } },
    },
    take: 20,
  });

  if (staleTasks.length > 0) {
    const lines = staleTasks.map(
      (t) => `- ${t.plan.client.name}: "${t.title}"`
    );

    if (!DRY_RUN) {
      await notifyTeam({
        to: "felix",
        title: `${staleTasks.length} acciones aprobadas sin tomar`,
        body: `Acciones aprobadas hace >${STALE_HOURS}h sin claim del Ejecutor:\n${lines.join("\n")}`,
        url: `${PLAN_URL_BASE}/clientes`,
        dedupeKey: `stale-tasks:${now.toISOString().slice(0, 13)}`, // one per hour
      });

      // Mark as notified
      await prisma.planTask.updateMany({
        where: { id: { in: staleTasks.map((t) => t.id) } },
        data: { lastNotifiedAt: now },
      });
    }
    result.staleWarnings = staleTasks.length;
  }

  // ── 5. Expired claims ──
  const expiredClaims = await prisma.planTask.findMany({
    where: {
      status: "RUNNING",
      claimExpiresAt: { lt: now },
      claimedBy: { not: null },
    },
    select: { id: true, attempts: true, title: true },
  });

  for (const task of expiredClaims) {
    const newAttempts = task.attempts + 1;
    if (!DRY_RUN) {
      if (newAttempts >= MAX_ATTEMPTS) {
        await prisma.planTask.update({
          where: { id: task.id },
          data: {
            status: "FAILED",
            claimedBy: null,
            claimedAt: null,
            claimExpiresAt: null,
            attempts: newAttempts,
            failureReason: "Claim expired after max attempts",
            statusChangedBy: "reconciler",
            statusChangedAt: now,
          },
        });
      } else {
        await prisma.planTask.update({
          where: { id: task.id },
          data: {
            status: "READY",
            claimedBy: null,
            claimedAt: null,
            claimExpiresAt: null,
            attempts: newAttempts,
            statusChangedBy: "reconciler",
            statusChangedAt: now,
          },
        });
      }
    }
    result.expiredClaims++;
  }

  // ── 6. FAILED / WAITING_HUMAN without notification ──
  const unnotified = await prisma.planTask.findMany({
    where: {
      status: { in: ["FAILED", "WAITING_HUMAN"] },
      lastNotifiedAt: null,
      failureReason: { not: null },
    },
    select: {
      id: true,
      title: true,
      status: true,
      failureReason: true,
      plan: { select: { client: { select: { name: true } } } },
    },
    take: 20,
  });

  if (unnotified.length > 0 && !DRY_RUN) {
    const lines = unnotified.map(
      (t) => `- [${t.status}] ${t.plan.client.name}: "${t.title}" — ${t.failureReason}`
    );

    await notifyTeam({
      to: ["felix", "jorge"],
      title: `${unnotified.length} acciones requieren atención`,
      body: lines.join("\n"),
      url: `${PLAN_URL_BASE}/clientes`,
      dedupeKey: `unnotified-tasks:${now.toISOString().slice(0, 13)}`,
    });

    await prisma.planTask.updateMany({
      where: { id: { in: unnotified.map((t) => t.id) } },
      data: { lastNotifiedAt: now },
    });
  }
  result.failureNotifications = unnotified.length;

  return result;
}

const worker = new Worker(
  QUEUE_NAME,
  async () => {
    const result = await reconcile();
    const changes = result.tasksMovedToReady + result.plansActivated +
      result.expiredClaims + result.felixNotionRetried;

    if (changes > 0 || result.staleWarnings > 0 || result.failureNotifications > 0) {
      console.log(
        `[approval-reconciler] ${DRY_RUN ? "(DRY RUN) " : ""}` +
        `ready:${result.tasksMovedToReady} plans:${result.plansActivated} ` +
        `felix:${result.felixNotionRetried} stale:${result.staleWarnings} ` +
        `expired:${result.expiredClaims} notify:${result.failureNotifications}`
      );
    }
  },
  {
    connection: redisBullMQ,
    concurrency: 1,
  }
);

worker.on("error", (err) => {
  console.error("[approval-reconciler] Worker error:", err);
});

export async function initApprovalReconcilerScheduler(): Promise<void> {
  await queue.add(
    "reconciler:sweep",
    {},
    {
      repeat: { every: 15 * 60 * 1000 }, // every 15 minutes
      jobId: "reconciler:sweep:global",
    }
  );
  console.log(
    `[approval-reconciler] Registered: every 15 min (dryRun: ${DRY_RUN})`
  );
}
