/**
 * Sync de clientes Notion → Cerebro SEO (lógica única).
 *
 * La usan el botón "Sync" (server action) y el job `sync:cerebro` cada 6 h.
 * Antes eran dos implementaciones distintas: el botón no tocaba Site, así que
 * plataforma, GSC, GA4 y repo nunca se actualizaban al dar Sync.
 *
 * Reglas:
 * - Client: name, domain, status y services siempre vienen de Notion.
 * - Site: se crea si el cliente no tiene. Plataforma se deriva de Notion
 *   ("Plataforma web" > "Plataforma Blog") y Notion manda si da un valor claro.
 * - gscProperty, ga4Property, githubRepo y vercelProjectId: se llenan desde Notion
 *   solo si están vacíos localmente (no se sobrescribe configuración manual).
 * - Clientes nuevos o reactivados: se registran sus jobs al momento.
 * - Clientes que ganan GSC: se encola un dashboard:snapshot inmediato.
 */
import { prisma } from "@/lib/db";
import { getClientsFromNotion, type SeededClient } from "@/lib/notion-direct";
import { registerClientJobs } from "@/server/jobs/schedulers";
import { dataCollectionQueue } from "@/server/jobs/queues";
import { ClientStatus, Prisma, SeoPlan, SitePlatform } from "@prisma/client";

const ESTADO_MAP: Record<string, ClientStatus> = {
  "Activo": ClientStatus.ACTIVE,
  "En Pausa": ClientStatus.PAUSED,
};

/**
 * Deriva SitePlatform del framework de Notion + presencia de repo.
 * null = no se puede determinar → no se toca el valor existente.
 */
export function frameworkToPlatform(
  framework: string | null,
  githubRepo?: string | null,
): SitePlatform | null {
  if (framework === "nextjs") return SitePlatform.NEXTJS;
  if (framework === "wordpress") {
    return githubRepo ? SitePlatform.MIGRACION : SitePlatform.WORDPRESS;
  }
  // framework vacío pero con repo GitHub → asume Next.js
  if (!framework && githubRepo) return SitePlatform.NEXTJS;
  return null;
}

function siteUrlFor(nc: SeededClient): string {
  if (nc.siteUrl && nc.siteUrl !== "https://") return nc.siteUrl;
  return nc.domain.startsWith("http") ? nc.domain : `https://${nc.domain}`;
}

export interface NotionSyncResult {
  total: number;
  created: number;
  updated: number;
  deactivated: number;
  sitesCreated: number;
  jobsRegistered: number;
  snapshotsQueued: number;
}

export async function syncClientsFromNotion(
  opts: { deactivateMissing: boolean },
): Promise<NotionSyncResult> {
  const notionClients = await getClientsFromNotion();

  // Guard: si Notion devuelve vacío, no tocar nada — posible error de API
  if (notionClients.length === 0) {
    throw new Error("Notion devolvió 0 clientes — posible error de API.");
  }

  const result: NotionSyncResult = {
    total: notionClients.length,
    created: 0,
    updated: 0,
    deactivated: 0,
    sitesCreated: 0,
    jobsRegistered: 0,
    snapshotsQueued: 0,
  };

  const toRegister: Array<{ id: string; services: string[] }> = [];
  const toSnapshot: string[] = [];

  for (const nc of notionClients) {
    const status = ESTADO_MAP[nc.estado] ?? ClientStatus.PAUSED;
    const hasSeo = nc.services.includes("seo");

    const existing = await prisma.client.findUnique({
      where: { cerebroClientId: nc.notionPageId },
      include: {
        sites: {
          take: 1,
          orderBy: { id: "asc" },
          select: {
            id: true,
            url: true,
            platform: true,
            githubRepo: true,
            gscProperty: true,
            ga4Property: true,
            vercelProjectId: true,
          },
        },
      },
    });

    if (!existing) {
      const client = await prisma.client.create({
        data: {
          cerebroClientId: nc.notionPageId,
          name: nc.name,
          domain: nc.domain ?? "",
          plan: SeoPlan.BASIC,
          status,
          services: nc.services,
          sites: {
            create: {
              url: siteUrlFor(nc),
              gscProperty: nc.gscProperty,
              ga4Property: nc.ga4PropertyId,
              framework: nc.framework,
              githubRepo: nc.githubRepo,
              vercelProjectId: nc.vercelProjectId,
              platform: frameworkToPlatform(nc.framework, nc.githubRepo) ?? SitePlatform.OTRO,
              platformDetectedAt: new Date(),
            },
          },
        },
      });
      result.created++;
      result.sitesCreated++;
      if (status === ClientStatus.ACTIVE) {
        toRegister.push({ id: client.id, services: nc.services });
        if (hasSeo && nc.gscProperty) toSnapshot.push(client.id);
      }
      continue;
    }

    await prisma.client.update({
      where: { id: existing.id },
      data: {
        name: nc.name,
        domain: nc.domain || existing.domain,
        status,
        services: nc.services,
      },
    });
    result.updated++;

    const becameActive = status === ClientStatus.ACTIVE && existing.status !== ClientStatus.ACTIVE;
    const gainedSeo = hasSeo && !existing.services.includes("seo");
    if (status === ClientStatus.ACTIVE && (becameActive || gainedSeo)) {
      toRegister.push({ id: existing.id, services: nc.services });
    }

    const site = existing.sites[0];
    if (!site) {
      await prisma.site.create({
        data: {
          clientId: existing.id,
          url: siteUrlFor(nc),
          gscProperty: nc.gscProperty,
          ga4Property: nc.ga4PropertyId,
          framework: nc.framework,
          githubRepo: nc.githubRepo,
          vercelProjectId: nc.vercelProjectId,
          platform: frameworkToPlatform(nc.framework, nc.githubRepo) ?? SitePlatform.OTRO,
          platformDetectedAt: new Date(),
        },
      });
      result.sitesCreated++;
      if (status === ClientStatus.ACTIVE && hasSeo && nc.gscProperty) toSnapshot.push(existing.id);
      continue;
    }

    const siteData: Prisma.SiteUpdateInput = {};
    if (nc.framework) siteData.framework = nc.framework;

    const repo = site.githubRepo ?? nc.githubRepo;
    if (!site.githubRepo && nc.githubRepo) siteData.githubRepo = nc.githubRepo;
    if (!site.vercelProjectId && nc.vercelProjectId) siteData.vercelProjectId = nc.vercelProjectId;
    if (!site.ga4Property && nc.ga4PropertyId) siteData.ga4Property = nc.ga4PropertyId;
    if (!site.gscProperty && nc.gscProperty) {
      siteData.gscProperty = nc.gscProperty;
      if (status === ClientStatus.ACTIVE && hasSeo) toSnapshot.push(existing.id);
    }

    const newPlatform = frameworkToPlatform(nc.framework, repo);
    if (newPlatform && site.platform !== newPlatform) {
      // Never let a weaker signal (OTRO) overwrite a stronger one (NEXTJS, WORDPRESS, MIGRACION)
      const strong = ["NEXTJS", "WORDPRESS", "MIGRACION"] as const;
      const currentIsStrong = site.platform && strong.includes(site.platform as typeof strong[number]);
      const newIsWeak = newPlatform === "OTRO";
      if (!(currentIsStrong && newIsWeak)) {
        siteData.platform = newPlatform;
        siteData.platformDetectedAt = new Date();
      }
    }

    const url = siteUrlFor(nc);
    if (nc.siteUrl && site.url !== url) siteData.url = url;

    if (Object.keys(siteData).length > 0) {
      await prisma.site.update({ where: { id: site.id }, data: siteData });
    }
  }

  // Ocultar clientes locales que ya no pasan el filtro de Notion
  if (opts.deactivateMissing) {
    const notionIds = notionClients.map((c) => c.notionPageId);
    const { count } = await prisma.client.updateMany({
      where: {
        cerebroClientId: { not: null, notIn: notionIds },
        status: ClientStatus.ACTIVE,
      },
      data: { status: ClientStatus.PAUSED },
    });
    result.deactivated = count;
  }

  // Registrar jobs de clientes nuevos/reactivados (idempotente por jobId)
  for (const c of toRegister) {
    try {
      await registerClientJobs(c.id, c.services);
      result.jobsRegistered++;
    } catch (err) {
      console.error(`[notion-sync] registerClientJobs falló para ${c.id}:`, err);
    }
  }

  // Snapshot inmediato para clientes que acaban de obtener GSC
  for (const clientId of Array.from(new Set(toSnapshot))) {
    try {
      await dataCollectionQueue.add("dashboard:snapshot", { clientId });
      result.snapshotsQueued++;
    } catch (err) {
      console.error(`[notion-sync] no se pudo encolar dashboard:snapshot para ${clientId}:`, err);
    }
  }

  return result;
}
