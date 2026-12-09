/**
 * Notion Approval Sync — polls Notion every 5 min for change approvals.
 *
 * Reads pages with changeApprovalStatus = "pending" and checks their
 * Notion Status. If "Aprobado" with valid Assign → approved.
 * If "No aplica" → rejected + BLOCKED.
 *
 * Flag NOTION_APPROVAL_SYNC_DRY_RUN (default true): dry-run only logs.
 */

import { Queue, Worker } from "bullmq";
import { redisBullMQ } from "@/lib/redis-connection";
import { prisma } from "@/lib/db";
import { getNotionTaskStatus, writeNotionApproval } from "@/lib/notion-task-sync";
import { notifyTeam } from "@/lib/notify";

const QUEUE_NAME = "notion-approval-sync";
const DRY_RUN = process.env.NOTION_APPROVAL_SYNC_DRY_RUN !== "false";

// Map Notion person IDs to names. Configured via env NOTION_APPROVER_IDS (JSON: {"id":"name",...})
function loadApproverIds(): Record<string, string> {
  const raw = process.env.NOTION_APPROVER_IDS;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    console.warn("[notion-approval-sync] Invalid NOTION_APPROVER_IDS JSON");
    return {};
  }
}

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
    const approverIds = loadApproverIds();

    // Find pending approval tasks with Notion rows
    const pendingTasks = await prisma.planTask.findMany({
      where: {
        changeApprovalStatus: "pending",
        changeApprovalNotionId: { not: null },
      },
      select: {
        id: true,
        title: true,
        changeApprovalNotionId: true,
        plan: { select: { client: { select: { name: true } } } },
      },
      take: 50,
    });

    if (pendingTasks.length === 0) return;

    let approved = 0;
    let rejected = 0;
    let invalid = 0;

    for (const task of pendingTasks) {
      const pageId = task.changeApprovalNotionId!;
      const pageStatus = await getNotionTaskStatus(pageId);
      if (!pageStatus) continue;

      const { status, assignPersonIds, lastEditedTime } = pageStatus;

      if (status === "Aprobado") {
        // Validate: exactly one person in Assign, in the approver list
        if (assignPersonIds.length === 1 && approverIds[assignPersonIds[0]]) {
          const approverName = approverIds[assignPersonIds[0]];
          const approvedAt = lastEditedTime ?? new Date().toISOString();

          if (!DRY_RUN) {
            await prisma.planTask.update({
              where: { id: task.id },
              data: {
                changeApprovalStatus: "approved",
                changeApprovedBy: approverName,
                changeApprovedAt: new Date(approvedAt),
              },
            });

            // Write "Aprobado por" and "Fecha aprobación" in Notion
            await writeNotionApproval(pageId, assignPersonIds[0], approvedAt);
          }
          approved++;
        } else {
          // Invalid approval — Assign not in list or multiple people
          if (!DRY_RUN) {
            // Don't approve; notify jorge
            await notifyTeam({
              to: "jorge",
              title: "Aprobación no válida en Notion",
              body: `${task.plan.client.name}: "${task.title}" — Status "Aprobado" pero Assign no está en la lista de aprobadores`,
              dedupeKey: `invalid-approval:${task.id}`,
            });
          }
          invalid++;
        }
      } else if (status === "No aplica") {
        if (!DRY_RUN) {
          await prisma.planTask.update({
            where: { id: task.id },
            data: {
              changeApprovalStatus: "rejected",
              status: "BLOCKED",
              statusNote: "Cambio rechazado en Notion (Status: No aplica)",
              statusChangedBy: "notion-sync",
              statusChangedAt: new Date(),
            },
          });
        }
        rejected++;
      }
      // Other statuses: keep polling
    }

    if (approved > 0 || rejected > 0 || invalid > 0) {
      console.log(
        `[notion-approval-sync] ${DRY_RUN ? "(DRY RUN) " : ""}` +
        `approved:${approved} rejected:${rejected} invalid:${invalid} of ${pendingTasks.length}`
      );
    }
  },
  { connection: redisBullMQ, concurrency: 1 }
);

worker.on("error", (err) => {
  console.error("[notion-approval-sync] Worker error:", err);
});

export async function initNotionApprovalSyncScheduler(): Promise<void> {
  await queue.add(
    "notion-approval-sync",
    {},
    {
      repeat: { every: 5 * 60 * 1000 },
      jobId: "notion-approval-sync:global",
    }
  );
  console.log(`[notion-approval-sync] Registered: every 5 min (dryRun: ${DRY_RUN})`);
}
