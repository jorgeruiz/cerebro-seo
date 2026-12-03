"use client";

import { useState, useTransition } from "react";
import { Loader2, Eye } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { actionToggleAiOverview } from "./actions";

interface Props {
  clientId: string;
  enabled: boolean;
  keywordCount: number;
}

export function AiOverviewToggle({ clientId, enabled, keywordCount }: Props) {
  const [isEnabled, setIsEnabled] = useState(enabled);
  const [isPending, startTransition] = useTransition();

  // Cost estimation: ~$0.0006 extra per query (Standard Queue) for load_async_ai_overview
  // DataForSEO refunds the charge if no async AI Overview is found
  const extraCostPerQuery = 0.0006;
  const monthlyEstimate = keywordCount * extraCostPerQuery * 30; // priority = daily

  function handleToggle() {
    const newValue = !isEnabled;
    startTransition(async () => {
      const result = await actionToggleAiOverview(clientId, newValue);
      if (result.ok) setIsEnabled(newValue);
    });
  }

  return (
    <div className="bg-card rounded-xl border border-border p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold text-foreground">Capturar AI Overviews de Google</span>
          </div>
          <p className="text-xs text-muted-foreground max-w-md">
            Detecta si Google muestra AI Overviews para las keywords del cliente y si el sitio aparece citado.
            Usa <code className="text-[10px]">load_async_ai_overview</code> de DataForSEO.
          </p>
        </div>

        <button
          onClick={handleToggle}
          disabled={isPending}
          className={cn(
            buttonVariants({ variant: isEnabled ? "default" : "outline-mono", size: "sm" }),
            "gap-1.5 min-w-[100px]",
            isEnabled && "bg-emerald-600 hover:bg-emerald-700"
          )}
        >
          {isPending ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : isEnabled ? (
            "Activado"
          ) : (
            "Desactivado"
          )}
        </button>
      </div>

      {/* Cost estimation */}
      <div className="bg-muted/50 rounded-lg p-3 space-y-1">
        <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Costo extra estimado</p>
        <div className="flex items-center gap-4 text-xs font-mono">
          <span>
            <span className="text-foreground font-semibold">${extraCostPerQuery.toFixed(4)}</span>
            <span className="text-muted-foreground"> /query</span>
          </span>
          <span>
            <span className="text-foreground font-semibold">{keywordCount}</span>
            <span className="text-muted-foreground"> keywords activas</span>
          </span>
          <span>
            <span className="text-foreground font-semibold">~${monthlyEstimate.toFixed(2)}</span>
            <span className="text-muted-foreground"> /mes (priority diario)</span>
          </span>
        </div>
        <p className="text-[10px] text-muted-foreground">
          DataForSEO devuelve el cargo si la SERP no tiene un AI Overview asíncrono.
        </p>
      </div>
    </div>
  );
}
