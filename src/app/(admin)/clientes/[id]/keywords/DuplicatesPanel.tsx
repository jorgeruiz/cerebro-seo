"use client";

import { useState, useTransition, useEffect } from "react";
import { AlertTriangle, Loader2, Merge, Trash2, Check, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import {
  actionGetDuplicates,
  actionMergeKeyword,
  actionAutoMergeAllKeywords,
  actionCleanDuplicateRuns,
  type DuplicateKeywordGroup,
  type DuplicateRunGroup,
} from "./actions";

interface Props {
  clientId: string;
}

export function DuplicatesPanel({ clientId }: Props) {
  const [kwGroups, setKwGroups] = useState<DuplicateKeywordGroup[]>([]);
  const [runGroups, setRunGroups] = useState<DuplicateRunGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    const data = await actionGetDuplicates(clientId);
    setKwGroups(data.keywords);
    setRunGroups(data.runs);
    setLoading(false);
  }

  useEffect(() => { loadData(); }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleMerge(survivorId: string, dupeId: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await actionMergeKeyword(survivorId, dupeId);
      if (!result.ok) { setMessage(result.error ?? "Error"); return; }
      setMessage("Keyword fusionada.");
      await loadData();
    });
  }

  function handleAutoMergeAll() {
    if (!confirm(`¿Fusionar automáticamente ${kwGroups.length} grupo(s) de keywords duplicadas? Se conserva la recomendada de cada grupo.`)) return;
    setMessage(null);
    startTransition(async () => {
      const result = await actionAutoMergeAllKeywords(clientId);
      if (!result.ok) { setMessage(result.error ?? "Error"); return; }
      setMessage(`${result.merged} keyword(s) fusionadas.`);
      await loadData();
    });
  }

  function handleCleanRuns() {
    const total = runGroups.reduce((acc, g) => acc + g.rankings.length - 1, 0);
    if (!confirm(`¿Eliminar ${total} corrida(s) duplicadas de los últimos 30 días? Se conserva la mejor de cada grupo.`)) return;
    setMessage(null);
    startTransition(async () => {
      const result = await actionCleanDuplicateRuns(clientId);
      if (!result.ok) { setMessage(result.error ?? "Error"); return; }
      setMessage(`${result.deleted} corrida(s) eliminadas.`);
      await loadData();
    });
  }

  if (loading) {
    return (
      <div className="bg-card rounded-xl border border-border p-8 flex items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Buscando duplicados...
      </div>
    );
  }

  if (kwGroups.length === 0 && runGroups.length === 0) {
    return (
      <div className="bg-card rounded-xl border border-border p-8 text-center">
        <div className="flex items-center justify-center gap-2 text-emerald-600 mb-1">
          <Check className="h-4 w-4" />
          <span className="font-semibold text-sm">Sin duplicados</span>
        </div>
        <p className="text-xs text-muted-foreground">No se encontraron keywords ni corridas duplicadas.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {message && (
        <div className="bg-primary/10 border border-primary/30 rounded-lg p-3">
          <p className="text-xs text-primary">{message}</p>
        </div>
      )}

      {/* Keyword duplicates */}
      {kwGroups.length > 0 && (
        <div className="bg-card rounded-xl border border-border">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <span className="text-sm font-semibold">
                {kwGroups.length} grupo(s) de keywords duplicadas
              </span>
              <span className="text-xs text-muted-foreground">
                ({kwGroups.reduce((a, g) => a + g.keywords.length - 1, 0)} duplicadas)
              </span>
            </div>
            <button
              onClick={handleAutoMergeAll}
              disabled={isPending}
              className={cn(buttonVariants({ variant: "default", size: "sm" }), "gap-1.5")}
            >
              {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Merge className="h-3 w-3" />}
              Fusionar todas
            </button>
          </div>

          <div className="divide-y divide-border">
            {kwGroups.map((group) => (
              <div key={group.normalizedTerm} className="p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-foreground">
                    &ldquo;{group.normalizedTerm}&rdquo;
                  </span>
                  <span className="text-[10px] text-muted-foreground font-mono uppercase">
                    {group.country}/{group.language}
                  </span>
                  <span className="text-[10px] text-amber-600 font-mono">
                    {group.keywords.length} registros
                  </span>
                </div>

                <div className="space-y-1">
                  {group.keywords.map((kw) => (
                    <div
                      key={kw.id}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2 rounded-lg text-xs",
                        kw.keepRecommended
                          ? "bg-emerald-500/10 border border-emerald-500/30"
                          : "bg-muted/50 border border-border"
                      )}
                    >
                      <span className="font-mono text-foreground flex items-center gap-1">
                        {kw.isPriority && <Star className="h-3 w-3 text-ds-yellow" fill="currentColor" />}
                        {kw.term}
                      </span>
                      <span className="text-muted-foreground">{kw.rankingCount} rankings</span>
                      {kw.targetUrl && (
                        <span className="text-primary font-mono truncate max-w-[150px]">{kw.targetUrl}</span>
                      )}
                      {kw.keepRecommended ? (
                        <span className="ml-auto text-emerald-600 font-semibold flex items-center gap-1">
                          <Check className="h-3 w-3" /> Conservar
                        </span>
                      ) : (
                        <button
                          onClick={() => {
                            const survivor = group.keywords.find((k) => k.keepRecommended);
                            if (survivor) handleMerge(survivor.id, kw.id);
                          }}
                          disabled={isPending}
                          className="ml-auto text-destructive hover:text-destructive/80 flex items-center gap-1"
                        >
                          <Merge className="h-3 w-3" /> Fusionar
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Duplicate runs */}
      {runGroups.length > 0 && (
        <div className="bg-card rounded-xl border border-border">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <span className="text-sm font-semibold">
                {runGroups.length} corrida(s) duplicadas
              </span>
              <span className="text-xs text-muted-foreground">
                ({runGroups.reduce((a, g) => a + g.rankings.length - 1, 0)} filas de más, últimos 30 días)
              </span>
            </div>
            <button
              onClick={handleCleanRuns}
              disabled={isPending}
              className={cn(buttonVariants({ variant: "outline-mono", size: "sm" }), "gap-1.5 text-destructive")}
            >
              {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              Limpiar corridas
            </button>
          </div>

          <div className="p-4 max-h-[300px] overflow-y-auto">
            <table className="w-full text-xs font-mono">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="text-left pb-2">Keyword</th>
                  <th className="text-left pb-2">Fecha</th>
                  <th className="text-left pb-2">Corridas</th>
                  <th className="text-left pb-2">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {runGroups.slice(0, 50).map((group) => (
                  <tr key={`${group.keywordId}-${group.date}`} className="hover:bg-muted/30">
                    <td className="py-2 text-foreground">{group.keywordTerm}</td>
                    <td className="py-2 text-muted-foreground">{group.date}</td>
                    <td className="py-2 text-amber-600">{group.rankings.length}</td>
                    <td className="py-2">
                      {group.rankings.map((r) => (
                        <span
                          key={r.id}
                          className={cn(
                            "inline-flex items-center gap-0.5 mr-2",
                            r.keepRecommended ? "text-emerald-600" : "text-muted-foreground line-through"
                          )}
                        >
                          {r.fetchStatus === "OK" ? `#${r.position}` :
                           r.fetchStatus === "NOT_IN_TOP_N" ? ">30" :
                           r.fetchStatus ?? "?"}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {runGroups.length > 50 && (
              <p className="text-xs text-muted-foreground mt-2">
                Mostrando 50 de {runGroups.length} grupos. Usa &ldquo;Limpiar corridas&rdquo; para limpiar todas.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
