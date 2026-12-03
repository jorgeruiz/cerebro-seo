/**
 * TEMPORAL — lectura directa a Notion para sembrar clientes en Fase 1.
 * Reemplazar por cerebro-bridge.ts cuando Cerebro web exponga GET /api/internal/seo/clients.
 * Issue de seguimiento: migrar en Fase 2 junto con clientesRouter tRPC.
 */
import { Client as NotionClient } from "@notionhq/client";
import type {
  PageObjectResponse,
  PartialPageObjectResponse,
  PartialDataSourceObjectResponse,
  DataSourceObjectResponse,
} from "@notionhq/client/build/src/api-endpoints";

type QueryResult =
  | PageObjectResponse
  | PartialPageObjectResponse
  | PartialDataSourceObjectResponse
  | DataSourceObjectResponse;

const notion = new NotionClient({ auth: process.env.NOTION_API_KEY });

// Base de datos "Clientes Actuales" en Notion — compartir con integración
// ID de integración: 32b0a146-5e52-81f9-8509-0027c0a09cd7
const DB_ID = "e489c63e-4edf-4820-aa73-1e59f6f99944";

// Mapeo de valores de Notion al slug normalizado que va en Client.services
const SERVICE_SLUG_MAP: Record<string, string> = {
  "SEO":          "seo",
  "Google Ads":   "google_ads",
  "Meta Ads":     "meta_ads",
  "Contenidos":   "contenidos",
};

/**
 * Normaliza el valor de plataforma de Notion ("Plataforma web" / "Plataforma Blog")
 * al valor de Site.framework. Tolera mayúsculas, espacios, puntos y guiones:
 * "Next.js", "Next JS", "nextjs", "NEXT-JS" → "nextjs".
 */
export function normalizeFramework(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const key = raw.toLowerCase().replace(/[\s.\-_]/g, "");
  if (key === "nextjs" || key === "next") return "nextjs";
  if (key === "wordpress" || key === "wp") return "wordpress";
  return "custom";
}

/**
 * Convierte la URL del repo de Notion ("https://github.com/owner/name.git",
 * "github.com/owner/name", "owner/name") a "owner/name". null si no se reconoce.
 */
export function parseGithubRepo(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  const m = cleaned.match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

function toServiceSlug(notionValue: string): string {
  const mapped = SERVICE_SLUG_MAP[notionValue];
  if (!mapped) {
    const auto = notionValue.toLowerCase().replace(/\s+/g, "_");
    console.warn(`[notion-direct] Valor de servicio sin mapeo: "${notionValue}" → slug automático: "${auto}"`);
    return auto;
  }
  return mapped;
}

export type NotionEstado = "Activo" | "En Pausa";

/** Estados de Notion que se importan a Cerebro SEO (lista blanca). */
export const ESTADOS_PERMITIDOS: readonly NotionEstado[] = ["Activo", "En Pausa"] as const;

export interface SeededClient {
  notionPageId: string;
  name: string;
  domain: string;
  siteUrl: string;               // URL normalizada del sitio (de "Sitio web" o derivada de GSC)
  estado: NotionEstado;           // "Activo" | "En Pausa"
  gscProperty: string | null;    // ej: "sc-domain:ejemplo.mx" o "https://www.ejemplo.mx/"
  ga4PropertyId: string | null;  // ej: "123456789" (solo el número)
  services: string[];            // slugs normalizados: ["seo", "google_ads", ...]
  framework: string | null;      // "nextjs" | "wordpress" | "custom" | null
  githubRepo: string | null;     // "owner/name" (de "Repo GitHub")
  vercelProjectId: string | null; // de "Proyecto Vercel"
}

/**
 * Normaliza una URL de sitio web:
 * - Quita espacios, barra final
 * - Asegura https:// si no tiene protocolo
 * - Quita protocolo duplicado (https://https://...)
 */
function normalizeSiteUrl(raw: string): string {
  let url = raw.trim();
  if (!url) return "";

  // Fix double protocol
  url = url.replace(/^https?:\/\/https?:\/\//i, "https://");

  // Add protocol if missing
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }

  // Remove trailing slash
  url = url.replace(/\/+$/, "");

  return url;
}

type NotionPropertyValue = PageObjectResponse["properties"][string];

function extractText(prop: NotionPropertyValue | undefined): string {
  if (!prop) return "";
  if (prop.type === "title") return prop.title?.[0]?.plain_text ?? "";
  if (prop.type === "rich_text") return prop.rich_text?.[0]?.plain_text ?? "";
  if (prop.type === "url") return prop.url ?? "";
  if (prop.type === "email") return prop.email ?? "";
  return "";
}

function isFullPage(result: QueryResult): result is PageObjectResponse {
  return result.object === "page" && "properties" in result;
}

/**
 * Lee clientes de Notion filtrando por lista blanca de Estado (Activo, En Pausa).
 * Cancelado, Proyecto, Consultoría y cualquier otro valor se excluyen.
 */
export async function getClientsFromNotion(): Promise<SeededClient[]> {
  // Nota v5: databases.query → dataSources.query, database_id → data_source_id
  const response = await notion.dataSources.query({
    data_source_id: DB_ID,
    filter: {
      or: ESTADOS_PERMITIDOS.map((estado) => ({
        property: "Estado",
        select: { equals: estado },
      })),
    },
  });

  return response.results
    .filter(isFullPage)
    .map((page) => {
      const props = page.properties;

      const name = extractText(props["Name"]) || "Sin nombre";

      // Estado de Notion — ya filtrado por lista blanca
      const estadoProp = props["Estado"];
      const estadoRaw =
        estadoProp?.type === "select" ? estadoProp.select?.name : undefined;
      const estado: NotionEstado =
        estadoRaw === "En Pausa" ? "En Pausa" : "Activo";

      // URL del sitio — fuente primaria: "Sitio web", fallback: derivar de GSC
      const sitioWebRaw = extractText(props["Sitio web"]);
      const gscRaw = extractText(props["Search Console URL"]);

      // Dominio para Client.domain (hostname puro)
      let domain = "";
      // URL completa para Site.url
      let siteUrl = "";

      if (sitioWebRaw) {
        siteUrl = normalizeSiteUrl(sitioWebRaw);
        try { domain = new URL(siteUrl).hostname; } catch { domain = sitioWebRaw; }
      } else if (gscRaw) {
        // Fallback: derivar del GSC URL
        if (gscRaw.startsWith("sc-domain:")) {
          domain = gscRaw.replace("sc-domain:", "");
          siteUrl = normalizeSiteUrl(domain);
        } else {
          try {
            const parsed = new URL(gscRaw);
            domain = parsed.hostname;
            siteUrl = normalizeSiteUrl(gscRaw);
          } catch {
            domain = gscRaw;
            siteUrl = normalizeSiteUrl(gscRaw);
          }
        }
      }

      const gscProperty = gscRaw || null;

      const ga4PropertyId = extractText(props["GA4 Property ID"]) || null;

      // Servicios contratados — campo "Servicio" (multi_select) en Notion
      const serviceProp = props["Servicio"];
      const services: string[] =
        serviceProp?.type === "multi_select"
          ? serviceProp.multi_select.map((s) => toServiceSlug(s.name))
          : [];

      // Plataforma — "Plataforma web" (select) es la fuente primaria; "Plataforma Blog" es fallback.
      const selectName = (propName: string): string | undefined => {
        const key = Object.keys(props).find((k) => k.toLowerCase() === propName.toLowerCase());
        const prop = key ? props[key] : undefined;
        return prop?.type === "select" ? prop.select?.name ?? undefined : undefined;
      };
      const framework =
        normalizeFramework(selectName("Plataforma web")) ??
        normalizeFramework(selectName("Plataforma Blog"));

      const githubRepo = parseGithubRepo(extractText(props["Repo GitHub"]));
      const vercelProjectId = extractText(props["Proyecto Vercel"]).trim() || null;

      return {
        notionPageId: page.id.replace(/-/g, ""),
        name,
        domain,
        siteUrl,
        estado,
        gscProperty: gscProperty || null,
        ga4PropertyId: ga4PropertyId || null,
        services,
        framework,
        githubRepo,
        vercelProjectId,
      };
    });
}

/** @deprecated Use getClientsFromNotion(). Kept for backward compat in seed script. */
export const getClientsWithSeoActive = getClientsFromNotion;
