"use client";

import { useState, useTransition, useEffect, useCallback } from "react";
import {
  Bot, User, FileText, Info,
  ChevronDown, ChevronRight, Loader2,
  Play, CheckCircle2, XCircle,
  Clock, Ban, RotateCcw, RefreshCw, Terminal,
  ExternalLink, GitMerge, Send, DollarSign, Eye, Archive, WrapText, AlertTriangle,
  ShieldCheck,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  getPlanData,
  actionExecuteTask,
  actionCompleteHumanStep,
  actionVoidTask,
  actionResetTask,
  actionArchivePlan,
  actionActivatePlan,
  actionRunWatchdog,
  actionSubmitForReview,
  actionMergePlan,
  actionPublishNextjsBlog,
  actionUploadToNotion,
  actionVerifyTask,
  actionPublishWpPlan,
  actionGetWpStagedSummary,
  actionRunPreflight,
  actionFixPreflight,
  actionRedoOutdatedTasks,
  actionReclassifyTask,
  actionSetManualTask,
  actionApproveTask,
  actionApprovePlan,
  actionRedispatchPlan,
  actionReassignTask,
  type PlanFullView,
  type PreflightCheck,
  type PlanTaskFullView,
  type PlanStepView,
  type PlanMonthOption,
} from "./actions";
import { TerminalPanel } from "./TerminalPanel";
import { ContentPreviewModal } from "./ContentPreviewModal";
import { AgentPlanView } from "./AgentPlanView";
import { AgentChatPanel } from "./AgentChatPanel";

/** Must match DECOMPOSER_VERSION in src/lib/task-templates.ts */
const CURRENT_DECOMPOSER_VERSION = "2026-11-11-v1";

// ─── Constants ──────────────────────────────────────────────────────────────

const MODE_BADGE: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  AI:     { label: "IA",      icon: Bot,      color: "text-ds-blue bg-ds-blue/10 border-ds-blue/30" },
  HYBRID: { label: "Híbrido", icon: User,     color: "text-purple-500 bg-purple-500/10 border-purple-500/30" },
  HUMAN:  { label: "Manual",  icon: User,     color: "text-orange-500 bg-orange-500/10 border-orange-500/30" },
};

const TASK_STATUS: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  PLANNING:      { label: "Generando pasos...", icon: Loader2,        color: "text-yellow-500" },
  READY:         { label: "Listo",              icon: CheckCircle2,   color: "text-green-500" },
  RUNNING:       { label: "Ejecutando...",      icon: Loader2,        color: "text-ds-blue" },
  WAITING_HUMAN: { label: "Esperando humano",   icon: Clock,          color: "text-orange-500" },
  NEEDS_DEFINITION: { label: "Sin clasificar",   icon: AlertTriangle,  color: "text-muted-foreground" },
  NEEDS_INPUT:      { label: "Faltan datos",     icon: AlertTriangle,  color: "text-yellow-500" },
  BLOCKED:          { label: "Bloqueado",        icon: XCircle,        color: "text-orange-500" },
  DONE:             { label: "Completado",       icon: CheckCircle2,   color: "text-emerald-500" },
  FAILED:           { label: "Error",            icon: XCircle,        color: "text-destructive" },
  VOIDED:           { label: "Anulado",          icon: Ban,            color: "text-muted-foreground" },
};

const STEP_STATUS: Record<string, { label: string; color: string }> = {
  PENDING:       { label: "Pendiente",     color: "text-muted-foreground" },
  RUNNING:       { label: "Ejecutando",    color: "text-ds-blue" },
  DONE:          { label: "Hecho",         color: "text-emerald-500" },
  FAILED:        { label: "Error",         color: "text-destructive" },
  WAITING_HUMAN: { label: "Pendiente",     color: "text-orange-500" },
  SKIPPED:       { label: "Omitido",       color: "text-muted-foreground" },
};

// ─── Progress helpers ───────────────────────────────────────────────────────

function taskProgress(task: PlanTaskFullView): number {
  if (task.status === "DONE") return 100;
  if (task.status === "VOIDED") return 100;
  if (task.steps.length === 0) return 0;
  const done = task.steps.filter((s) => s.status === "DONE" || s.status === "SKIPPED").length;
  return Math.round((done / task.steps.length) * 100);
}

function planProgress(tasks: PlanTaskFullView[]): number {
  if (tasks.length === 0) return 0;
  const active = tasks.filter((t) => t.status !== "VOIDED");
  if (active.length === 0) return 100;
  const done = active.filter((t) => t.status === "DONE").length;
  return Math.round((done / active.length) * 100);
}

function hasActiveWork(tasks: PlanTaskFullView[]): boolean {
  return tasks.some((t) => t.status === "RUNNING" || t.status === "PLANNING");
}

// ─── Month Selector ─────────────────────────────────────────────────────────

function MonthSelector({
  months,
  selected,
  onSelect,
}: {
  months: PlanMonthOption[];
  selected: string;
  onSelect: (m: string) => void;
}) {
  if (months.length <= 1) return null;

  return (
    <div className="flex items-center gap-2">
      <span className="font-mono text-[0.65rem] text-muted-foreground uppercase">Mes:</span>
      <select
        value={selected}
        onChange={(e) => onSelect(e.target.value)}
        className="font-mono text-xs bg-card border border-border rounded px-2 py-1 text-foreground"
      >
        {months.map((m) => (
          <option key={m.month} value={m.month}>
            {m.month} ({m.taskCount} tareas){m.status === "ARCHIVED" ? " — archivado" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

// ─── Progress Bar ───────────────────────────────────────────────────────────

function ProgressBar({ percent, size = "lg" }: { percent: number; size?: "sm" | "lg" }) {
  return (
    <div className={cn("w-full bg-muted rounded-full overflow-hidden", size === "lg" ? "h-3" : "h-1.5")}>
      <div
        className="h-full bg-gradient-to-r from-[#6366f1] via-[#3b82f6] to-[#ec4899] transition-all duration-500 ease-out rounded-full"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

// ─── Content Package Block ───────────────────────────────────────────────────

interface ContentSection { h2: string; h3s?: string[]; text: string; table?: { headers: string[]; rows: string[][] } }
interface ContentFaq { q: string; a: string }
interface ContentLink { anchor: string; url: string; context: string }
interface OptimizationWidget { section: string; widget_type: string; before: string; after: string }
interface OptimizationChange { page_title: string; page_id: number; widgets: OptimizationWidget[] }
interface ContentPackage {
  type: "content_package";
  kind: "blog" | "landing" | "optimization";
  keyword: string;
  page_title: string;
  h1: string;
  sections: ContentSection[];
  meta_title: string;
  meta_description: string;
  schema_jsonld?: Record<string, unknown>;
  internal_links?: ContentLink[];
  faq?: ContentFaq[];
  cta?: string;
  image_brief?: string;
  optimization_changes?: OptimizationChange[];
}

function CopyableBlock({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group/block relative">
      <p className="font-mono text-[0.55rem] text-indigo-400/70 mb-0.5">{label}</p>
      <div className="bg-zinc-950 rounded px-2.5 py-2">
        <pre className={cn("whitespace-pre-wrap leading-relaxed text-zinc-200", mono ? "font-mono text-[0.6rem]" : "font-sans text-xs")}>{value}</pre>
        <button
          onClick={() => { navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
          className="absolute top-1 right-1 opacity-0 group-hover/block:opacity-100 transition-opacity font-mono text-[0.5rem] bg-zinc-800 text-zinc-400 px-1.5 py-0.5 rounded hover:text-zinc-200"
        >
          {copied ? "✓" : "Copiar"}
        </button>
      </div>
    </div>
  );
}

function RetryBlockedButton({ taskId }: { taskId: string }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const handleRetry = () => {
    setError(null);
    startTransition(async () => {
      const { actionResumeBlockedTask } = await import("./actions");
      const res = await actionResumeBlockedTask(taskId);
      if (res.ok) {
        window.location.reload();
      } else {
        setError(res.error);
      }
    });
  };
  return (
    <div className="flex items-center gap-2">
      <button onClick={handleRetry} disabled={isPending}
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-6 text-[0.6rem] gap-1")}>
        {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <RefreshCw className="h-2.5 w-2.5" />}
        Reintentar
      </button>
      {error && <span className="font-mono text-[0.55rem] text-destructive">{error}</span>}
    </div>
  );
}

function SeoComparisonBlock({ seo }: { seo: { meta_title: string; meta_description: string; current_meta_title?: string; current_meta_description?: string; page_id: number; gsc_28d?: { impressions: number; clicks: number; ctr: number; position: number }; claims?: Array<{ text: string; source: string }>; unsourced_claims?: Array<{ text: string; source: string }> } }) {
  const hasCurrents = !!(seo.current_meta_title || seo.current_meta_description);
  return (
    <div className="mt-2 bg-zinc-950 rounded px-3 py-2 space-y-2 font-mono text-[0.6rem]">
      <div className="flex items-center justify-between">
        <p className="text-zinc-400 text-[0.55rem]">SEO — page_id={seo.page_id}</p>
        {seo.gsc_28d && (
          <p className="text-zinc-500 text-[0.55rem]">
            GSC 28d: {seo.gsc_28d.impressions.toLocaleString()} impr · {seo.gsc_28d.clicks} clics · CTR {seo.gsc_28d.ctr}% · pos {seo.gsc_28d.position}
          </p>
        )}
      </div>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-zinc-800">
            <th className="pb-1 pr-3 text-zinc-500"></th>
            {hasCurrents && <th className="pb-1 pr-3 text-zinc-500">Actual</th>}
            <th className="pb-1 text-zinc-500">Propuesto</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-zinc-800/50">
            <td className="py-1.5 pr-3 text-zinc-500">Title</td>
            {hasCurrents && (
              <td className="py-1.5 pr-3 text-zinc-400">
                {seo.current_meta_title || <span className="text-zinc-600">(vacio)</span>}
                <span className="text-zinc-600 ml-1">({(seo.current_meta_title ?? "").length}c)</span>
              </td>
            )}
            <td className="py-1.5 text-emerald-400">
              {seo.meta_title || <span className="text-zinc-600">(sin generar)</span>}
              <span className="text-zinc-600 ml-1">({seo.meta_title.length}c)</span>
            </td>
          </tr>
          <tr>
            <td className="py-1.5 pr-3 text-zinc-500">Desc</td>
            {hasCurrents && (
              <td className="py-1.5 pr-3 text-zinc-400">
                {seo.current_meta_description?.slice(0, 80) || <span className="text-zinc-600">(vacio)</span>}
                {(seo.current_meta_description ?? "").length > 80 && "..."}
                <span className="text-zinc-600 ml-1">({(seo.current_meta_description ?? "").length}c)</span>
              </td>
            )}
            <td className="py-1.5 text-emerald-400">
              {seo.meta_description?.slice(0, 80) || <span className="text-zinc-600">(sin generar)</span>}
              {seo.meta_description.length > 80 && "..."}
              <span className="text-zinc-600 ml-1">({seo.meta_description.length}c)</span>
            </td>
          </tr>
        </tbody>
      </table>
      {/* Claims */}
      {(seo.claims?.length ?? 0) > 0 && (
        <div className="mt-2 space-y-1">
          <p className="text-zinc-500 text-[0.55rem]">Afirmaciones ({seo.claims!.length})</p>
          {seo.claims!.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className={cn(
                "w-1.5 h-1.5 rounded-full shrink-0",
                c.source === "none" ? "bg-amber-500" : c.source === "context" ? "bg-emerald-500" : "bg-zinc-500"
              )} />
              <span className="text-zinc-300">{c.text}</span>
              <span className="text-zinc-600 text-[0.5rem]">{c.source}</span>
            </div>
          ))}
        </div>
      )}
      {(seo.unsourced_claims?.length ?? 0) > 0 && (
        <p className="mt-1 text-amber-500 text-[0.55rem]">
          ⚠ {seo.unsourced_claims!.length} afirmacion(es) sin fuente — tarea para Felix creada en Notion
        </p>
      )}
    </div>
  );
}

function ContentPackageBlock({ pkg }: { pkg: ContentPackage }) {
  const structureText = [
    `H1: ${pkg.h1}`,
    ...(pkg.sections ?? []).map((s: ContentSection) => [
      `H2: ${s.h2}`,
      ...(s.h3s ?? []).map((h3) => `  H3: ${h3}`),
    ].join("\n")),
  ].join("\n");

  const fullTextBlocks = (pkg.sections ?? []).map((s: ContentSection) =>
    [`## ${s.h2}`, ...(s.h3s ?? []).map((h: string) => `### ${h}`), s.text].join("\n")
  ).join("\n\n");

  const faqText = (pkg.faq ?? []).map((f: ContentFaq) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n");
  const linksText = (pkg.internal_links ?? []).map((l: ContentLink) => `- ${l.anchor} → ${l.url} (${l.context})`).join("\n");
  const schemaText = JSON.stringify(pkg.schema_jsonld ?? {}, null, 2);

  return (
    <div className="mt-2 border border-indigo-500/30 rounded-md bg-indigo-500/5 p-3 space-y-2.5">
      <p className="font-mono text-[0.6rem] font-semibold text-indigo-400 flex items-center gap-1.5">
        <FileText className="h-3 w-3" />
        Paquete de contenido — {pkg.kind} · {pkg.keyword}
      </p>

      <CopyableBlock label="H1" value={pkg.h1} />
      <CopyableBlock label="Estructura (H2 / H3)" value={structureText} />
      <CopyableBlock label="Meta title" value={pkg.meta_title} />
      <CopyableBlock label="Meta description" value={pkg.meta_description} />
      <CopyableBlock label="CTA" value={pkg.cta ?? ""} />

      {faqText && <CopyableBlock label={`FAQ (${pkg.faq?.length ?? 0})`} value={faqText} />}
      {linksText && <CopyableBlock label="Enlaces internos" value={linksText} />}
      {pkg.image_brief && <CopyableBlock label="Brief de imagen" value={pkg.image_brief} />}
      {schemaText !== "{}" && <CopyableBlock label="Schema JSON-LD" value={schemaText} />}

      <details className="group/content">
        <summary className="font-mono text-[0.6rem] text-indigo-400 cursor-pointer hover:underline flex items-center gap-1">
          <ChevronRight className="h-2.5 w-2.5 group-open/content:rotate-90 transition-transform" />
          Ver textos completos por sección
        </summary>
        <div className="mt-2">
          <CopyableBlock label="Contenido completo" value={fullTextBlocks} />
        </div>
      </details>

      {pkg.optimization_changes && pkg.optimization_changes.length > 0 && (
        <div className="space-y-2">
          <p className="font-mono text-[0.55rem] text-indigo-400/70 font-semibold">Cambios antes → después:</p>
          {pkg.optimization_changes.map((change: OptimizationChange, ci: number) => (
            <div key={ci} className="space-y-1.5">
              <p className="font-mono text-[0.55rem] text-zinc-400">{change.page_title}</p>
              {change.widgets.map((w: OptimizationWidget, wi: number) => (
                <div key={wi} className="bg-zinc-900 rounded p-2 space-y-1">
                  <p className="font-mono text-[0.55rem] text-zinc-500">{w.section} · {w.widget_type}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <p className="font-mono text-[0.5rem] text-red-400/70 mb-0.5">Antes:</p>
                      <div className="bg-red-950/30 rounded px-1.5 py-1">
                        <p className="font-mono text-[0.55rem] text-red-200/80 whitespace-pre-wrap">{w.before}</p>
                      </div>
                    </div>
                    <div>
                      <p className="font-mono text-[0.5rem] text-emerald-400/70 mb-0.5">Después:</p>
                      <div className="bg-emerald-950/30 rounded px-1.5 py-1 relative group/after">
                        <p className="font-mono text-[0.55rem] text-emerald-200/80 whitespace-pre-wrap">{w.after}</p>
                        <button
                          onClick={() => navigator.clipboard.writeText(w.after)}
                          className="absolute top-0.5 right-0.5 opacity-0 group-hover/after:opacity-100 font-mono text-[0.45rem] bg-zinc-800 text-zinc-400 px-1 py-0.5 rounded"
                        >
                          Copiar
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Evidence Table ─────────────────────────────────────────────────────────

function EvidenceTable({ stagedChange }: { stagedChange: unknown }) {
  const sc = stagedChange as { type?: string; rows?: Array<{ label: string; value: string; proposed?: string; source: string; date: string }> } | null;
  if (!sc || sc.type !== "evidence" || !sc.rows || sc.rows.length === 0) return null;

  return (
    <div className="space-y-1">
      <p className="font-mono text-[0.55rem] text-orange-400/70">Datos concretos ({sc.rows.length}):</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left font-mono text-[0.6rem]">
          <thead>
            <tr className="border-b border-orange-500/20">
              <th className="pb-1 pr-3 text-muted-foreground/70 font-medium">Tipo</th>
              <th className="pb-1 pr-3 text-muted-foreground/70 font-medium">Valor</th>
              {sc.rows.some(r => r.proposed) && (
                <th className="pb-1 pr-3 text-muted-foreground/70 font-medium">Propuesto</th>
              )}
              <th className="pb-1 pr-3 text-muted-foreground/70 font-medium">Fuente</th>
              <th className="pb-1 text-muted-foreground/70 font-medium">Fecha</th>
            </tr>
          </thead>
          <tbody>
            {sc.rows.map((row, i) => (
              <tr key={i} className="border-b border-border/30">
                <td className="py-1 pr-3 text-muted-foreground">{row.label}</td>
                <td className="py-1 pr-3 text-foreground break-all">{row.value}</td>
                {sc.rows!.some(r => r.proposed) && (
                  <td className="py-1 pr-3 text-orange-400">{row.proposed ?? "—"}</td>
                )}
                <td className="py-1 pr-3 text-muted-foreground/60">{row.source}</td>
                <td className="py-1 text-muted-foreground/60">{row.date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Step Row ───────────────────────────────────────────────────────────────

function StepRow({
  step,
  stepResult,
  onComplete,
  isCompleting,
  isWordPress = false,
  isActionable = true,
}: {
  step: PlanStepView;
  stepResult: string | null;
  onComplete: (stepId: string) => void;
  isCompleting: boolean;
  isWordPress?: boolean;
  /** true if this step is the first pending step (can be acted on) */
  isActionable?: boolean;
}) {
  const statusCfg = STEP_STATUS[step.status] ?? STEP_STATUS.PENDING;
  // Show "Hecho" button for HUMAN steps that are pending AND actionable (first pending step)
  // Also show for ANY step when isActionable, to allow manual completion of AI steps
  const isHumanPending = step.type === "HUMAN" && (step.status === "PENDING" || step.status === "WAITING_HUMAN") && isActionable;
  const canCompleteManually = isActionable && (step.status === "PENDING" || step.status === "WAITING_HUMAN" || step.status === "FAILED");

  return (
    <div className="flex items-start gap-2 py-1.5 px-2 rounded hover:bg-muted/30 group">
      <span className="font-mono text-[0.65rem] text-muted-foreground w-5 shrink-0 pt-0.5 text-right">
        {step.order}.
      </span>

      <span
        className={cn(
          "font-mono text-[0.6rem] px-1 py-0.5 rounded shrink-0 mt-0.5",
          step.type === "AI"
            ? "bg-ds-blue/10 text-ds-blue"
            : "bg-orange-500/10 text-orange-500"
        )}
      >
        {step.type === "AI" ? "IA" : "Manual"}
      </span>

      <div className="flex-1 min-w-0">
        <p className="text-xs text-foreground leading-snug">{step.title}</p>

        {/* Human step instructions */}
        {step.type === "HUMAN" && isHumanPending && (
          <div className="mt-1.5 bg-orange-500/5 border border-orange-500/20 rounded px-2.5 py-2 space-y-2">
            <p className="font-mono text-[0.6rem] font-semibold text-orange-400">Que hacer:</p>
            {step.acceptanceCriteria.length > 0 && (
              <ul className="space-y-0.5">
                {step.acceptanceCriteria.map((c, i) => (
                  <li key={i} className="font-mono text-[0.6rem] text-muted-foreground pl-2 border-l border-orange-500/30">
                    {c}
                  </li>
                ))}
              </ul>
            )}
            {/* Evidence table — from stagedChange.type === "evidence" */}
            <EvidenceTable stagedChange={step.stagedChange} />
            {step.prompt && (
              <div className="space-y-1">
                <p className="font-mono text-[0.55rem] text-orange-400/70">
                  {isWordPress ? "Instrucciones:" : "Prompt para la terminal:"}
                </p>
                <div className="bg-zinc-950 rounded px-2.5 py-2 relative group/prompt">
                  <pre className="font-mono text-[0.6rem] text-zinc-300 whitespace-pre-wrap leading-relaxed">{step.prompt}</pre>
                  <button
                    onClick={() => navigator.clipboard.writeText(step.prompt!)}
                    className="absolute top-1 right-1 opacity-0 group-hover/prompt:opacity-100 transition-opacity font-mono text-[0.5rem] bg-zinc-800 text-zinc-400 px-1.5 py-0.5 rounded hover:text-zinc-200"
                  >
                    Copiar
                  </button>
                </div>
              </div>
            )}
            <p className="font-mono text-[0.55rem] text-muted-foreground/60">
              {isWordPress
                ? step.prompt
                  ? "Sigue las instrucciones. Cuando termines en WordPress Admin, marca como hecho."
                  : "Haz el cambio en WordPress Admin. Cuando termines, marca como hecho."
                : step.prompt
                ? "Copia el prompt y pégalo en la terminal. Cuando termines, marca como hecho."
                : "Usa la terminal para hacer los cambios, o trabaja fuera y marca como hecho."}
            </p>
          </div>
        )}

        {/* Acceptance criteria for non-human or completed steps */}
        {!(step.type === "HUMAN" && isHumanPending) && step.acceptanceCriteria.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {step.acceptanceCriteria.map((c, i) => (
              <li key={i} className="font-mono text-[0.6rem] text-muted-foreground/70 pl-2 border-l border-border">
                {c}
              </li>
            ))}
          </ul>
        )}

        {/* Content package block — shown when AI content_package step is DONE */}
        {step.status === "DONE" &&
          (step.stagedChange as { type?: string } | null)?.type === "content_package" && (
          <ContentPackageBlock pkg={step.stagedChange as ContentPackage} />
        )}

        {/* SEO comparison — shown when seo step has stagedChange */}
        {(step.stagedChange as { type?: string } | null)?.type === "seo" && (
          <SeoComparisonBlock seo={step.stagedChange as { meta_title: string; meta_description: string; current_meta_title?: string; current_meta_description?: string; page_id: number; gsc_28d?: { impressions: number; clicks: number; ctr: number; position: number }; claims?: Array<{ text: string; source: string }>; unsourced_claims?: Array<{ text: string; source: string }> }} />
        )}

        {/* Keyword research table — shown when keyword_research step is DONE */}
        {step.status === "DONE" &&
          (step.stagedChange as { type?: string } | null)?.type === "keyword_research" && (
          <KeywordResearchTable data={step.stagedChange as KeywordResearchStaged} />
        )}

        {/* Step result (from AI step runs) — expandable */}
        {stepResult && step.status === "DONE" &&
          (step.stagedChange as { type?: string } | null)?.type !== "content_package" && (
          <details className="mt-2 group/result">
            <summary className="font-mono text-[0.6rem] text-ds-blue cursor-pointer hover:underline flex items-center gap-1">
              <ChevronRight className="h-2.5 w-2.5 group-open/result:rotate-90 transition-transform" />
              Ver resultado del agente
            </summary>
            <div className="mt-1 bg-muted/20 rounded px-3 py-2 max-h-[300px] overflow-y-auto">
              <pre className="font-mono text-[0.6rem] text-muted-foreground whitespace-pre-wrap leading-relaxed">{stepResult}</pre>
            </div>
          </details>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <span className={cn("font-mono text-[0.6rem]", statusCfg.color)}>
          {statusCfg.label}
        </span>

        {/* HUMAN step: "Hecho" button */}
        {isHumanPending && (
          <button
            onClick={() => onComplete(step.id)}
            disabled={isCompleting}
            className={cn(
              buttonVariants({ variant: "default", size: "sm" }),
              "h-6 text-[0.6rem] px-2 gap-1"
            )}
          >
            {isCompleting ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
            ) : (
              <><CheckCircle2 className="h-2.5 w-2.5" /> Hecho</>
            )}
          </button>
        )}

        {/* AI/failed step: "Completar manual" button */}
        {!isHumanPending && canCompleteManually && step.type === "AI" && (
          <button
            onClick={() => onComplete(step.id)}
            disabled={isCompleting}
            className={cn(
              buttonVariants({ variant: "outline-mono", size: "sm" }),
              "h-6 text-[0.55rem] px-2 gap-1 text-muted-foreground"
            )}
            title="Marcar como completado manualmente"
          >
            {isCompleting ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
            ) : (
              <><CheckCircle2 className="h-2.5 w-2.5" /> Manual</>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Keyword Research Table ──────────────────────────────────────────────────

interface KeywordResearchStaged {
  type: "keyword_research";
  rows: Array<{
    keyword: string;
    category: string;
    searchVolume: number | null;
    keywordDifficulty: number | null;
    cpc: number | null;
    intent: string | null;
    gscClicks: number;
    gscImpressions: number;
    gscPosition: number | null;
    targetUrl: string | null;
    priority: number;
  }>;
  criteria: { total: number };
  costUsd: number;
}

function KeywordResearchTable({ data }: { data: KeywordResearchStaged }) {
  const sorted = [...data.rows].sort((a, b) => a.priority - b.priority);
  return (
    <div className="mt-2 border border-border rounded overflow-hidden">
      <div className="px-3 py-2 bg-muted/20 flex items-center justify-between">
        <span className="font-mono text-[0.6rem] uppercase tracking-wider text-muted-foreground">
          Keywords seleccionadas ({data.rows.length}/{data.criteria.total})
        </span>
        <span className="font-mono text-[0.55rem] text-muted-foreground">
          ${data.costUsd.toFixed(4)}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[0.65rem] font-mono">
          <thead>
            <tr className="border-b border-border bg-muted/10">
              <th className="px-2 py-1.5 text-left text-muted-foreground">P</th>
              <th className="px-2 py-1.5 text-left text-muted-foreground">Keyword</th>
              <th className="px-2 py-1.5 text-left text-muted-foreground">Cat.</th>
              <th className="px-2 py-1.5 text-right text-muted-foreground">Vol</th>
              <th className="px-2 py-1.5 text-right text-muted-foreground">KD</th>
              <th className="px-2 py-1.5 text-right text-muted-foreground">GSC</th>
              <th className="px-2 py-1.5 text-left text-muted-foreground">URL</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, i) => (
              <tr key={i} className="border-b border-border/50 hover:bg-muted/10">
                <td className="px-2 py-1 text-muted-foreground">{row.priority}</td>
                <td className="px-2 py-1 font-medium text-foreground">{row.keyword}</td>
                <td className="px-2 py-1 text-muted-foreground">{row.category}</td>
                <td className="px-2 py-1 text-right">{row.searchVolume?.toLocaleString() ?? "—"}</td>
                <td className="px-2 py-1 text-right">
                  <span className={
                    (row.keywordDifficulty ?? 100) <= 30 ? "text-emerald-500" :
                    (row.keywordDifficulty ?? 100) <= 60 ? "text-yellow-500" : "text-destructive"
                  }>
                    {row.keywordDifficulty ?? "—"}
                  </span>
                </td>
                <td className="px-2 py-1 text-right text-muted-foreground">
                  {row.gscClicks > 0 ? `${row.gscClicks}c/${row.gscImpressions}i` : "—"}
                </td>
                <td className="px-2 py-1 text-muted-foreground truncate max-w-[200px]">
                  {row.targetUrl ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Next.js Blog Publish Block ─────────────────────────────────────────────

// ─── Needs Definition Card ───────────────────────────────────────────────────

function NeedsDefinitionCard({ task }: { task: PlanTaskFullView }) {
  const [isPending, startTransition] = useTransition();
  const [selectedType, setSelectedType] = useState("");
  const [manualInstructions, setManualInstructions] = useState("");
  const [splitObjectives, setSplitObjectives] = useState(["", ""]);
  const [voidReason, setVoidReason] = useState("");
  const [mode, setMode] = useState<"select" | "manual" | "split" | "void">("select");
  const [actionError, setActionError] = useState<string | null>(null);

  const meta = task.classificationMeta as { candidates?: Array<{ actionType: string; reason: string }> } | null;

  const handleResult = (res: { ok: boolean; error?: string }) => {
    if (res.ok) window.location.reload();
    else setActionError(("error" in res ? res.error : "Error desconocido") ?? "Error");
  };

  const handleReclassify = () => {
    if (!selectedType) return;
    setActionError(null);
    startTransition(async () => handleResult(await actionReclassifyTask(task.id, selectedType)));
  };

  const handleManual = () => {
    if (!manualInstructions.trim()) return;
    setActionError(null);
    startTransition(async () => handleResult(await actionSetManualTask(task.id, manualInstructions)));
  };

  const handleSplit = () => {
    const valid = splitObjectives.filter((o) => o.trim().length > 0);
    if (valid.length < 2) return;
    setActionError(null);
    startTransition(async () => {
      const { actionSplitTask } = await import("./actions");
      handleResult(await actionSplitTask(task.id, valid));
    });
  };

  const handleVoid = () => {
    if (!confirm("¿Anular esta tarea? No se puede deshacer.")) return;
    setActionError(null);
    startTransition(async () => {
      const { actionVoidNeedsDefinition } = await import("./actions");
      handleResult(await actionVoidNeedsDefinition(task.id, voidReason));
    });
  };

  return (
    <div className="border-t border-border bg-muted/10 px-4 py-3 space-y-3">
      <p className="font-mono text-[0.65rem] text-muted-foreground">
        Esta tarea no se pudo clasificar automáticamente. Elige una opción:
      </p>
      {actionError && <p className="font-mono text-[0.6rem] text-destructive">{actionError}</p>}

      {meta?.candidates && meta.candidates.length > 0 && (
        <div className="space-y-1">
          <p className="font-mono text-[0.6rem] text-muted-foreground">Candidatos más cercanos:</p>
          {meta.candidates.map((c, i) => (
            <div key={i} className="font-mono text-[0.6rem] flex items-center gap-2">
              <span className="text-primary font-semibold">{c.actionType}</span>
              <span className="text-muted-foreground">— {c.reason}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        <button onClick={() => setMode("select")}
          className={cn("font-mono text-[0.6rem] px-2 py-1 rounded border", mode === "select" ? "bg-primary/10 border-primary/40 text-primary" : "border-border text-muted-foreground")}>
          Reclasificar
        </button>
        <button onClick={() => setMode("manual")}
          className={cn("font-mono text-[0.6rem] px-2 py-1 rounded border", mode === "manual" ? "bg-primary/10 border-primary/40 text-primary" : "border-border text-muted-foreground")}>
          Manual libre
        </button>
        <button onClick={() => setMode("split")}
          className={cn("font-mono text-[0.6rem] px-2 py-1 rounded border", mode === "split" ? "bg-amber-500/10 border-amber-500/40 text-amber-500" : "border-border text-muted-foreground")}>
          Dividir
        </button>
        <button onClick={() => setMode("void")}
          className={cn("font-mono text-[0.6rem] px-2 py-1 rounded border", mode === "void" ? "bg-red-500/10 border-red-500/40 text-red-500" : "border-border text-muted-foreground")}>
          Anular
        </button>
      </div>

      {mode === "select" && (
        <div className="flex gap-2 items-end">
          <select value={selectedType} onChange={(e) => setSelectedType(e.target.value)}
            className="font-mono text-[0.65rem] border border-border rounded px-2 py-1 bg-card flex-1">
            <option value="">Seleccionar actionType...</option>
            <option value="create_blog">create_blog — Blog</option>
            <option value="update_meta">update_meta — Meta tags</option>
            <option value="create_landing">create_landing — Landing</option>
            <option value="schema">schema — JSON-LD</option>
            <option value="internal_links">internal_links — Enlaces internos</option>
            <option value="edit_page_text">edit_page_text — Editar texto</option>
            <option value="keyword_research">keyword_research — Keywords</option>
            <option value="fix_redirect">fix_redirect — Redirección</option>
            <option value="fix_headings">fix_headings — Encabezados</option>
            <option value="fix_broken_links">fix_broken_links — Enlaces rotos</option>
            <option value="verify_indexation">verify_indexation — Indexación</option>
            <option value="verify_analytics">verify_analytics — Analytics</option>
            <option value="add_faq">add_faq — FAQ</option>
            <option value="refresh_content">refresh_content — Actualizar contenido</option>
            <option value="configure_canonical">configure_canonical — Canonical</option>
            <option value="configure_robots">configure_robots — Robots.txt</option>
            <option value="configure_sitemap">configure_sitemap — Sitemap</option>
            <option value="optimize_alt_text">optimize_alt_text — Alt text</option>
            <option value="optimize_images">optimize_images — Imágenes</option>
            <option value="improve_speed">improve_speed — Velocidad</option>
            <option value="aeo_readiness">aeo_readiness — AEO</option>
            <option value="add_image">add_image — Imagen</option>
            <option value="add_human_evidence">add_human_evidence — Evidencia humana</option>
            <option value="security_fix">security_fix — Seguridad</option>
            <option value="setup_gbp">setup_gbp — Google Business</option>
            <option value="link_building">link_building — Link building</option>
            <option value="audit_duplicate">audit_duplicate — Duplicados</option>
            <option value="merge_content">merge_content — Fusionar contenido</option>
          </select>
          <button onClick={handleReclassify} disabled={isPending || !selectedType}
            className={cn(buttonVariants({ variant: "default", size: "sm" }), "h-7 text-[0.6rem]")}>
            {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : "Aplicar"}
          </button>
        </div>
      )}

      {mode === "manual" && (
        <div className="space-y-2">
          <textarea value={manualInstructions} onChange={(e) => setManualInstructions(e.target.value)}
            placeholder="Instrucciones para el equipo..."
            className="w-full font-mono text-[0.65rem] border border-border rounded px-2 py-1.5 bg-card min-h-[60px]" />
          <button onClick={handleManual} disabled={isPending || !manualInstructions.trim()}
            className={cn(buttonVariants({ variant: "default", size: "sm" }), "h-7 text-[0.6rem]")}>
            {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : "Crear paso manual"}
          </button>
        </div>
      )}

      {mode === "split" && (
        <div className="space-y-2">
          <p className="font-mono text-[0.55rem] text-muted-foreground">
            Escribe un objetivo por sub-tarea (min. 2, max. 5). Cada una se clasifica independientemente.
          </p>
          {splitObjectives.map((obj, i) => (
            <input key={i} value={obj}
              onChange={(e) => { const arr = [...splitObjectives]; arr[i] = e.target.value; setSplitObjectives(arr); }}
              placeholder={`Objetivo ${i + 1}...`}
              className="w-full font-mono text-[0.65rem] border border-border rounded px-2 py-1 bg-card" />
          ))}
          <div className="flex gap-2">
            {splitObjectives.length < 5 && (
              <button onClick={() => setSplitObjectives([...splitObjectives, ""])}
                className="font-mono text-[0.55rem] text-muted-foreground hover:text-foreground">
                + Agregar
              </button>
            )}
            <button onClick={handleSplit}
              disabled={isPending || splitObjectives.filter((o) => o.trim()).length < 2}
              className={cn(buttonVariants({ variant: "default", size: "sm" }), "h-7 text-[0.6rem]")}>
              {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : "Dividir"}
            </button>
          </div>
        </div>
      )}

      {mode === "void" && (
        <div className="space-y-2">
          <input value={voidReason} onChange={(e) => setVoidReason(e.target.value)}
            placeholder="Razón (opcional)..."
            className="w-full font-mono text-[0.65rem] border border-red-500/30 rounded px-2 py-1 bg-card" />
          <button onClick={handleVoid} disabled={isPending}
            className={cn(buttonVariants({ variant: "destructive", size: "sm" }), "h-7 text-[0.6rem]")}>
            {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : "Anular tarea"}
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Redo Outdated Tasks Banner ──────────────────────────────────────────────

function RedoOutdatedBanner({ planId, outdatedCount }: { planId: string; outdatedCount: number }) {
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{ redone: number } | null>(null);

  const handleRedo = () => {
    if (!confirm(`¿Rehacer ${outdatedCount} tarea(s) con reglas obsoletas? Se eliminarán los pasos actuales y se regenerarán.`)) return;
    startTransition(async () => {
      const res = await actionRedoOutdatedTasks(planId);
      if (res.ok) {
        setResult({ redone: res.redone });
        setTimeout(() => window.location.reload(), 2000);
      }
    });
  };

  if (result) {
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4">
        <p className="text-sm text-emerald-600">
          ✓ {result.redone} tarea(s) re-encoladas para descomposición. Recargando...
        </p>
      </div>
    );
  }

  return (
    <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-4 flex items-center justify-between">
      <div>
        <p className="text-sm font-semibold text-foreground flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-yellow-500" />
          {outdatedCount} tarea(s) con reglas obsoletas
        </p>
        <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
          Fueron generadas con reglas anteriores que pueden causar errores. Rehacerlas las descompone correctamente.
        </p>
      </div>
      <button
        onClick={handleRedo}
        disabled={isPending}
        className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5 shrink-0")}
      >
        {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
        Rehacer todas
      </button>
    </div>
  );
}

// ─── Plan Preflight ─────────────────────────────────────────────────────────

function PlanPreflight({ clientId, onAllPassed }: { clientId: string; onAllPassed: () => void }) {
  const [isPending, startTransition] = useTransition();
  const [checks, setChecks] = useState<PreflightCheck[] | null>(null);
  const [allPassed, setAllPassed] = useState(false);
  const [fixValues, setFixValues] = useState<Record<string, string>>({});
  const [fixError, setFixError] = useState<string | null>(null);

  const runChecks = useCallback(() => {
    startTransition(async () => {
      const res = await actionRunPreflight(clientId);
      if (res.ok) {
        setChecks(res.checks);
        setAllPassed(res.allPassed);
        if (res.allPassed) onAllPassed();
      }
    });
  }, [clientId, onAllPassed]);

  // Auto-run on mount
  useEffect(() => { runChecks(); }, [runChecks]);

  const handleFix = (checkId: string, fixAction: string) => {
    const value = fixValues[checkId] ?? "";
    setFixError(null);
    startTransition(async () => {
      const res = await actionFixPreflight(clientId, fixAction, value);
      if (!res.ok) {
        setFixError(res.error);
      } else {
        runChecks(); // re-verify
      }
    });
  };

  if (checks === null) {
    return (
      <div className="bg-muted/20 border border-border rounded-xl px-4 py-3 flex items-center gap-2">
        <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
        <span className="font-mono text-[0.65rem] text-muted-foreground">Verificando configuración...</span>
      </div>
    );
  }

  if (allPassed) return null; // All good, no banner needed

  return (
    <div className="bg-yellow-500/5 border border-yellow-500/30 rounded-xl p-4 space-y-3">
      <p className="text-sm font-semibold text-foreground flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 text-yellow-500" />
        Configuración pendiente
      </p>
      <div className="space-y-2">
        {checks.map((check) => (
          <div key={check.id} className="flex items-start gap-2">
            <span className={cn(
              "font-mono text-[0.65rem] mt-0.5",
              check.status === "pass" ? "text-emerald-500" : "text-yellow-500"
            )}>
              {check.status === "pass" ? "✓" : "✗"}
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-mono text-[0.65rem] text-foreground">{check.label}</p>
              <p className="font-mono text-[0.55rem] text-muted-foreground">{check.detail}</p>

              {/* Inline fix controls */}
              {check.status === "fail" && check.fixAction === "set_platform" && (
                <div className="flex items-center gap-2 mt-1">
                  <select
                    className="font-mono text-[0.65rem] border border-border rounded px-2 py-1 bg-card"
                    value={fixValues[check.id] ?? ""}
                    onChange={(e) => setFixValues((v) => ({ ...v, [check.id]: e.target.value }))}
                  >
                    <option value="">Seleccionar...</option>
                    <option value="WORDPRESS">WordPress</option>
                    <option value="NEXTJS">Next.js</option>
                  </select>
                  <button
                    onClick={() => handleFix(check.id, check.fixAction!)}
                    disabled={isPending || !fixValues[check.id]}
                    className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "h-6 text-[0.6rem]")}
                  >
                    {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : "Guardar"}
                  </button>
                </div>
              )}

              {check.status === "fail" && check.fixAction === "set_url" && (
                <div className="flex items-center gap-2 mt-1">
                  <input
                    type="text"
                    placeholder="https://ejemplo.com"
                    className="font-mono text-[0.65rem] border border-border rounded px-2 py-1 bg-card flex-1"
                    value={fixValues[check.id] ?? ""}
                    onChange={(e) => setFixValues((v) => ({ ...v, [check.id]: e.target.value }))}
                  />
                  <button
                    onClick={() => handleFix(check.id, check.fixAction!)}
                    disabled={isPending || !fixValues[check.id]}
                    className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "h-6 text-[0.6rem]")}
                  >
                    {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : "Guardar"}
                  </button>
                </div>
              )}

              {check.status === "fail" && check.fixAction === "set_repo" && (
                <div className="flex items-center gap-2 mt-1">
                  <input
                    type="text"
                    placeholder="owner/repo-name"
                    className="font-mono text-[0.65rem] border border-border rounded px-2 py-1 bg-card flex-1"
                    value={fixValues[check.id] ?? ""}
                    onChange={(e) => setFixValues((v) => ({ ...v, [check.id]: e.target.value }))}
                  />
                  <button
                    onClick={() => handleFix(check.id, check.fixAction!)}
                    disabled={isPending || !fixValues[check.id]}
                    className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "h-6 text-[0.6rem]")}
                  >
                    {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : "Guardar"}
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      {fixError && <p className="font-mono text-[0.6rem] text-destructive">{fixError}</p>}
      <button
        onClick={runChecks}
        disabled={isPending}
        className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}
      >
        {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
        Verificar de nuevo
      </button>
    </div>
  );
}

// ─── WP Publish Button ──────────────────────────────────────────────────────

function WpPublishButton({ planId, isArchived = false }: { planId: string; isArchived?: boolean }) {
  const [isPending, startTransition] = useTransition();
  const [stage, setStage] = useState<"idle" | "preview" | "done">("idle");
  const [preview, setPreview] = useState<Array<{ taskTitle: string; stepTitle: string; type: string; detail: string }>>([]);
  const [result, setResult] = useState<{ metaApplied: number; elementorApplied: number; skipped: number; failed: number; details: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = () => {
    setError(null);
    startTransition(async () => {
      const res = await actionGetWpStagedSummary(planId);
      if (!res.ok) { setError(res.error); return; }
      if (res.changes.length === 0) { setError("No hay cambios pendientes de aplicar."); return; }
      setPreview(res.changes);
      setStage("preview");
    });
  };

  const doPublish = () => {
    setError(null);
    startTransition(async () => {
      const res = await actionPublishWpPlan(planId);
      if (!res.ok) { setError(res.error); return; }
      setResult(res);
      setStage("done");
    });
  };

  if (stage === "done" && result) {
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 space-y-2">
        <p className="text-sm font-semibold text-emerald-600 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> Publicado en WordPress
        </p>
        <div className="font-mono text-[0.6rem] text-muted-foreground space-y-0.5">
          <p>Meta tags aplicados: {result.metaApplied}</p>
          <p>Elementor aplicados: {result.elementorApplied}</p>
          {result.skipped > 0 && <p>Omitidos (blogs/borradores): {result.skipped}</p>}
          {result.failed > 0 && <p className="text-destructive">Fallidos: {result.failed}</p>}
        </div>
        {result.details.length > 0 && (
          <details className="mt-1">
            <summary className="font-mono text-[0.55rem] text-ds-blue cursor-pointer">Detalle por cambio</summary>
            <ul className="mt-1 space-y-0.5 font-mono text-[0.55rem] text-muted-foreground">
              {result.details.map((d, i) => <li key={i}>{d}</li>)}
            </ul>
          </details>
        )}
      </div>
    );
  }

  if (stage === "preview") {
    return (
      <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-4 space-y-3">
        <p className="text-sm font-semibold text-foreground">Cambios a aplicar en WordPress</p>
        <div className="space-y-1 max-h-[200px] overflow-y-auto">
          {preview.map((c, i) => (
            <div key={i} className="font-mono text-[0.6rem] flex items-start gap-2 py-0.5">
              <span className={`shrink-0 px-1.5 py-0.5 rounded text-[0.55rem] ${
                c.type === "Meta tags" ? "bg-primary/10 text-primary" :
                c.type === "Elementor" ? "bg-ds-blue/10 text-ds-blue" :
                "bg-muted text-muted-foreground"
              }`}>{c.type}</span>
              <span className="text-muted-foreground">{c.detail}</span>
            </div>
          ))}
        </div>
        {error && <p className="font-mono text-[0.6rem] text-destructive">{error}</p>}
        <div className="flex gap-2">
          <button onClick={doPublish} disabled={isPending}
            className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}>
            {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
            Confirmar y publicar
          </button>
          <button onClick={() => setStage("idle")}
            className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }))}>
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {error && <p className="font-mono text-[0.6rem] text-destructive mb-1">{error}</p>}
      <button onClick={loadPreview} disabled={isPending}
        className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}>
        {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
        {isArchived ? "Publicar cambios pendientes" : "Publicar en WordPress"}
      </button>
    </div>
  );
}

// ─── Verify Task Button ─────────────────────────────────────────────────────

function VerifyTaskButton({ taskId }: { taskId: string }) {
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{
    checks: Array<{ label: string; url: string; status: string; detail: string }>;
    allPassed: boolean;
  } | null>(null);

  const handleVerify = () => {
    setResult(null);
    startTransition(async () => {
      const res = await actionVerifyTask(taskId);
      if (res.ok) {
        setResult({ checks: res.checks, allPassed: res.allPassed });
      }
    });
  };

  if (result) {
    return (
      <div className="w-full mt-1">
        <div className="bg-muted/20 rounded px-2 py-1.5 space-y-0.5">
          {result.checks.map((check, i) => (
            <div key={i} className="font-mono text-[0.6rem] flex items-center gap-1.5">
              <span className={
                check.status === "pass" ? "text-emerald-500" :
                check.status === "warn" ? "text-yellow-500" :
                check.status === "skip" ? "text-muted-foreground" :
                "text-destructive"
              }>
                {check.status === "pass" ? "✓" : check.status === "warn" ? "⚠" : check.status === "skip" ? "—" : "✗"}
              </span>
              <span className="text-muted-foreground">{check.label}:</span>
              <span className="text-foreground truncate">{check.detail}</span>
            </div>
          ))}
          {result.allPassed && (
            <p className="font-mono text-[0.55rem] text-emerald-500 pt-0.5">Todo verificado correctamente</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <button
      onClick={handleVerify}
      disabled={isPending}
      className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}
    >
      {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
      Verificar
    </button>
  );
}

// ─── Notion Upload Button ───────────────────────────────────────────────────

function NotionUploadButton({ planId }: { planId: string }) {
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{
    bitacoraCount: number;
    bitacoraFailed: string[];
    bitacoraTotal: number;
    estrategia: { url: string; wasUpdate: boolean } | null;
    estrategiaError: string | null;
    draftSaved: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleUpload = () => {
    setError(null);
    setResult(null);
    startTransition(async () => {
      const res = await actionUploadToNotion(planId);
      if (!res.ok) {
        setError(res.error);
      } else {
        setResult(res);
      }
    });
  };

  const hasErrors = result && (result.bitacoraFailed.length > 0 || result.estrategiaError);
  const allSuccess = result && !hasErrors;

  if (result) {
    return (
      <div className="text-right space-y-1">
        {/* Bitácora status */}
        <p className={cn("font-mono text-[0.6rem]", result.bitacoraFailed.length > 0 ? "text-yellow-600" : "text-emerald-600")}>
          Bitácora: {result.bitacoraCount}/{result.bitacoraTotal}
          {result.bitacoraFailed.length > 0 && ` (${result.bitacoraFailed.length} fallidas)`}
        </p>

        {/* Estrategia status */}
        {result.estrategia ? (
          <p className="font-mono text-[0.6rem] text-emerald-600">
            <a href={result.estrategia.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-emerald-500">
              Estrategia {result.estrategia.wasUpdate ? "ya existía" : "creada"} ↗
            </a>
          </p>
        ) : result.estrategiaError ? (
          <p className="font-mono text-[0.55rem] text-destructive">{result.estrategiaError}</p>
        ) : null}

        {/* Failed bitácora details */}
        {result.bitacoraFailed.length > 0 && (
          <p className="font-mono text-[0.55rem] text-yellow-600">
            Fallidas: {result.bitacoraFailed.join(", ")}
          </p>
        )}

        {/* Draft saved notice */}
        {result.draftSaved && hasErrors && (
          <p className="font-mono text-[0.55rem] text-muted-foreground">
            Borrador guardado — puedes reintentar sin perder datos.
          </p>
        )}

        {/* Retry button if there were errors */}
        {hasErrors && (
          <button
            onClick={handleUpload}
            disabled={isPending}
            className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1 mt-1 h-6 text-[0.6rem]")}
          >
            {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <RefreshCw className="h-2.5 w-2.5" />}
            Reintentar
          </button>
        )}

        {allSuccess && (
          <p className="font-mono text-[0.55rem] text-emerald-500">✓ Todo cargado correctamente</p>
        )}
      </div>
    );
  }

  return (
    <div>
      {error && <p className="font-mono text-[0.6rem] text-destructive mb-1">{error}</p>}
      <button
        onClick={handleUpload}
        disabled={isPending}
        className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}
      >
        {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
        Cargar a Notion
      </button>
    </div>
  );
}

function NextjsBlogPublishBlock({ task }: { task: PlanTaskFullView }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const blogStep = task.steps.find(
    (s) => (s.stagedChange as { type?: string } | null)?.type === "nextjs_blog"
  );
  if (!blogStep) return null;

  const staged = blogStep.stagedChange as {
    type: "nextjs_blog";
    titulo: string;
    slug: string;
    categoria: string;
    tags: string[];
    extracto: string;
    cuerpo: string;
    autor: string;
  };

  const handlePublish = () => {
    setError(null);
    startTransition(async () => {
      const result = await actionPublishNextjsBlog(task.id);
      if (!result.ok) {
        setError(result.error);
      } else {
        setSuccess(`Publicado: ${result.url} (sha: ${result.sha.slice(0, 7)})`);
      }
    });
  };

  return (
    <div className="border-t border-border">
      <div className="px-4 py-3 bg-emerald-500/5">
        <p className="font-mono text-[0.6rem] uppercase tracking-wider text-emerald-600 mb-2">
          Artículo listo para publicar
        </p>
        <div className="space-y-1 mb-3">
          <p className="text-sm font-semibold">{staged.titulo}</p>
          <p className="font-mono text-[0.65rem] text-muted-foreground">
            /blog/{staged.slug} · {staged.categoria} · {staged.autor}
          </p>
          {staged.tags.length > 0 && (
            <div className="flex gap-1 flex-wrap">
              {staged.tags.map((tag) => (
                <span key={tag} className="font-mono text-[0.55rem] px-1.5 py-0.5 bg-muted rounded">
                  {tag}
                </span>
              ))}
            </div>
          )}
          <p className="text-[0.7rem] text-muted-foreground mt-1">{staged.extracto}</p>
          <details className="mt-2">
            <summary className="font-mono text-[0.6rem] text-ds-blue cursor-pointer hover:underline">
              Ver cuerpo del artículo ({staged.cuerpo.length} chars)
            </summary>
            <pre className="mt-1 text-[0.65rem] text-muted-foreground whitespace-pre-wrap max-h-60 overflow-y-auto bg-muted/30 p-2 rounded">
              {staged.cuerpo}
            </pre>
          </details>
        </div>

        {error && (
          <p className="font-mono text-[0.65rem] text-destructive mb-2">{error}</p>
        )}
        {success && (
          <p className="font-mono text-[0.65rem] text-emerald-600 mb-2">{success}</p>
        )}

        {!success && (
          <button
            onClick={handlePublish}
            disabled={isPending}
            className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}
          >
            {isPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <><Send className="h-3 w-3" /> Publicar en main</>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Task Card ──────────────────────────────────────────────────────────────

function TaskCard({
  task,
  planPreviewUrl,
  isWordPress,
  onExecute,
  onVoid,
  onRetry,
  onRedo,
  onCompleteStep,
  onApproveTask,
  isActing,
}: {
  task: PlanTaskFullView;
  planPreviewUrl?: string | null;
  isWordPress?: boolean;
  onExecute: (taskId: string) => void;
  onVoid: (taskId: string) => void;
  onRetry: (taskId: string) => void;
  onRedo: (taskId: string) => void;
  onCompleteStep: (stepId: string) => void;
  onApproveTask: (taskId: string) => void;
  isActing: boolean;
}) {
  const [open, setOpen] = useState(
    task.status === "RUNNING" || task.status === "WAITING_HUMAN"
  );
  const [showContentPreview, setShowContentPreview] = useState(false);
  const statusCfg = TASK_STATUS[task.status] ?? TASK_STATUS.PLANNING;
  const StatusIcon = statusCfg.icon;
  const badge = MODE_BADGE[task.mode] ?? MODE_BADGE.HUMAN;
  const BadgeIcon = badge.icon;
  const progress = taskProgress(task);
  const isVoided = task.status === "VOIDED";
  const isOutdatedVersion = task.generatorVersion !== null
    && task.generatorVersion !== CURRENT_DECOMPOSER_VERSION
    && task.status !== "DONE" && task.status !== "VOIDED";

  return (
    <div
      className={cn(
        "bg-card rounded-xl border overflow-hidden transition-colors",
        task.status === "RUNNING" ? "border-ds-blue/40" :
        task.status === "DONE" ? "border-emerald-500/30" :
        task.status === "FAILED" ? "border-destructive/30" :
        task.status === "VOIDED" ? "border-border opacity-60" :
        "border-border"
      )}
    >
      {/* Header */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left flex items-center gap-3 p-4 hover:bg-muted/20 transition-colors"
      >
        <StatusIcon
          className={cn(
            "h-4 w-4 shrink-0",
            statusCfg.color,
            (task.status === "PLANNING" || task.status === "RUNNING") && "animate-spin"
          )}
        />

        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2 flex-wrap">
            <span className="text-sm font-semibold text-foreground leading-snug">
              {task.title}
            </span>
            <span className={cn("font-mono text-[0.6rem] uppercase px-1.5 py-0.5 rounded border flex items-center gap-0.5", badge.color)}>
              <BadgeIcon className="h-2.5 w-2.5" />
              {badge.label}
              {task.modeReason && (
                <span title={task.modeReason} className="cursor-help leading-none">
                  <Info className="h-2.5 w-2.5 opacity-60" />
                </span>
              )}
            </span>
            <span className="font-mono text-[0.6rem] text-muted-foreground bg-muted/50 rounded px-1.5 py-0.5">
              {task.category}
            </span>
            {task.actionType && (
              <span className="font-mono text-[0.6rem] text-primary border border-primary/30 rounded px-1.5 py-0.5">
                {task.actionType}
              </span>
            )}
            {task.approvedBy && (
              <span className="font-mono text-[0.6rem] text-emerald-600 bg-emerald-500/10 border border-emerald-500/30 rounded px-1.5 py-0.5 flex items-center gap-0.5">
                <ShieldCheck className="h-2.5 w-2.5" />
                {task.approvedBy}
              </span>
            )}
          </div>
          {task.steps.length > 0 && (
            <div className="mt-2 flex items-center gap-2">
              <ProgressBar percent={progress} size="sm" />
              <span className="font-mono text-[0.6rem] text-muted-foreground shrink-0">
                {progress}%
              </span>
            </div>
          )}
        </div>

        <span className={cn("font-mono text-[0.65rem] shrink-0", statusCfg.color)}>
          {statusCfg.label}
        </span>

        {task.steps.length > 0 && (
          open
            ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        )}
      </button>

      {/* Expanded content */}
      {open && (
        <div className="border-t border-border">
          {/* NEEDS_DEFINITION card */}
          {task.status === "NEEDS_DEFINITION" && <NeedsDefinitionCard task={task} />}

          {/* BLOCKED card */}
          {task.status === "BLOCKED" && task.blockedReason && (
            <div className="px-4 py-3 bg-orange-500/10 border-b border-orange-500/20 space-y-2">
              <p className="font-mono text-[0.65rem] text-orange-600 font-semibold">Bloqueado: {task.blockedReason}</p>
              {task.remedy && <p className="font-mono text-[0.6rem] text-muted-foreground">Remedio: {task.remedy}</p>}
              <RetryBlockedButton taskId={task.id} />
            </div>
          )}

          {/* NEEDS_INPUT card */}
          {task.status === "NEEDS_INPUT" && (
            <div className="px-4 py-3 bg-yellow-500/10 border-b border-yellow-500/20">
              <p className="font-mono text-[0.65rem] text-yellow-600">Faltan datos de entrada para ejecutar esta tarea.</p>
            </div>
          )}

          {/* Outdated version warning */}
          {isOutdatedVersion && (
            <div className="px-4 py-2 bg-yellow-500/10 border-b border-yellow-500/20 flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-yellow-500 shrink-0" />
              <span className="font-mono text-[0.65rem] text-yellow-600 flex-1">
                Generada con reglas anteriores ({task.generatorVersion ?? "sin versión"})
              </span>
              <button
                onClick={() => onRedo(task.id)}
                disabled={isActing}
                className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1 text-yellow-600 border-yellow-500/30 h-6 text-[0.6rem]")}
              >
                <RefreshCw className="h-2.5 w-2.5" /> Rehacer
              </button>
            </div>
          )}

          {/* Objective */}
          <div className="px-4 py-3 bg-muted/10">
            <p className="font-mono text-[0.65rem] text-muted-foreground leading-relaxed">
              {task.objective}
            </p>
          </div>

          {/* Steps */}
          {task.steps.length > 0 && (
            <div className="px-2 py-2 space-y-0.5">
              <p className="font-mono text-[0.6rem] uppercase tracking-wider text-muted-foreground/60 px-2 pb-1">
                Pasos ({task.steps.filter((s) => s.status === "DONE").length}/{task.steps.length})
              </p>
              {(() => {
                const firstPendingIdx = task.steps.findIndex(
                  (s) => s.status !== "DONE" && s.status !== "SKIPPED"
                );
                return task.steps.map((step, idx) => {
                  const stepRun = task.runs.find((r) => r.stepId === step.id && r.status === "SUCCEEDED");
                  return (
                    <StepRow
                      key={step.id}
                      step={step}
                      stepResult={stepRun?.logTail ?? null}
                      onComplete={onCompleteStep}
                      isCompleting={isActing}
                      isWordPress={isWordPress}
                      isActionable={idx === firstPendingIdx}
                    />
                  );
                });
              })()}
            </div>
          )}

          {/* Failure reason */}
          {task.failureReason && (
            <div className="px-4 py-2 bg-destructive/5 border-t border-destructive/20">
              <p className="font-mono text-[0.65rem] text-destructive">
                Error: {task.failureReason}
              </p>
            </div>
          )}

          {/* Void reason */}
          {task.voidReason && (
            <div className="px-4 py-2 bg-muted/10 border-t border-border">
              <p className="font-mono text-[0.65rem] text-muted-foreground">
                Anulado: {task.voidReason}
              </p>
            </div>
          )}

          {/* DONE — Ver en sitio + Ver contenido + Verificar */}
          {task.status === "DONE" && (() => {
            const routes = Array.from(new Set(task.runs.flatMap((r) => r.changedRoutes)));
            const isContent = task.kind === "CONTENT";
            return (
              <div className="px-4 py-3 border-t border-border flex items-center gap-2 flex-wrap">
                {routes.length > 0 && routes.map((route) => (
                  planPreviewUrl ? (
                    <a
                      key={route}
                      href={`${planPreviewUrl.replace(/\/$/, "")}${route}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}
                    >
                      <ExternalLink className="h-3 w-3" /> Ver en sitio
                    </a>
                  ) : (
                    <span key={route} className="font-mono text-[0.65rem] text-muted-foreground">{route} (sin preview)</span>
                  )
                ))}
                {isContent && (
                  <button
                    onClick={() => setShowContentPreview(true)}
                    className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}
                  >
                    <WrapText className="h-3 w-3" /> Ver contenido
                  </button>
                )}
                <VerifyTaskButton taskId={task.id} />
              </div>
            );
          })()}

          {/* Last run info */}
          {task.runs.length > 0 && (
            <div className="px-4 py-2 bg-muted/5 border-t border-border">
              {task.runs.slice(0, 1).map((run) => (
                <div key={run.id} className="flex items-center gap-3 font-mono text-[0.6rem] text-muted-foreground">
                  <span>Run: {run.status}</span>
                  {run.costUsd != null && <span>${run.costUsd.toFixed(4)}</span>}
                  {run.buildPassed != null && (
                    <span className={run.buildPassed ? "text-emerald-500" : "text-destructive"}>
                      Build: {run.buildPassed ? "OK" : "FAIL"}
                    </span>
                  )}
                  {run.changedRoutes.length > 0 && (
                    <span className="flex items-center gap-1 flex-wrap">
                      {run.changedRoutes.map((route) =>
                        planPreviewUrl ? (
                          <a
                            key={route}
                            href={`${planPreviewUrl.replace(/\/$/, "")}${route}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-500 hover:underline flex items-center gap-0.5"
                          >
                            <ExternalLink className="h-2.5 w-2.5" />{route}
                          </a>
                        ) : (
                          <span key={route}>{route}</span>
                        )
                      )}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Next.js blog preview + publish */}
          {task.status === "WAITING_HUMAN" &&
            task.steps.some((s) => (s.stagedChange as { type?: string } | null)?.type === "nextjs_blog") && (
            <NextjsBlogPublishBlock task={task} />
          )}

          {/* Actions */}
          {!isVoided && task.status !== "RUNNING" && (
            <div className="px-4 py-3 border-t border-border flex items-center gap-2 flex-wrap">
              {(task.status === "READY" || task.status === "WAITING_HUMAN") &&
                task.steps.some((s) => s.type === "AI" && (s.status === "PENDING" || s.status === "WAITING_HUMAN")) &&
                (() => {
                  // Only show if the FIRST pending step is AI
                  const firstPending = task.steps.find((s) => s.status !== "DONE" && s.status !== "SKIPPED");
                  return firstPending?.type === "AI";
                })() && (
                <button
                  onClick={() => onExecute(task.id)}
                  disabled={isActing}
                  className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}
                >
                  {isActing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <><Play className="h-3 w-3" /> Ejecutar</>
                  )}
                </button>
              )}

              {/* Reintentar desde el paso fallido — mantiene pasos DONE */}
              {(task.status === "FAILED" || task.status === "WAITING_HUMAN" || task.status === "PLANNING") && (
                <button
                  onClick={() => onRetry(task.id)}
                  disabled={isActing}
                  className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}
                  title="Continúa desde el paso donde falló, conservando los pasos ya completados"
                >
                  <RotateCcw className="h-3 w-3" /> Reintentar
                </button>
              )}

              {/* Rehacer — reset completo: borra pasos y runs, vuelve a descomponer */}
              {(task.status === "FAILED" || task.status === "DONE" || task.status === "WAITING_HUMAN") && (
                <button
                  onClick={() => onRedo(task.id)}
                  disabled={isActing}
                  className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}
                  title="Reinicio completo: borra todos los pasos y empieza desde cero"
                >
                  <RefreshCw className="h-3 w-3" /> Rehacer
                </button>
              )}

              {!task.approvedBy && task.status !== "DONE" && task.status !== "VOIDED" && (
                <button
                  onClick={() => onApproveTask(task.id)}
                  disabled={isActing}
                  className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5 text-emerald-600")}
                >
                  <ShieldCheck className="h-3 w-3" /> Aprobar
                </button>
              )}

              {task.status !== "PLANNING" && (
                <button
                  onClick={() => onVoid(task.id)}
                  disabled={isActing}
                  className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5 text-muted-foreground")}
                >
                  <Ban className="h-3 w-3" /> Anular
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {showContentPreview && (
        <ContentPreviewModal
          taskId={task.id}
          taskTitle={task.title}
          planPreviewUrl={planPreviewUrl ?? null}
          onClose={() => setShowContentPreview(false)}
        />
      )}
    </div>
  );
}

// ─── Task Group ─────────────────────────────────────────────────────────────

function TaskGroup({
  mode,
  tasks,
  planPreviewUrl,
  isWordPress,
  onExecute,
  onVoid,
  onRetry,
  onRedo,
  onCompleteStep,
  onApproveTask,
  isActing,
}: {
  mode: string;
  tasks: PlanTaskFullView[];
  planPreviewUrl?: string | null;
  isWordPress?: boolean;
  onExecute: (taskId: string) => void;
  onVoid: (taskId: string) => void;
  onRetry: (taskId: string) => void;
  onRedo: (taskId: string) => void;
  onCompleteStep: (stepId: string) => void;
  onApproveTask: (taskId: string) => void;
  isActing: boolean;
}) {
  const badge = MODE_BADGE[mode] ?? MODE_BADGE.HUMAN;
  const done = tasks.filter((t) => t.status === "DONE").length;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className={cn("font-mono text-[0.7rem] uppercase tracking-wider px-2 py-0.5 rounded border", badge.color)}>
          {badge.label}
        </span>
        <span className="font-mono text-[0.65rem] text-muted-foreground">
          {done}/{tasks.length} completadas
        </span>
      </div>
      <div className="space-y-2">
        {tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            planPreviewUrl={planPreviewUrl}
            isWordPress={isWordPress}
            onExecute={onExecute}
            onVoid={onVoid}
            onRetry={onRetry}
            onRedo={onRedo}
            onCompleteStep={onCompleteStep}
            onApproveTask={onApproveTask}
            isActing={isActing}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Plan Status Banner ─────────────────────────────────────────────────────

function PlanStatusBanner({
  plan,
  clientId,
  onActivate,
  onWatchdog,
  onSubmitReview,
  onMerge,
  isActing,
}: {
  plan: PlanFullView;
  clientId: string;
  onActivate: () => void;
  onWatchdog: () => void;
  onSubmitReview: () => void;
  onMerge: () => void;
  isActing: boolean;
}) {
  const [preflightPassed, setPreflightPassed] = useState(false);

  if (plan.status === "PLANNING") {
    const allReady = plan.tasks.every((t) => t.status !== "PLANNING");
    const hasFailed = plan.tasks.some((t) => t.status === "FAILED");
    const planningCount = plan.tasks.filter((t) => t.status === "PLANNING").length;
    return (
      <div className="space-y-2">
      <PlanPreflight clientId={clientId} onAllPassed={() => setPreflightPassed(true)} />
      <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-4 flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-foreground">Plan en preparacion</p>
          <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
            {allReady && !hasFailed
              ? "Todas las tareas tienen pasos generados. Activa el plan para comenzar a ejecutar."
              : hasFailed
              ? "Algunas tareas fallaron al generar pasos. Reintenta o anula las fallidas."
              : `${planningCount} tarea(s) generando pasos. Espera o ejecuta el watchdog si llevan mas de 10 min.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {planningCount > 0 && (
            <button onClick={onWatchdog} disabled={isActing}
              className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5")}>
              <RotateCcw className="h-3 w-3" /> Watchdog
            </button>
          )}
          {allReady && !hasFailed && (
            <button onClick={onActivate} disabled={isActing || !preflightPassed}
              title={!preflightPassed ? "Resuelve la configuración pendiente primero" : ""}
              className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}>
              {isActing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
              Activar plan
            </button>
          )}
        </div>
      </div>
      </div>
    );
  }

  const allTerminal = plan.tasks.every((t) => ["DONE", "VOIDED", "FAILED"].includes(t.status));
  const remaining = plan.tasks.filter((t) => !["DONE", "VOIDED", "FAILED"].includes(t.status)).length;

  const isWp = plan.platform === "WORDPRESS" || plan.platform === "MIGRACION";



  // ACTIVE + not done yet — show progress hint
  if (plan.status === "ACTIVE" && !allTerminal) {
    const doneTasks = plan.tasks.filter((t) => t.status === "DONE");
    const missingPreview = !isWp && !plan.previewUrl && doneTasks.some((t) =>
      t.runs.some((r) => r.changedRoutes.length > 0)
    );
    return (
      <div className="space-y-2">
        <div className="bg-muted/20 border border-border rounded-xl px-4 py-3">
          <p className="font-mono text-[0.65rem] text-muted-foreground">
            {remaining} tarea{remaining !== 1 ? "s" : ""} restante{remaining !== 1 ? "s" : ""}
            {isWp ? " para Publicar en WordPress" : " para Pasar a revisión"}
          </p>
        </div>
        {missingPreview && (
          <div className="bg-yellow-500/5 border border-yellow-500/20 rounded-xl px-4 py-2 flex items-center gap-2">
            <AlertTriangle className="h-3 w-3 text-yellow-500 shrink-0" />
            <p className="font-mono text-[0.6rem] text-muted-foreground">
              Sin preview URL — el worker no recibió la URL de Vercel. Verifica que VERCEL_TOKEN esté configurado en el worker.
            </p>
          </div>
        )}
      </div>
    );
  }

  if (plan.status === "ACTIVE" && allTerminal) {
    // WordPress: show WP publish button instead of review/merge flow
    if (isWp) {
      return (
        <div className="space-y-2">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-foreground">Plan al 100%</p>
              <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
                Todas las tareas terminadas. Aplica los meta tags y cambios en WordPress.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <NotionUploadButton planId={plan.id} />
              <WpPublishButton planId={plan.id} />
            </div>
          </div>
        </div>
      );
    }

    // Next.js: show review/merge flow
    const codeWithoutPreview = plan.tasks.filter(
      (t) => t.status === "DONE" && (t.kind === "CODE") && t.runs.every((r) => r.changedRoutes.length === 0)
    );
    return (
      <div className="space-y-2">
        {codeWithoutPreview.length > 0 && (
          <div className="bg-yellow-500/5 border border-yellow-500/20 rounded-xl px-4 py-2 flex items-center gap-2">
            <AlertTriangle className="h-3 w-3 text-yellow-500 shrink-0" />
            <p className="font-mono text-[0.6rem] text-muted-foreground">
              {codeWithoutPreview.length} tarea{codeWithoutPreview.length !== 1 ? "s" : ""} de código sin rutas de preview registradas. Verifica antes de hacer merge.
            </p>
          </div>
        )}
        {!plan.previewUrl && (
          <div className="bg-yellow-500/5 border border-yellow-500/20 rounded-xl px-4 py-2 flex items-center gap-2">
            <AlertTriangle className="h-3 w-3 text-yellow-500 shrink-0" />
            <p className="font-mono text-[0.6rem] text-muted-foreground">
              Sin preview URL — verifica que VERCEL_TOKEN esté configurado en el worker.
            </p>
          </div>
        )}
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground">Plan al 100%</p>
            <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
              Todas las tareas terminadas. Pasa a revisión o carga el informe a Notion.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <NotionUploadButton planId={plan.id} />
            <button onClick={onSubmitReview} disabled={isActing}
              className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}>
              {isActing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
              Pasar a revisión
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (plan.status === "IN_REVIEW") {
    // WordPress plans stuck in IN_REVIEW (legacy) → show WP publish button
    if (isWp) {
      return (
        <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Eye className="h-4 w-4 text-blue-500" /> Plan WordPress en revisión
              </p>
              <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
                Aplica los cambios pendientes en WordPress.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <NotionUploadButton planId={plan.id} />
              <WpPublishButton planId={plan.id} />
            </div>
          </div>
        </div>
      );
    }

    // Next.js: normal review/merge flow
    return (
      <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Eye className="h-4 w-4 text-blue-500" /> En revisión
            </p>
            <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
              Revisa el preview y haz merge cuando estés listo.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <NotionUploadButton planId={plan.id} />
            <button onClick={onMerge} disabled={isActing}
              className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}>
              {isActing ? <Loader2 className="h-3 w-3 animate-spin" /> : <GitMerge className="h-3 w-3" />}
              Merge a producción
            </button>
          </div>
        </div>
        <div className="flex items-center gap-4 font-mono text-[0.6rem]">
          {plan.prUrl && (
            <a href={plan.prUrl} target="_blank" rel="noopener noreferrer"
              className="text-blue-500 hover:underline flex items-center gap-1">
              <ExternalLink className="h-2.5 w-2.5" /> PR #{plan.prNumber}
            </a>
          )}
          {plan.previewUrl && (
            <a href={plan.previewUrl} target="_blank" rel="noopener noreferrer"
              className="text-emerald-500 hover:underline flex items-center gap-1">
              <ExternalLink className="h-2.5 w-2.5" /> Preview
            </a>
          )}
        </div>
      </div>
    );
  }

  if (plan.status === "PUBLISHED") {
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-emerald-600 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" /> Plan publicado
            </p>
            <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
              Merge completado{plan.mergedAt ? ` el ${new Date(plan.mergedAt).toLocaleDateString("es-MX")}` : ""}.
            </p>
          </div>
          <NotionUploadButton planId={plan.id} />
        </div>
      </div>
    );
  }

  if (plan.status === "ARCHIVED") {
    return (
      <div className="bg-muted/40 border border-border rounded-xl p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              <Archive className="h-4 w-4" /> Plan archivado
            </p>
            <p className="font-mono text-[0.65rem] text-muted-foreground mt-0.5">
              Este plan fue archivado. {isWp ? "Puedes aplicar cambios pendientes sin reactivarlo." : "Puedes rehacer tareas individuales si es necesario."}
            </p>
          </div>
          {isWp && <WpPublishButton planId={plan.id} isArchived />}
        </div>
      </div>
    );
  }

  return null;
}

// ─── Empty State ────────────────────────────────────────────────────────────

function EmptyState({ clientId }: { clientId: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="h-16 w-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
        <Terminal className="h-8 w-8 text-muted-foreground/40" />
      </div>
      <p className="text-sm font-semibold text-foreground mb-1">Sin plan mensual</p>
      <p className="font-mono text-[0.65rem] text-muted-foreground max-w-sm">
        Ejecuta un Analisis Claude para generar candidatas y enviarlas al plan del mes.
      </p>
      <a
        href={`/clientes/${clientId}/analisis`}
        className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "mt-4")}
      >
        Ir a Analisis Claude
      </a>
    </div>
  );
}

// ─── Main Panel ─────────────────────────────────────────────────────────────

// ─── Right Panel: Chat + Terminal toggle ─────────────────────────────────

const PANEL_STORAGE_KEY = "cerebro-seo:right-panel-open";

function RightPanel({ clientId, plan, askTaskId, onClearTask }: {
  clientId: string;
  plan: PlanFullView | null;
  askTaskId?: string | null;
  onClearTask?: () => void;
}) {
  const [tab, setTab] = useState<"chat" | "terminal">("chat");
  const [collapsed, setCollapsed] = useState(() => {
    // Default: collapsed on < xl screens
    try {
      const stored = localStorage.getItem(PANEL_STORAGE_KEY);
      if (stored !== null) return stored === "false";
      return typeof window !== "undefined" && window.innerWidth < 1280;
    } catch { return true; }
  });

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem(PANEL_STORAGE_KEY, String(!next)); } catch {}
  };

  // Open panel when task is requested
  useEffect(() => {
    if (askTaskId) {
      setCollapsed(false);
      setTab("chat");
    }
  }, [askTaskId]);

  if (collapsed) {
    return (
      <div className="hidden lg:flex w-10 shrink-0 flex-col items-center gap-3 pt-2 border-l border-border">
        <button
          onClick={() => { setTab("chat"); toggleCollapsed(); }}
          className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          title="Abrir Chat"
        >
          <Bot className="h-4 w-4" />
        </button>
        <button
          onClick={() => { setTab("terminal"); toggleCollapsed(); }}
          className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          title="Abrir Terminal"
        >
          <Terminal className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="hidden lg:flex w-96 shrink-0 flex-col">
      {/* Tab selector + collapse button */}
      <div className="flex border-b border-border mb-2">
        <button
          onClick={() => setTab("chat")}
          className={cn(
            "flex-1 font-mono text-[0.65rem] py-1.5 text-center transition-colors",
            tab === "chat"
              ? "text-foreground border-b-2 border-primary font-semibold"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Chat Agente
        </button>
        <button
          onClick={() => setTab("terminal")}
          className={cn(
            "flex-1 font-mono text-[0.65rem] py-1.5 text-center transition-colors",
            tab === "terminal"
              ? "text-foreground border-b-2 border-primary font-semibold"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Terminal
        </button>
        <button
          onClick={toggleCollapsed}
          className="px-2 text-muted-foreground hover:text-foreground transition-colors"
          title="Colapsar panel"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {tab === "chat" ? (
        <AgentChatPanel clientId={clientId} taskId={askTaskId} onClose={() => { if (onClearTask) onClearTask(); }} />
      ) : (
        <TerminalPanel
          planId={plan?.id ?? ""}
          taskId={null}
          isAdmin={true}
          planLocked={plan ? hasActiveWork(plan.tasks) : false}
        />
      )}
    </div>
  );
}

interface Props {
  clientId: string;
  initialPlan: PlanFullView | null;
  initialMonths: PlanMonthOption[];
}

export function PlanMensualPanel({ clientId, initialPlan, initialMonths }: Props) {
  const [plan, setPlan] = useState<PlanFullView | null>(initialPlan);
  const [months, setMonths] = useState<PlanMonthOption[]>(initialMonths);
  const [selectedMonth, setSelectedMonth] = useState(initialPlan?.month ?? initialMonths[0]?.month ?? "");
  const [isActing, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dispatchMessage, setDispatchMessage] = useState<string | null>(null);
  const [mergeWarnings, setMergeWarnings] = useState<string[]>([]);
  const [askAgentTaskId, setAskAgentTaskId] = useState<string | null>(null);

  // Refresh data
  const refresh = useCallback(async (month?: string) => {
    const data = await getPlanData(clientId, month ?? selectedMonth);
    setPlan(data.plan);
    setMonths(data.months);
  }, [clientId, selectedMonth]);

  // Polling every 15s when there's active work
  useEffect(() => {
    if (!plan || !hasActiveWork(plan.tasks)) return;
    const interval = setInterval(() => refresh(), 15_000);
    return () => clearInterval(interval);
  }, [plan, refresh]);

  function handleMonthChange(month: string) {
    setSelectedMonth(month);
    startTransition(async () => {
      await refresh(month);
    });
  }

  function handleAction(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok && "error" in result) {
        setError(result.error ?? "Error desconocido");
      }
      await refresh();
    });
  }

  function handleExecute(taskId: string) {
    handleAction(() => actionExecuteTask(taskId));
  }

  function handleVoid(taskId: string) {
    const reason = prompt("Razon para anular esta tarea:");
    if (!reason) return;
    handleAction(() => actionVoidTask(taskId, reason));
  }

  function handleRetry(taskId: string) {
    handleAction(() => actionResetTask(taskId, "resume"));
  }

  function handleRedo(taskId: string) {
    if (!confirm("¿Rehacer la tarea desde cero? Se borrarán todos los pasos y ejecuciones anteriores.")) return;
    handleAction(() => actionResetTask(taskId, "redo"));
  }

  function handleArchive() {
    if (!plan) return;
    if (!confirm("¿Archivar este plan? Se conserva para auditoría pero no se puede ejecutar más.")) return;
    handleAction(() => actionArchivePlan(plan.id));
  }

  function handleCompleteStep(stepId: string) {
    handleAction(() => actionCompleteHumanStep(stepId));
  }

  function handleActivate() {
    if (!plan) return;
    handleAction(() => actionActivatePlan(plan.id));
  }

  function handleWatchdog() {
    if (!plan) return;
    handleAction(() => actionRunWatchdog(plan.id));
  }

  function handleApproveTask(taskId: string) {
    setError(null);
    setDispatchMessage(null);
    startTransition(async () => {
      const result = await actionApproveTask(taskId);
      if (!result.ok && result.error) {
        setError(result.error);
      } else if (result.dispatch) {
        const d = result.dispatch;
        const parts: string[] = [];
        if (d.planActivated) parts.push("Plan activado");
        if (d.ejecutorTasks > 0) parts.push(`${d.ejecutorTasks} para Ejecutor`);
        if (d.felixTasks > 0) parts.push(`${d.felixTasks} para Felix`);
        if (d.waitingApproval > 0) parts.push(`${d.waitingApproval} esperan aprobación`);
        if (parts.length > 0) setDispatchMessage(parts.join(". ") + ".");
      }
      await refresh();
    });
  }

  function handleApprovePlan() {
    if (!plan) return;
    const unapproved = plan.tasks.filter((t) => !t.approvedBy && t.status !== "DONE" && t.status !== "VOIDED").length;
    if (unapproved === 0) return;
    if (!confirm(`¿Aprobar ${unapproved} tarea${unapproved > 1 ? "s" : ""} para ejecución?`)) return;
    setError(null);
    setDispatchMessage(null);
    startTransition(async () => {
      const result = await actionApprovePlan(plan.id);
      if (!result.ok && result.error) {
        setError(result.error);
      } else if (result.dispatch) {
        const d = result.dispatch;
        const parts: string[] = [];
        if (d.planActivated) parts.push("Plan activado");
        if (d.tasksMovedToReady > 0) parts.push(`${d.tasksMovedToReady} movidas a listas`);
        if (d.ejecutorTasks > 0) parts.push(`${d.ejecutorTasks} para Ejecutor`);
        if (d.felixTasks > 0) parts.push(`${d.felixTasks} para Felix`);
        if (d.waitingApproval > 0) parts.push(`${d.waitingApproval} esperan aprobación`);
        if (parts.length > 0) setDispatchMessage(parts.join(". ") + ".");
      }
      await refresh();
    });
  }

  function handleRedispatch() {
    if (!plan) return;
    setError(null);
    setDispatchMessage(null);
    startTransition(async () => {
      const result = await actionRedispatchPlan(plan.id);
      if (!result.ok && result.error) {
        setError(result.error);
      } else if (result.dispatch) {
        const d = result.dispatch;
        const parts: string[] = [];
        if (d.planActivated) parts.push("Plan activado");
        if (d.tasksMovedToReady > 0) parts.push(`${d.tasksMovedToReady} movidas a listas`);
        if (d.ejecutorTasks > 0) parts.push(`${d.ejecutorTasks} para Ejecutor`);
        if (d.felixTasks > 0) parts.push(`${d.felixTasks} para Felix`);
        if (d.felixNotionCreated > 0) parts.push(`${d.felixNotionCreated} filas Notion creadas`);
        if (d.alreadyDispatched > 0) parts.push(`${d.alreadyDispatched} ya despachadas`);
        if (parts.length > 0) setDispatchMessage(parts.join(". ") + ".");
        else setDispatchMessage("Sin cambios pendientes.");
      }
      await refresh();
    });
  }

  function handleReassignTask(taskId: string, newAssignee: "ejecutor" | "felix") {
    setError(null);
    startTransition(async () => {
      const result = await actionReassignTask(taskId, newAssignee);
      if (!result.ok) {
        setError(result.error ?? "Error al reasignar");
      }
      await refresh();
    });
  }

  function handleSubmitReview() {
    if (!plan) return;
    handleAction(() => actionSubmitForReview(plan.id));
  }

  function handleMerge() {
    if (!plan) return;
    if (!confirm("¿Merge a producción? Esta acción no se puede deshacer.")) return;
    setError(null);
    setMergeWarnings([]);
    startTransition(async () => {
      const result = await actionMergePlan(plan.id);
      if (!result.ok) {
        setError(result.error ?? "Error desconocido");
      } else if (result.warnings.length > 0) {
        setMergeWarnings(result.warnings);
      }
      await refresh();
    });
  }

  // Group tasks by mode
  const grouped = plan
    ? (["AI", "HYBRID", "HUMAN"] as const)
        .map((mode) => ({
          mode,
          tasks: plan.tasks.filter((t) => t.mode === mode),
        }))
        .filter((g) => g.tasks.length > 0)
    : [];

  const isWordPress = plan?.platform === "WORDPRESS" || plan?.platform === "MIGRACION";

  const progress = plan ? planProgress(plan.tasks) : 0;

  return (
    <div className="flex gap-6">
      {/* Left column — main content */}
      <div className="flex-1 min-w-0 space-y-6">
        {/* Controls */}
        <div className="flex items-center justify-between gap-4">
          <MonthSelector
            months={months}
            selected={selectedMonth}
            onSelect={handleMonthChange}
          />
          <div className="flex items-center gap-2">
            {plan && hasActiveWork(plan.tasks) && (
              <>
                <Loader2 className="h-3 w-3 animate-spin text-ds-blue" />
                <span className="font-mono text-[0.6rem] text-ds-blue">En vivo</span>
              </>
            )}
            {plan && plan.source !== "agent" && !["PUBLISHED", "ARCHIVED"].includes(plan.status) &&
              plan.tasks.some((t) => !t.approvedBy && t.status !== "DONE" && t.status !== "VOIDED") && (
              <button
                onClick={handleApprovePlan}
                disabled={isActing}
                className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5 bg-emerald-600 hover:bg-emerald-700")}
                title="Aprobar todas las tareas para ejecución"
              >
                <ShieldCheck className="h-3 w-3" /> Aprobar todo
              </button>
            )}
            {plan && !["PUBLISHED", "ARCHIVED"].includes(plan.status) && (
              <button
                onClick={handleArchive}
                disabled={isActing}
                className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5 text-muted-foreground")}
                title="Archivar plan (conserva datos para auditoría)"
              >
                <Archive className="h-3 w-3" /> Archivar
              </button>
            )}
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-3">
            <p className="text-xs text-destructive">{error}</p>
          </div>
        )}

        {/* Dispatch result */}
        {dispatchMessage && (
          <div className="bg-emerald-50 border border-emerald-300 rounded-lg p-3">
            <p className="text-xs text-emerald-700">{dispatchMessage}</p>
          </div>
        )}

        {/* Merge warnings (Vercel preflight) */}
        {mergeWarnings.length > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 space-y-1">
            <p className="text-xs font-semibold text-amber-800">⚠️ Advertencias post-merge</p>
            {mergeWarnings.map((w, i) => (
              <p key={i} className="text-xs text-amber-700">{w}</p>
            ))}
          </div>
        )}

        {!plan ? (
          <EmptyState clientId={clientId} />
        ) : plan.source === "agent" ? (
          <AgentPlanView
            plan={plan}
            onRefresh={() => refresh()}
            onApproveTask={handleApproveTask}
            onApprovePlan={handleApprovePlan}
            onRedispatch={handleRedispatch}
            onReassignTask={handleReassignTask}
            dispatchMessage={dispatchMessage}
          />
        ) : (
          <>
            {/* Overall progress */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[0.7rem] text-muted-foreground uppercase tracking-wider">
                  Progreso del plan
                </span>
                <span className="font-mono text-sm font-bold text-foreground">
                  {progress}%
                </span>
              </div>
              <ProgressBar percent={progress} />
              <div className="flex items-center gap-4 font-mono text-[0.6rem] text-muted-foreground flex-wrap">
                <span>{plan.tasks.length} tareas</span>
                <span>{plan.tasks.filter((t) => t.status === "DONE").length} completadas</span>
                <span>{plan.tasks.filter((t) => t.status === "FAILED").length} fallidas</span>
                <span>{plan.tasks.filter((t) => t.status === "VOIDED").length} anuladas</span>
                {plan.approvedBy ? (
                  <span className="flex items-center gap-0.5 text-emerald-600">
                    <ShieldCheck className="h-2.5 w-2.5" /> Aprobado por {plan.approvedBy}
                  </span>
                ) : (
                  <span>{plan.tasks.filter((t) => !!t.approvedBy).length} aprobadas</span>
                )}
                {plan.totalCostUsd > 0 && (
                  <span className="flex items-center gap-0.5">
                    <DollarSign className="h-2.5 w-2.5" />
                    {plan.totalCostUsd.toFixed(4)} USD
                  </span>
                )}
                {plan.prUrl && (
                  <a href={plan.prUrl} target="_blank" rel="noopener noreferrer"
                    className="text-blue-500 hover:underline flex items-center gap-0.5">
                    <ExternalLink className="h-2.5 w-2.5" /> PR #{plan.prNumber}
                  </a>
                )}
                {plan.previewUrl && (
                  <a href={plan.previewUrl} target="_blank" rel="noopener noreferrer"
                    className="text-emerald-500 hover:underline flex items-center gap-0.5">
                    <ExternalLink className="h-2.5 w-2.5" /> Preview
                  </a>
                )}
              </div>
            </div>

            {/* Outdated tasks banner */}
            {(() => {
              const outdated = plan.tasks.filter(
                (t) => t.status !== "DONE" && t.status !== "VOIDED" &&
                  (t.generatorVersion === null || t.generatorVersion !== CURRENT_DECOMPOSER_VERSION)
              ).length;
              return outdated > 0 ? <RedoOutdatedBanner planId={plan.id} outdatedCount={outdated} /> : null;
            })()}

            {/* Plan status banner */}
            <PlanStatusBanner plan={plan} clientId={clientId} onActivate={handleActivate} onWatchdog={handleWatchdog} onSubmitReview={handleSubmitReview} onMerge={handleMerge} isActing={isActing} />

            {/* Task groups */}
            <div className="space-y-8">
              {grouped.map((g) => (
                <TaskGroup
                  key={g.mode}
                  mode={g.mode}
                  tasks={g.tasks}
                  planPreviewUrl={plan.previewUrl}
                  isWordPress={isWordPress}
                  onExecute={handleExecute}
                  onVoid={handleVoid}
                  onRetry={handleRetry}
                  onRedo={handleRedo}
                  onCompleteStep={handleCompleteStep}
                  onApproveTask={handleApproveTask}
                  isActing={isActing}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Right column — Chat / Terminal */}
      <RightPanel clientId={clientId} plan={plan} askTaskId={askAgentTaskId} onClearTask={() => setAskAgentTaskId(null)} />
    </div>
  );
}
