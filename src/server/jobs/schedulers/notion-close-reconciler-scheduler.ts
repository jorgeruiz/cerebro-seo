/**
 * Notion Close Reconciler — closes Notion tasks when actions are DONE/VOIDED.
 * Runs every 15 min.
 *
 * DONE → "Terminado", VOIDED → "No aplica".
 * Idempotent: doesn't rewrite if already in target status.
 *
 * Flag NOTION_CLOSE_DRY_RUN (default true).
 */

import { Queue, Worker } from "bullmq";
import { redisBullMQ } from "@/lib/redis-connection";
import { prisma } from "@/lib/db";
import { updateNotionTaskStatus } from "@/lib/notion-task-sync";
import { notifyTeam } from "@/lib/notify";

const QUEUE_NAME = "notion-close-reconciler";
const DRY_RUN = process.env.NOTION_CLOSE_DRY_RUN !== "false";

const queue = new Queue(QUEUE_NAME, {
  connection: redisBullMQ,
  defaultJobOptions: {
    removeOnComplete: { count: 10 },
    removeOnFail: { count: 20 },
  },
});

const worker = new Worker(
  QUEUE_NAME,
  async () => {
    const now = new Date();
    const monterrey = now.toLocaleString("es-MX", { timeZone: "America/Monterrey" });

    // ── 1. DONE actions with Notion rows not yet closed ──
    const doneNotClosed = await prisma.planTask.findMany({
      where: {
        status: "DONE",
        notionClosedStatus: null,
        OR: [
          { notionTaskId: { not: null } },
          { changeApprovalNotionId: { not: null } },
        ],
      },
      select: {
        id: true,
        title: true,
        notionTaskId: true,
        changeApprovalNotionId: true,
        resultUrls: true,
        plan: { select: { client: { select: { name: true } } } },
      },
      take: 30,
    });

    let closedDone = 0;
    for (const task of doneNotClosed) {
      const pageId = task.notionTaskId ?? task.changeApprovalNotionId;
      if (!pageId) continue;

      const note = `Publicado: ${task.resultUrls.length > 0 ? task.resultUrls.join(", ") : "sin URL"} · ${monterrey}`;

      if (!DRY_RUN) {
        const ok = await updateNotionTaskStatus(pageId, "Terminado", note);
        if (ok) {
          await prisma.planTask.update({
            where: { id: task.id },
            data: { notionClosedStatus: "Terminado", notionClosedAt: now },
          });
          closedDone++;
        }
      } else {
        closedDone++;
      }
    }

    // ── 2. VOIDED actions → "No aplica" ──
    const voidedNotClosed = await prisma.planTask.findMany({
      where: {
        status: "VOIDED",
        notionClosedStatus: null,
        OR: [
          { notionTaskId: { not: null } },
          { changeApprovalNotionId: { not: null } },
        ],
      },
      select: {
        id: true,
        title: true,
        notionTaskId: true,
        changeApprovalNotionId: true,
        statusNote: true,
        plan: { select: { client: { select: { name: true } } } },
      },
      take: 30,
    });

    let closedVoided = 0;
    for (const task of voidedNotClosed) {
      const pageId = task.notionTaskId ?? task.changeApprovalNotionId;
      if (!pageId) continue;

      const note = `Saltada: ${task.statusNote ?? "sin motivo"} · ${monterrey}`;

      if (!DRY_RUN) {
        const ok = await updateNotionTaskStatus(pageId, "No aplica", note);
        if (ok) {
          await prisma.planTask.update({
            where: { id: task.id },
            data: { notionClosedStatus: "No aplica", notionClosedAt: now },
          });
          closedVoided++;
        }
      } else {
        closedVoided++;
      }
    }

    // ── 3. Detect Notion "Aprobado" with DONE action (stale) ──
    const staleApproved = await prisma.planTask.findMany({
      where: {
        status: "DONE",
        notionClosedStatus: null,
        changeApprovalStatus: "approved",
        changeApprovalNotionId: { not: null },
      },
      select: {
        id: true,
        title: true,
        plan: { select: { client: { select: { name: true } } } },
      },
      take: 20,
    });

    if (staleApproved.length > 0 && !DRY_RUN) {
      const lines = staleApproved.map((t) => `- ${t.plan.client.name}: "${t.title}"`);
      await notifyTeam({
        to: "jorge",
        title: `${staleApproved.length} tareas en Notion "Aprobado" con acción DONE`,
        body: `Estas filas de aprobación en Notion quedaron en "Aprobado" pero la acción ya está completada:\n${lines.join("\n")}`,
        dedupeKey: `stale-approved:${now.toISOString().slice(0, 13)}`,
      });
    }

    if (closedDone + closedVoided > 0 || staleApproved.length > 0) {
      console.log(
        `[notion-close-reconciler] ${DRY_RUN ? "(DRY RUN) " : ""}` +
        `done→Terminado:${closedDone} voided→NoAplica:${closedVoided} stale:${staleApproved.length}`
      );
    }
  },
  { connection: redisBullMQ, concurrency: 1 }
);

worker.on("error", (err) => {
  console.error("[notion-close-reconciler] Worker error:", err);
});

export async function initNotionCloseReconcilerScheduler(): Promise<void> {
  await queue.add(
    "notion-close-reconciler",
    {},
    {
      repeat: { every: 15 * 60 * 1000 },
      jobId: "notion-close-reconciler:global",
    }
  );
  console.log(`[notion-close-reconciler] Registered: every 15 min (dryRun: ${DRY_RUN})`);
}
