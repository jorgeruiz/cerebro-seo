/**
 * Notificaciones al equipo via Cerebro web push + fallback a TimelineEvent.
 */

import { prisma } from "@/lib/db";

interface NotifyParams {
  to: "jorge" | "felix";
  title: string;
  body: string;
  url?: string;
  dedupeKey: string;
}

const EMAIL_ENV: Record<string, string> = {
  jorge: "NOTIFY_JORGE_EMAIL",
  felix: "NOTIFY_FELIX_EMAIL",
};

/**
 * Envía una notificación push via Cerebro web.
 * Si las variables de email no están configuradas, registra en TimelineEvent y no falla.
 */
export async function notifyTeam(params: NotifyParams): Promise<boolean> {
  const { to, title, body, url, dedupeKey } = params;

  const email = process.env[EMAIL_ENV[to]];
  const baseUrl = process.env.CEREBRO_API_URL;
  const secret =
    process.env.SEO_INTERNAL_SECRET ?? process.env.CEREBRO_INTERNAL_SECRET;

  // Si no hay email o no hay bridge, registra localmente
  if (!email || !baseUrl || !secret) {
    await logTimelineEvent(title, body, dedupeKey);
    return false;
  }

  try {
    const res = await fetch(`${baseUrl}/api/internal/notifications/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        titulo: title,
        cuerpo: body,
        destinatarios: [email],
        url,
        origen: "cerebro-seo",
        tag: dedupeKey,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      console.error(`[notify] Push failed (${res.status}) for ${to}`);
      await logTimelineEvent(title, body, dedupeKey);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[notify] Error sending notification:", err);
    await logTimelineEvent(title, body, dedupeKey);
    return false;
  }
}

async function logTimelineEvent(
  title: string,
  body: string,
  dedupeKey: string
) {
  try {
    await prisma.jobLog.create({
      data: {
        jobName: `notify:${dedupeKey}`,
        status: "logged",
        error: JSON.stringify({ title, body }),
        attempts: 1,
      },
    });
  } catch {
    console.error("[notify] Failed to log timeline event:", title);
  }
}
