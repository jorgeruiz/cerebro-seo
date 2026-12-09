/**
 * Asignación por defecto según tipo de acción para sitios WordPress.
 *
 * Al Ejecutor: lo que el plugin Connector puede hacer.
 * A Felix: requiere acceso humano o está fuera del sitio.
 */

export const DEFAULT_ASSIGNEE_BY_TYPE: Record<string, "ejecutor" | "felix"> = {
  // Ejecutor — plugin Connector (solo lo que la API del Connector expone)
  refresh_content: "ejecutor",
  create_blog: "ejecutor",
  update_meta: "ejecutor",
  internal_links: "ejecutor",
  schema: "ejecutor",
  add_faq: "ejecutor",
  optimize_alt_text: "ejecutor",
  fix_redirect: "ejecutor",

  // Felix — acceso humano o Connector no expone
  create_landing: "felix",
  fix_headings: "felix",
  fix_broken_links: "felix",
  setup_gbp: "felix",
  link_building: "felix",
  verify_indexation: "felix",
  verify_analytics: "felix",
  improve_speed: "felix",
  keyword_research: "felix",
  security_fix: "felix",
  install_package: "felix",
};

/**
 * Resuelve el assignee por defecto para un tipo de acción en WordPress.
 * Si el tipo no está en el mapa, devuelve "felix" como fallback seguro.
 */
export function resolveDefaultAssignee(
  actionType: string,
  platform: string | null
): { assignee: "ejecutor" | "felix"; fromMap: boolean; warning?: string } {
  // Solo aplica a WordPress
  if (platform !== "WORDPRESS") {
    return { assignee: "ejecutor", fromMap: false };
  }

  const mapped = DEFAULT_ASSIGNEE_BY_TYPE[actionType];
  if (mapped) {
    return { assignee: mapped, fromMap: true };
  }

  // Tipo no reconocido → felix + warning
  return {
    assignee: "felix",
    fromMap: false,
    warning: `Tipo "${actionType}" no está en el mapa de asignación WP — asignado a felix por defecto`,
  };
}
