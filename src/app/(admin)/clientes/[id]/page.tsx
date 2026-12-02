export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Settings,
} from "lucide-react";
import { InsightCards } from "./InsightCards";
import { CycleCloseButton } from "./CycleCloseButton";
import { buttonVariants } from "@/components/ui/button";
import { DashboardPanel } from "./DashboardPanel";
import { env } from "@/env";

async function getClientData(id: string) {
  return prisma.client.findUnique({
    where: { id },
    include: {
      sites: { take: 1 },
      cycles: {
        orderBy: { yearMonth: "desc" },
        take: 1,
        include: {
          tasks: {
            orderBy: [{ status: "asc" }, { priority: "asc" }],
            take: 10,
            select: {
              id: true, title: true, description: true, status: true,
              assignedTo: true, dueDate: true, priority: true,
            },
          },
          hypotheses: {
            orderBy: { validation: "asc" },
            take: 10,
            select: {
              id: true, statement: true, expectedMetric: true, expectedDelta: true,
              timeframeDays: true, validation: true, validatedAt: true,
            },
          },
        },
      },
      insights: {
        where: { dismissed: false, acknowledgedAt: null },
        orderBy: [{ severity: "desc" }, { generatedAt: "desc" }],
        take: 5,
      },
    },
  });
}

const CYCLE_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: "Mes activo", color: "bg-primary/10 border-ds-gd text-ds-green" },
  PLANNING: { label: "Planificando", color: "bg-ds-blue/10 border-ds-blue/40 text-ds-blue" },
  CLOSING: { label: "Cerrando mes", color: "bg-ds-orange/10 border-ds-orange/40 text-ds-orange" },
  CLOSED: { label: "Cerrado", color: "bg-muted border-border text-muted-foreground" },
};

export default async function ClienteDetallePage({
  params,
}: {
  params: { id: string };
}) {
  const [client, session] = await Promise.all([
    getClientData(params.id),
    getSession(),
  ]);

  if (!client) notFound();

  const hasSeo = client.services.includes("seo");
  const isAdmin = session?.user?.role === "ADMIN";

  const cycle = client.cycles[0];
  const cycleStatus = cycle ? CYCLE_STATUS_LABEL[cycle.status] : null;
  const pendingTasks = cycle?.tasks.filter((t) => t.status !== "DONE") ?? [];
  const criticalInsights = client.insights.filter((i) => i.severity === "critical");

  const pilotIds = env.INSIGHTS_PILOT_CLIENT_IDS
    ?.split(",").map((s) => s.trim()).filter(Boolean);
  const isPilotClient = !pilotIds || pilotIds.length === 0 || pilotIds.includes(client.id);

  return (
    <div className="min-h-full">
      <div className="p-4 sm:p-6 lg:p-8 space-y-8">
        {/* Header */}
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display font-extrabold text-[clamp(1.5rem,3vw,2.8rem)] tracking-tight leading-[1.05] text-foreground truncate">
                {client.name}
              </h1>
              <p className="font-mono text-[0.75rem] text-muted-foreground mt-1 truncate">{client.domain}</p>
            </div>
            <Link
              href={`/clientes/${client.id}/configuracion`}
              className={buttonVariants({ variant: "outline-mono", size: "sm" }) + " gap-2 shrink-0 hidden sm:inline-flex"}
            >
              <Settings className="h-3.5 w-3.5" />
              Configuración
            </Link>
            <Link
              href={`/clientes/${client.id}/configuracion`}
              className={buttonVariants({ variant: "outline-mono", size: "icon" }) + " shrink-0 sm:hidden h-8 w-8"}
              title="Configuración"
            >
              <Settings className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {cycleStatus && (
              <span className={`inline-flex items-center text-[10px] font-mono uppercase tracking-wide px-2 py-0.5 rounded-full border ${cycleStatus.color}`}>
                {cycleStatus.label}{cycle?.yearMonth ? ` · ${cycle.yearMonth}` : ""}
              </span>
            )}
            {criticalInsights.length > 0 ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wide px-2 py-0.5 rounded-full border bg-destructive/10 border-destructive/30 text-destructive">
                <AlertCircle className="h-2.5 w-2.5" />
                {criticalInsights.length} alertas
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wide px-2 py-0.5 rounded-full border bg-primary/10 border-ds-gd text-ds-green">
                <CheckCircle2 className="h-2.5 w-2.5" />
                Sin alertas
              </span>
            )}
            {pendingTasks.length > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wide px-2 py-0.5 rounded-full border bg-ds-yellow/10 border-ds-yellow/40 text-ds-yellow">
                <Clock className="h-2.5 w-2.5" />
                {pendingTasks.length} tareas
              </span>
            )}
          </div>
        </div>

        {/* SEO Dashboard — reads from snapshots, no API calls */}
        {hasSeo && (
          <DashboardPanel clientId={client.id} />
        )}

        {/* Insights */}
        {hasSeo && (
          <section>
            <div className="flex items-center gap-2.5 font-mono text-[0.7rem] text-muted-foreground uppercase tracking-[0.1em] mb-5">
              <span className="text-primary">{"//"}</span>
              <span>Insights del sistema</span>
              <span className="flex-1 h-px bg-border" />
            </div>
            <InsightCards
              insights={client.insights}
              clientId={client.id}
              isPilotClient={isPilotClient}
            />
          </section>
        )}

        {/* Operativa del mes */}
        <section>
          <div className="flex items-center gap-2.5 font-mono text-[0.7rem] text-muted-foreground uppercase tracking-[0.1em] mb-5">
            <span className="text-primary">{"//"}</span>
            <span>Operativa del mes{cycle ? ` · ${cycle.yearMonth}` : ""}</span>
            <span className="flex-1 h-px bg-border" />
            {isAdmin && cycle && (cycle.status === "ACTIVE" || cycle.status === "CLOSING") && (
              <CycleCloseButton clientId={client.id} yearMonth={cycle.yearMonth} />
            )}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Estrategia */}
            <div className="bg-card rounded-xl border border-border p-5">
              <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">Estrategia</p>
              {cycle?.focus ? (
                <>
                  <p className="text-sm font-medium text-foreground mb-2">{cycle.focus}</p>
                  {(cycle.goals ?? []).length > 0 && (
                    <ul className="space-y-1">
                      {(cycle.goals ?? []).map((g, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                          <span className="text-primary shrink-0 mt-0.5">·</span>
                          {g}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="text-xs text-muted-foreground/60">Sin estrategia para este mes.</p>
              )}
            </div>

            {/* Tareas activas */}
            <div className="bg-card rounded-xl border border-border p-5">
              <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">Tareas activas</p>
              {pendingTasks.length === 0 ? (
                <p className="text-xs text-muted-foreground/60">Sin tareas activas.</p>
              ) : (
                <ul className="space-y-2">
                  {pendingTasks.slice(0, 5).map((task) => {
                    const statusColors: Record<string, string> = {
                      IN_PROGRESS: "bg-ds-blue/10 text-ds-blue",
                      BLOCKED:     "bg-destructive/10 text-destructive",
                      PENDING:     "bg-muted text-muted-foreground",
                    };
                    const statusLabels: Record<string, string> = {
                      IN_PROGRESS: "En curso", BLOCKED: "Bloqueada", PENDING: "Pendiente",
                    };
                    return (
                      <li key={task.id} className="flex items-start gap-2">
                        <span className={`shrink-0 text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded mt-0.5 ${statusColors[task.status] ?? "bg-muted text-muted-foreground"}`}>
                          {statusLabels[task.status] ?? task.status}
                        </span>
                        <p className="text-xs font-medium text-foreground leading-tight truncate">{task.title}</p>
                      </li>
                    );
                  })}
                  {pendingTasks.length > 5 && (
                    <li className="text-xs text-primary pt-1 font-mono">+{pendingTasks.length - 5} más</li>
                  )}
                </ul>
              )}
            </div>

            {/* Hipótesis */}
            <div className="bg-card rounded-xl border border-border p-5">
              <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">Hipótesis</p>
              {(cycle?.hypotheses ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground/60">Sin hipótesis.</p>
              ) : (
                <ul className="space-y-2">
                  {(cycle?.hypotheses ?? []).slice(0, 5).map((h) => {
                    const validColors: Record<string, string> = {
                      PENDING: "bg-ds-yellow/10 text-ds-yellow",
                      VALIDATED: "bg-primary/10 text-ds-green",
                      REFUTED: "bg-destructive/10 text-destructive",
                      PARTIAL: "bg-ds-orange/10 text-ds-orange",
                    };
                    const validLabels: Record<string, string> = {
                      PENDING: "Pendiente", VALIDATED: "Validada", REFUTED: "Refutada", PARTIAL: "Parcial",
                    };
                    return (
                      <li key={h.id} className="flex items-start gap-2">
                        <span className={`shrink-0 text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded mt-0.5 ${validColors[h.validation] ?? "bg-muted text-muted-foreground"}`}>
                          {validLabels[h.validation] ?? h.validation}
                        </span>
                        <p className="text-xs text-muted-foreground leading-tight line-clamp-2">{h.statement}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
