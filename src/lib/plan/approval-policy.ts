/**
 * Clasificación de aprobación por tipo de acción.
 *
 * simple: se publica sin aprobación extra (Notion). Se revierte desde el reporte.
 * approval: requiere aprobación en Notion antes de publicar/merge.
 *
 * APPROVAL_POLICY_STATUS indica que Jorge ha propuesto esta clasificación pero no
 * la ha confirmado como definitiva. Puede cambiar.
 */

export const APPROVAL_POLICY_STATUS = "propuesta, Jorge confirma";

export type ApprovalClassValue = "simple" | "approval";

/**
 * Mapa base. Sobrescribible por env REQUIRES_APPROVAL_BY_TYPE (JSON).
 * Tipos no listados = approval (fallback seguro).
 */
const BASE_MAP: Record<string, ApprovalClassValue> = {
  // simple — cambios con contenido existente
  update_meta: "simple",
  optimize_alt_text: "simple",
  internal_links: "simple",
  schema: "simple",
  add_faq: "simple",
  fix_headings: "simple",
  fix_broken_links: "simple",
  fix_redirect: "simple",

  // approval — contenido nuevo o cambios grandes
  create_blog: "approval",
  refresh_content: "approval",
  create_landing: "approval",
  merge_content: "approval",
  edit_page_text: "approval",
  add_image: "approval",
  configure_robots: "approval",
  configure_canonical: "approval",
  configure_sitemap: "approval",
  link_building: "approval",
  aeo_readiness: "approval",
  security_fix: "approval",
  install_package: "approval",
  keyword_research: "approval",
  verify_indexation: "approval",
  verify_analytics: "approval",
  improve_speed: "approval",
  setup_gbp: "approval",
  audit_duplicate: "approval",
  optimize_images: "approval",
  add_human_evidence: "approval",
  other: "approval",
};

function loadOverrides(): Record<string, ApprovalClassValue> {
  const envVal = process.env.REQUIRES_APPROVAL_BY_TYPE;
  if (!envVal) return {};
  try {
    return JSON.parse(envVal) as Record<string, ApprovalClassValue>;
  } catch {
    console.warn("[approval-policy] Invalid REQUIRES_APPROVAL_BY_TYPE JSON, ignoring");
    return {};
  }
}

let mergedMap: Record<string, ApprovalClassValue> | null = null;

function getMap(): Record<string, ApprovalClassValue> {
  if (!mergedMap) {
    mergedMap = { ...BASE_MAP, ...loadOverrides() };
  }
  return mergedMap;
}

/** Reset cached map (for tests or env reload) */
export function _resetCache() { mergedMap = null; }

export const REQUIRES_APPROVAL_BY_TYPE = BASE_MAP;

/**
 * Resuelve la clase de aprobación para una acción.
 * proposed es un objeto con before/after/text; se usa para escaladas.
 */
export function resolveApprovalClass(
  actionType: string,
  proposed?: { after?: string; proposedText?: string } | null
): { approvalClass: ApprovalClassValue; reason: string | null } {
  const map = getMap();
  let cls = map[actionType] ?? "approval";
  let reason: string | null = cls === "approval" && !map[actionType]
    ? `Tipo "${actionType}" desconocido — approval por defecto`
    : null;

  // Escaladas automáticas: simple → approval
  if (cls === "simple" && proposed) {
    const text = proposed.after ?? proposed.proposedText ?? "";

    // Texto nuevo > 300 caracteres
    if (text.length > 300) {
      cls = "approval";
      reason = "Texto nuevo de más de 300 caracteres";
    }
  }

  return { approvalClass: cls, reason };
}

/**
 * Escaladas por contenido del proposed.
 * Llamar después de resolveApprovalClass si hay más contexto.
 */
export function checkEscalations(
  currentClass: ApprovalClassValue,
  details: {
    touchesRobots?: boolean;
    touchesCanonical?: boolean;
    touchesNoindex?: boolean;
    wildcardRedirect?: boolean;
    isDelete?: boolean;
    touchesMenu?: boolean;
    touchesTemplate?: boolean;
  }
): { approvalClass: ApprovalClassValue; reason: string | null } {
  if (currentClass === "approval") return { approvalClass: "approval", reason: null };

  if (details.touchesRobots || details.touchesNoindex) {
    return { approvalClass: "approval", reason: "Toca robots o noindex/nofollow" };
  }
  if (details.touchesCanonical) {
    return { approvalClass: "approval", reason: "Toca canonical" };
  }
  if (details.wildcardRedirect) {
    return { approvalClass: "approval", reason: "Redirect con comodín o regex" };
  }
  if (details.isDelete) {
    return { approvalClass: "approval", reason: "Borrado" };
  }
  if (details.touchesMenu || details.touchesTemplate) {
    return { approvalClass: "approval", reason: "Cambio de menú, header, footer o plantilla" };
  }

  return { approvalClass: currentClass, reason: null };
}
