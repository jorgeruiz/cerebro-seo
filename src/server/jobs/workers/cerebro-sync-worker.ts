/**
 * Worker: Sync de clientes desde Notion → Cerebro SEO.
 *
 * Lee directamente de Notion (BD "Clientes Actuales") con lista blanca de Estado.
 * Solo importa clientes con Estado ∈ {Activo, En Pausa}.
 * Upsert por cerebroClientId (= notionPageId sin dashes).
 * Clientes locales que ya no aparecen en el sync → status PAUSED (ocultos, no borrados).
 *
 * Frecuencia: cada 6 horas vía BullMQ scheduler.
 */
import { Worker } from "bullmq";
import { redisBullMQ } from "@/lib/redis";
import { prisma } from "@/lib/db";
import { syncClientsFromNotion } from "@/lib/notion-client-sync";

const worker = new Worker(
  "sync",
  async (job) => {
    if (job.name !== "sync:cerebro") return;

    console.log("[cerebro-sync] Starting client sync from Notion...");
    const start = Date.now();

    try {
      const r = await syncClientsFromNotion({ deactivateMissing: true });
      console.log(
        `[cerebro-sync] Done in ${Date.now() - start}ms — ${r.total} from Notion, created: ${r.created}, updated: ${r.updated}, deactivated: ${r.deactivated}, sites created: ${r.sitesCreated}, jobs registered: ${r.jobsRegistered}, snapshots queued: ${r.snapshotsQueued}`
      );
    } catch (err) {
      // Notion vacío / error de API: no desactivar nada
      console.warn("[cerebro-sync] Sync abortado:", err instanceof Error ? err.message : err);
    }

    await prisma.jobLog.create({
      data: { jobName: "sync:cerebro", status: "success", attempts: 1 },
    });
  },
  { connection: redisBullMQ, concurrency: 1 }
);

worker.on("error", (err) => {
  console.error("[cerebro-sync] Worker error:", err);
});

export { worker as cerebroSyncWorker };
