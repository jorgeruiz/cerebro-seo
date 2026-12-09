/**
 * Bridge para crear tareas en Notion via Cerebro web.
 *
 * Extraído de claim-checker.ts para uso compartido (dispatch, reconciliador).
 */

export interface NotionTaskParams {
  clienteNombre: string;
  clienteId?: string;
  tarea: string;
  responsable: string;
  comentarios: string;
  servicio: string[];
  tipo: string;
  /** Status en Notion. "Asignado" para tareas de Felix, "Por Aprobar" para aprobaciones. */
  notionStatus?: string;
}

export interface NotionTaskResult {
  id: string;
  url: string;
}

/**
 * Calcula fecha de vencimiento: N días hábiles desde hoy.
 */
function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) added++;
  }
  return d;
}

/**
 * Crea una tarea en Notion "Solicitudes y Tareas" via el bridge de Cerebro web.
 * Retorna { id, url } o null si falla.
 */
export async function createNotionTask(
  params: NotionTaskParams
): Promise<NotionTaskResult | null> {
  const baseUrl = process.env.CEREBRO_API_URL;
  const secret =
    process.env.SEO_INTERNAL_SECRET ?? process.env.CEREBRO_INTERNAL_SECRET;
  if (!baseUrl || !secret) return null;

  const due = addBusinessDays(new Date(), 3);

  try {
    const res = await fetch(`${baseUrl}/api/internal/tareas`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        ...params,
        fecha: due.toISOString().slice(0, 10),
        status: params.notionStatus ?? "Asignado",
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok: boolean;
      data?: { id: string; url: string };
    };
    return data.ok ? (data.data ?? null) : null;
  } catch (err) {
    console.error("[cerebro-tareas-bridge] Error creating Notion task:", err);
    return null;
  }
}
