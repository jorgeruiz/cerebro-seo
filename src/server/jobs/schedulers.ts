import { dataCollectionQueue, aiAnalysisQueue, syncQueue } from "./queues";
import { prisma } from "@/lib/db";

/**
 * Registra todos los cron jobs en BullMQ para cada cliente activo.
 *
 * Los jobs usan jobId determinístico (ej: `rankings-priority:client_xyz`)
 * para garantizar idempotencia — re-llamar a esta función no duplica schedulers.
 *
 * Llamar al startup de la app (desde init.ts).
 */
export async function initSchedulers(): Promise<void> {
  const clients = await prisma.client.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, domain: true, services: true },
  });

  const seoClients = clients.filter((c) => c.services.includes("seo"));
  const skipped = clients.length - seoClients.length;
  console.log(`[schedulers] ${clients.length} clientes activos | ${seoClients.length} con SEO | ${skipped} skipped (sin servicio SEO)`);

  for (const client of clients) {
    await registerClientJobs(client.id, client.services);
  }

  // Jobs globales (no por cliente)
  await registerGlobalJobs(seoClients);
}

/**
 * Registra los jobs de un cliente específico.
 * Llamar también al crear un nuevo cliente activo.
 */
/**
 * @param services - array de slugs del cliente (ej: ["seo", "google_ads"])
 * Jobs con costo variable (DataForSEO/Claude) solo se encolan si el cliente tiene "seo".
 * Site Audit y sync aplican a todos los clientes activos.
 */
export async function registerClientJobs(clientId: string, services: string[] = []): Promise<void> {
  const hasSeo = services.includes("seo");

  // ── Jobs exclusivos de clientes con servicio SEO ──────────────────────────

  if (hasSeo) {
    // Rankings priority — diario 3 AM
    await dataCollectionQueue.add(
      "tracking:rankings-priority",
      { clientId, mode: "priority" },
      { repeat: { pattern: "0 3 * * *" }, jobId: `rankings-priority-${clientId}` }
    );

    // Rankings bulk — lunes 4 AM
    await dataCollectionQueue.add(
      "tracking:rankings-bulk",
      { clientId, mode: "bulk" },
      { repeat: { pattern: "0 4 * * 1" }, jobId: `rankings-bulk-${clientId}` }
    );

    // Insights — diario 6 AM
    // Si INSIGHTS_PILOT_CLIENT_IDS está definido, solo se registra para esos clientes.
    const pilotIds = process.env.INSIGHTS_PILOT_CLIENT_IDS
      ?.split(",").map((s) => s.trim()).filter(Boolean);
    const insightsEnabled = !pilotIds || pilotIds.length === 0 || pilotIds.includes(clientId);

    if (insightsEnabled) {
      await aiAnalysisQueue.add(
        "insights:generate",
        { clientId, trigger: "scheduled" },
        { repeat: { pattern: "0 6 * * *" }, jobId: `insights-${clientId}` }
      );
    }

    // Backlinks — jueves 5 AM
    await dataCollectionQueue.add(
      "analysis:backlinks",
      { clientId },
      { repeat: { pattern: "0 5 * * 4" }, jobId: `backlinks-${clientId}` }
    );

    // Competidores — días 1 y 15 del mes, 7 AM
    await dataCollectionQueue.add(
      "analysis:competitors",
      { clientId },
      { repeat: { pattern: "0 7 1,15 * *" }, jobId: `competitors-${clientId}` }
    );

    // AI Search Visibility — viernes 6 AM
    await dataCollectionQueue.add(
      "analysis:ai-search",
      { clientId },
      { repeat: { pattern: "0 6 * * 5" }, jobId: `ai-search-${clientId}` }
    );

    // GSC Page Metrics — diario 5 AM (popula PageMetric + QueryMetric)
    await dataCollectionQueue.add(
      "gsc:page-metrics",
      { clientId },
      { repeat: { pattern: "0 5 * * *" }, jobId: `page-metrics-${clientId}` }
    );

    // PageSpeed Insights — sábados 4 AM (CWV semanal)
    await dataCollectionQueue.add(
      "pagespeed:collect",
      { clientId },
      { repeat: { pattern: "0 4 * * 6" }, jobId: `pagespeed-${clientId}` }
    );

    // Dashboard snapshots — diario 5:30 AM (after page-metrics at 5 AM)
    await dataCollectionQueue.add(
      "dashboard:snapshot",
      { clientId },
      { repeat: { pattern: "30 5 * * *" }, jobId: `dashboard-snapshot-${clientId}` }
    );
  }

  // ── Jobs disponibles para todos los clientes activos (sin costo DataForSEO/Claude) ──

  // Audit rápido — miércoles 2 AM (gratis para todos)
  await dataCollectionQueue.add(
    "crawler:audit-quick",
    { clientId, mode: "quick" },
    { repeat: { pattern: "0 2 * * 3" }, jobId: `audit-quick-${clientId}` }
  );

  // Audit completo — 1ro de cada mes, 1 AM (gratis para todos)
  await dataCollectionQueue.add(
    "crawler:audit",
    { clientId, mode: "full" },
    { repeat: { pattern: "0 1 1 * *" }, jobId: `audit-full-${clientId}` }
  );
}

/**
 * Jobs globales que corren independientemente de clientes individuales.
 */
async function registerGlobalJobs(
  seoClients: { id: string }[]
): Promise<void> {
  // Cierre de ciclo — día 1 de cada mes, 2 AM
  // El worker se encarga de iterar por todos los clientes con ciclo activo
  await aiAnalysisQueue.add(
    "cycle:close",
    { runForAllClients: true },
    {
      repeat: { pattern: "0 2 1 * *" },
      jobId: "cycle-close-global",
    }
  );

  // Reporte mensual — día 2, 6 AM
  // Se encola después de que cycle:close haya corrido
  await aiAnalysisQueue.add(
    "report:monthly",
    { runForAllClients: true },
    {
      repeat: { pattern: "0 6 2 * *" },
      jobId: "report-monthly-global",
    }
  );

  // Sync con Cerebro — cada 6 horas (bridge activado 2026-05-21)
  await syncQueue.add(
    "sync:cerebro",
    {},
    {
      repeat: { pattern: "0 */6 * * *" },
      jobId: "sync-cerebro-global",
    }
  );

  // Package detection — domingos 3 AM (detecta paquetes instalados en repos Next.js)
  await dataCollectionQueue.add(
    "packages:detect",
    {},
    { repeat: { pattern: "0 3 * * 0" }, jobId: "packages-detect-global" }
  );

  // Sync de tareas y estrategia — cada 15min, solo clientes SEO
  for (const client of seoClients) {
    await syncQueue.add(
      "sync:cerebro-tasks",
      { clientId: client.id },
      {
        repeat: { pattern: "*/15 * * * *" },
        jobId: `sync-cerebro-tasks-${client.id}`,
      }
    );
  }
}

/**
 * Elimina todos los jobs recurrentes de un cliente.
 * Llamar al pausar o dar de baja a un cliente.
 */
export async function removeClientJobs(clientId: string): Promise<void> {
  const jobIds = [
    `rankings-priority-${clientId}`,
    `rankings-bulk-${clientId}`,
    `audit-quick-${clientId}`,
    `audit-full-${clientId}`,
    `insights-${clientId}`,
    `backlinks-${clientId}`,
    `competitors-${clientId}`,
    `ai-search-${clientId}`,
    `pagespeed-${clientId}`,
    `page-metrics-${clientId}`,
    `dashboard-snapshot-${clientId}`,
  ];

  for (const jobId of jobIds) {
    const job =
      (await dataCollectionQueue.getJob(jobId)) ??
      (await aiAnalysisQueue.getJob(jobId));
    if (job) {
      await job.remove();
    }
  }

  console.log(`[schedulers] Removed jobs for client ${clientId}`);
}
