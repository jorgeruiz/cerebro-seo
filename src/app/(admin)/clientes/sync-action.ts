"use server";

import { getSession } from "@/lib/auth";
import { syncClientsFromNotion } from "@/lib/notion-client-sync";

export async function actionSyncNotion(): Promise<{
  ok: true;
  created: number;
  updated: number;
  total: number;
} | { ok: false; error: string }> {
  const session = await getSession();
  if (session?.user?.role !== "ADMIN") {
    return { ok: false, error: "Solo administradores." };
  }

  try {
    // Misma lógica que el job sync:cerebro (incluye Site: plataforma, GSC, GA4, repo).
    // El botón no desactiva clientes ausentes — eso lo hace solo el job programado.
    const r = await syncClientsFromNotion({ deactivateMissing: false });
    return { ok: true, created: r.created, updated: r.updated, total: r.total };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
