"use client";

import { useState, useTransition } from "react";
import { ChevronUp, ChevronDown, Star, TrendingUp, TrendingDown, Minus, ExternalLink, Download, AlertTriangle, Check, X, Pencil, Loader2, RotateCcw } from "lucide-react";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { AddToPlanButton } from "../AddToPlanButton";
import { actionSetTargetUrl, actionRerunKeyword } from "./actions";
import type { KeywordRow } from "./page";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function PositionBadge({ pos }: { pos: number | null }) {
  if (pos === null) return (
    <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground/60 font-mono italic" title="No detectada en el top 30 de Google. Puede estar indexada en posiciones inferiores.">
      &gt;30
    </span>
  );
  const color =
    pos <= 3  ? "bg-primary/10 text-ds-green border-ds-gd"
    : pos <= 10 ? "bg-ds-blue/10 text-ds-blue border-ds-blue/40"
    : pos <= 30 ? "bg-primary/10 text-primary border-primary/30"
    : "bg-muted text-muted-foreground border-border";
  return (
    <span className={`inline-flex items-center justify-center w-9 h-7 rounded-lg border text-sm font-bold font-mono ${color}`}>
      {pos}
    </span>
  );
}

function DeltaBadge({ delta }: { delta: number | null }) {
  if (delta === null) return <span className="text-xs text-muted-foreground/30">—</span>;
  if (delta === 0) return (
    <span className="flex items-center gap-0.5 text-xs text-muted-foreground/50">
      <Minus className="h-3 w-3" /> 0
    </span>
  );
  if (delta > 0) return (
    <span className="flex items-center gap-0.5 text-xs font-medium text-ds-green">
      <TrendingUp className="h-3 w-3" /> +{delta}
    </span>
  );
  return (
    <span className="flex items-center gap-0.5 text-xs font-medium text-destructive">
      <TrendingDown className="h-3 w-3" /> {delta}
    </span>
  );
}

// ─── Sparkline ────────────────────────────────────────────────────────────────

function MiniSparkline({ history }: { history: Array<{ date: Date; position: number | null }> }) {
  const points = [...history]
    .reverse()
    .filter((h): h is { date: Date; position: number } => h.position !== null);

  if (points.length < 2) return <span className="text-xs text-muted-foreground/30">—</span>;

  const W = 60, H = 24, PAD = 2;
  const positions = points.map((p) => p.position);
  const minPos = Math.min(...positions);
  const maxPos = Math.max(...positions);
  const range = maxPos - minPos || 1;

  const toY = (pos: number) => PAD + ((pos - minPos) / range) * (H - PAD * 2);
  const toX = (i: number) => PAD + (i / (points.length - 1)) * (W - PAD * 2);

  const polyPoints = points.map((p, i) => `${toX(i).toFixed(1)},${toY(p.position).toFixed(1)}`).join(" ");

  const first = points[0].position;
  const last = points[points.length - 1].position;
  const color = last < first ? "#22c55e" : last > first ? "#ef4444" : "#6b7280";

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="overflow-visible">
      <polyline points={polyPoints} fill="none" stroke={color} strokeWidth="1.5"
        strokeLinejoin="round" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

// ─── Inline targetUrl editor ─────────────────────────────────────────────────

function TargetUrlCell({ row, onSaved }: { row: KeywordRow; onSaved: (id: string, url: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(row.targetUrl ?? "");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const result = await actionSetTargetUrl(row.id, value);
      if (!result.ok) {
        setError(result.error ?? "Error");
        return;
      }
      onSaved(row.id, value.trim() || null);
      setEditing(false);
    });
  }

  function handleCancel() {
    setValue(row.targetUrl ?? "");
    setError(null);
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="/ruta-objetivo"
            className="text-xs font-mono bg-muted border border-border rounded px-1.5 py-0.5 w-40 focus:outline-none focus:ring-1 focus:ring-primary"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSave();
              if (e.key === "Escape") handleCancel();
            }}
          />
          <button onClick={handleSave} disabled={isPending} className="p-0.5 text-emerald-500 hover:text-emerald-600">
            {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
          </button>
          <button onClick={handleCancel} disabled={isPending} className="p-0.5 text-muted-foreground hover:text-foreground">
            <X className="h-3 w-3" />
          </button>
        </div>
        {error && <span className="text-[9px] text-destructive">{error}</span>}
      </div>
    );
  }

  // Display mode
  const hasUrl = !!row.targetUrl;
  const matchColor = row.urlMatch === true
    ? "text-emerald-600"
    : row.urlMatch === false
    ? "text-amber-600"
    : "text-muted-foreground/40";

  return (
    <div className="flex items-center gap-1 group">
      {hasUrl ? (
        <span className={`text-xs font-mono truncate max-w-[140px] ${matchColor}`} title={row.targetUrl!}>
          {row.targetUrl!.replace(/^https?:\/\//, "").replace(/^www\./, "")}
        </span>
      ) : (
        <span className="text-[10px] text-muted-foreground/30 italic">sin URL</span>
      )}
      <button
        onClick={() => setEditing(true)}
        className="p-0.5 text-muted-foreground/30 hover:text-primary opacity-0 group-hover:opacity-100 transition-opacity"
        title="Editar URL objetivo"
      >
        <Pencil className="h-2.5 w-2.5" />
      </button>
    </div>
  );
}

// ─── Main table ──────────────────────────────────────────────────────────────

type SortField = "term" | "currentPosition" | "delta7d" | "delta30d" | "lastTracked";
type SortDir = "asc" | "desc";
type FilterType = "all" | "priority" | "bulk";
type FilterRange = "all" | "top3" | "top10" | "top30" | "out";
type FilterUrl = "all" | "mismatch" | "noTarget" | "cannibalized" | "failed";

// ─── Rerun button for FAILED keywords ────────────────────────────────────────

function RerunButton({ keywordId }: { keywordId: string }) {
  const [isPending, startTransition] = useTransition();
  const [done, setDone] = useState(false);

  if (done) return (
    <span className="text-[9px] text-emerald-600 bg-emerald-500/10 border border-emerald-500/30 rounded px-1 py-0.5">
      Encolada
    </span>
  );

  return (
    <button
      onClick={() => {
        startTransition(async () => {
          const result = await actionRerunKeyword(keywordId);
          if (result.ok) setDone(true);
        });
      }}
      disabled={isPending}
      className="text-[9px] text-destructive bg-destructive/10 border border-destructive/30 rounded px-1 py-0.5 flex items-center gap-0.5 hover:bg-destructive/20 transition-colors"
      title="Relanzar consulta FAILED"
    >
      {isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <RotateCcw className="h-2.5 w-2.5" />}
      FAILED
    </button>
  );
}

interface Props { rows: KeywordRow[]; clientId: string; clientDomain?: string | null }

export function KeywordsTable({ rows: initialRows, clientId }: Props) {
  const [rows, setRows] = useState(initialRows);
  const [sortField, setSortField] = useState<SortField>("currentPosition");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [filterType, setFilterType] = useState<FilterType>("all");
  const [filterRange, setFilterRange] = useState<FilterRange>("all");
  const [filterUrl, setFilterUrl] = useState<FilterUrl>("all");
  const [page, setPage] = useState(0);

  const PAGE_SIZE = 50;

  function handleTargetUrlSaved(keywordId: string, url: string | null) {
    setRows((prev) => prev.map((r) => r.id === keywordId ? { ...r, targetUrl: url } : r));
  }

  function toggleSort(field: SortField) {
    if (sortField === field) setSortDir((d) => d === "asc" ? "desc" : "asc");
    else { setSortField(field); setSortDir("asc"); }
    setPage(0);
  }

  let filtered = rows;
  if (filterType === "priority") filtered = filtered.filter((r) => r.isPriority);
  if (filterType === "bulk")     filtered = filtered.filter((r) => !r.isPriority);
  if (filterRange === "top3")  filtered = filtered.filter((r) => r.currentPosition !== null && r.currentPosition <= 3);
  if (filterRange === "top10") filtered = filtered.filter((r) => r.currentPosition !== null && r.currentPosition <= 10);
  if (filterRange === "top30") filtered = filtered.filter((r) => r.currentPosition !== null && r.currentPosition <= 30);
  if (filterRange === "out")   filtered = filtered.filter((r) => r.currentPosition === null);
  if (filterUrl === "mismatch") filtered = filtered.filter((r) => r.urlMatch === false);
  if (filterUrl === "noTarget") filtered = filtered.filter((r) => !r.targetUrl);
  if (filterUrl === "cannibalized") filtered = filtered.filter((r) => r.cannibalization.length >= 2);
  if (filterUrl === "failed") filtered = filtered.filter((r) => r.lastFetchStatus === "FAILED");

  const sorted = [...filtered].sort((a, b) => {
    let av: number | string | null, bv: number | string | null;
    switch (sortField) {
      case "term":            av = a.term;                      bv = b.term; break;
      case "currentPosition": av = a.currentPosition ?? 999;   bv = b.currentPosition ?? 999; break;
      case "delta7d":         av = a.delta7d ?? -999;          bv = b.delta7d ?? -999; break;
      case "delta30d":        av = a.delta30d ?? -999;         bv = b.delta30d ?? -999; break;
      case "lastTracked":     av = a.lastTracked ? +a.lastTracked : 0; bv = b.lastTracked ? +b.lastTracked : 0; break;
    }
    if (av === bv) return 0;
    const cmp = (av ?? 0) < (bv ?? 0) ? -1 : 1;
    return sortDir === "asc" ? cmp : -cmp;
  });

  const pageData = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.ceil(sorted.length / PAGE_SIZE);

  // Stats
  const mismatchCount = rows.filter((r) => r.urlMatch === false).length;
  const noTargetCount = rows.filter((r) => !r.targetUrl).length;
  const cannibalizedCount = rows.filter((r) => r.cannibalization.length >= 2).length;
  const failedCount = rows.filter((r) => r.lastFetchStatus === "FAILED").length;

  function SortIcon({ field }: { field: SortField }) {
    if (sortField !== field) return <ChevronUp className="h-3 w-3 text-muted-foreground/30" />;
    return sortDir === "asc"
      ? <ChevronUp className="h-3 w-3 text-primary" />
      : <ChevronDown className="h-3 w-3 text-primary" />;
  }

  const filterBtnClass = (active: boolean) =>
    `px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${
      active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground hover:text-foreground"
    }`;

  function exportCSV() {
    const headers = ["Keyword", "Tipo", "País", "Posición", "7d", "30d", "URL rankeando", "URL objetivo", "Match", "Canibalización", "Actualizado"];
    const fmtDate = (d: Date | null) =>
      d ? new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric" }).format(d) : "";
    const escape = (v: string | number | null | boolean) => {
      const s = v === null || v === undefined ? "" : String(v);
      return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csvRows = [
      headers.join(","),
      ...sorted.map((r) =>
        [escape(r.term), escape(r.isPriority ? "Priority" : "Bulk"), escape(r.country),
         escape(r.currentPosition), escape(r.delta7d), escape(r.delta30d),
         escape(r.rankingUrl), escape(r.targetUrl),
         escape(r.urlMatch === null ? "" : r.urlMatch ? "OK" : "MISMATCH"),
         escape(r.cannibalization.length >= 2 ? r.cannibalization.join(" | ") : ""),
         escape(fmtDate(r.lastTracked))].join(",")
      ),
    ].join("\n");

    const blob = new Blob(["\uFEFF" + csvRows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `keywords-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="bg-card rounded-xl border border-border">
      {/* Filters */}
      <div className="p-4 border-b border-border flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground font-mono">Tipo:</span>
          <button className={filterBtnClass(filterType === "all")} onClick={() => { setFilterType("all"); setPage(0); }}>Todas</button>
          <button className={filterBtnClass(filterType === "priority")} onClick={() => { setFilterType("priority"); setPage(0); }}>
            <span className="flex items-center gap-1"><Star className="h-3 w-3" />Priority</span>
          </button>
          <button className={filterBtnClass(filterType === "bulk")} onClick={() => { setFilterType("bulk"); setPage(0); }}>Bulk</button>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground font-mono">Posición:</span>
          {(["all", "top3", "top10", "top30", "out"] as FilterRange[]).map((r) => (
            <button key={r} className={filterBtnClass(filterRange === r)} onClick={() => { setFilterRange(r); setPage(0); }}>
              {r === "all" ? "Todas" : r === "out" ? ">30" : r.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground font-mono">URL:</span>
          <button className={filterBtnClass(filterUrl === "all")} onClick={() => { setFilterUrl("all"); setPage(0); }}>Todas</button>
          {mismatchCount > 0 && (
            <button className={filterBtnClass(filterUrl === "mismatch")} onClick={() => { setFilterUrl("mismatch"); setPage(0); }}>
              URL equivocada ({mismatchCount})
            </button>
          )}
          {noTargetCount > 0 && (
            <button className={filterBtnClass(filterUrl === "noTarget")} onClick={() => { setFilterUrl("noTarget"); setPage(0); }}>
              Sin objetivo ({noTargetCount})
            </button>
          )}
          {cannibalizedCount > 0 && (
            <button className={filterBtnClass(filterUrl === "cannibalized")} onClick={() => { setFilterUrl("cannibalized"); setPage(0); }}>
              <span className="flex items-center gap-1"><AlertTriangle className="h-3 w-3 text-amber-500" />Canibalización ({cannibalizedCount})</span>
            </button>
          )}
          {failedCount > 0 && (
            <button className={filterBtnClass(filterUrl === "failed")} onClick={() => { setFilterUrl("failed"); setPage(0); }}>
              <span className="flex items-center gap-1 text-destructive">FAILED ({failedCount})</span>
            </button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-muted-foreground font-mono">{sorted.length} keywords</span>
          <button
            onClick={exportCSV}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <Download className="h-3 w-3" />
            CSV
          </button>
        </div>
      </div>

      {/* Table */}
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>
              <button className="flex items-center gap-1 text-xs font-mono hover:text-foreground text-muted-foreground" onClick={() => toggleSort("term")}>
                Keyword <SortIcon field="term" />
              </button>
            </TableHead>
            <TableHead>
              <button className="flex items-center gap-1 text-xs font-mono hover:text-foreground text-muted-foreground" onClick={() => toggleSort("currentPosition")}>
                Posición <SortIcon field="currentPosition" />
              </button>
            </TableHead>
            <TableHead className="text-xs font-mono text-muted-foreground">Tendencia</TableHead>
            <TableHead>
              <button className="flex items-center gap-1 text-xs font-mono hover:text-foreground text-muted-foreground" onClick={() => toggleSort("delta7d")}>
                7d <SortIcon field="delta7d" />
              </button>
            </TableHead>
            <TableHead>
              <button className="flex items-center gap-1 text-xs font-mono hover:text-foreground text-muted-foreground" onClick={() => toggleSort("delta30d")}>
                30d <SortIcon field="delta30d" />
              </button>
            </TableHead>
            <TableHead className="text-xs font-mono text-muted-foreground">URL rankeando</TableHead>
            <TableHead className="text-xs font-mono text-muted-foreground">URL objetivo</TableHead>
            <TableHead>
              <button className="flex items-center gap-1 text-xs font-mono hover:text-foreground text-muted-foreground" onClick={() => toggleSort("lastTracked")}>
                Actualizado <SortIcon field="lastTracked" />
              </button>
            </TableHead>
            <TableHead className="text-xs font-mono text-muted-foreground w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageData.length === 0 ? (
            <TableRow>
              <TableCell colSpan={9} className="text-center text-sm text-muted-foreground py-8">
                Sin keywords que coincidan con los filtros seleccionados
              </TableCell>
            </TableRow>
          ) : (
            pageData.map((row) => (
              <TableRow key={row.id} className="hover:bg-muted/30">
                <TableCell>
                  <div className="flex items-center gap-2">
                    {row.isPriority && <Star className="h-3.5 w-3.5 text-ds-yellow shrink-0" fill="currentColor" />}
                    <span className="text-sm font-medium text-foreground">{row.term}</span>
                    <span className="text-[10px] text-muted-foreground/50 uppercase font-mono">{row.country}</span>
                    {row.cannibalization.length >= 2 && (
                      <span
                        className="text-[9px] text-amber-600 bg-amber-500/10 border border-amber-500/30 rounded px-1 py-0.5 flex items-center gap-0.5"
                        title={`Canibalización: ${row.cannibalization.join(", ")}`}
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        {row.cannibalization.length} URLs
                      </span>
                    )}
                    {row.lastFetchStatus === "FAILED" && (
                      <RerunButton keywordId={row.id} />
                    )}
                  </div>
                </TableCell>
                <TableCell><PositionBadge pos={row.currentPosition} /></TableCell>
                <TableCell><MiniSparkline history={row.history} /></TableCell>
                <TableCell><DeltaBadge delta={row.delta7d} /></TableCell>
                <TableCell><DeltaBadge delta={row.delta30d} /></TableCell>
                <TableCell className="max-w-[180px]">
                  {row.rankingUrl ? (
                    <a href={row.rankingUrl} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1 text-xs text-primary hover:underline truncate">
                      <ExternalLink className="h-3 w-3 shrink-0" />
                      <span className="truncate font-mono">{row.rankingUrl.replace(/^https?:\/\//, "")}</span>
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground/30">—</span>
                  )}
                </TableCell>
                <TableCell className="max-w-[180px]">
                  <TargetUrlCell row={row} onSaved={handleTargetUrlSaved} />
                </TableCell>
                <TableCell>
                  <span className="text-xs text-muted-foreground font-mono">
                    {row.lastTracked
                      ? new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short" }).format(row.lastTracked)
                      : "—"}
                  </span>
                </TableCell>
                <TableCell>
                  <AddToPlanButton
                    compact
                    clientId={clientId}
                    defaults={{
                      title: `Optimizar posición: "${row.term}"`,
                      objective: `Mejorar el ranking de "${row.term}" (actualmente #${row.currentPosition ?? ">30"}) al top 10.`,
                      kind: "CONTENT",
                      mode: "AI",
                      priority: row.isPriority ? 2 : 3,
                      effort: "MEDIUM",
                      category: "meta",
                    }}
                    sourceRef={{
                      module: "keywords",
                      itemId: row.id,
                      snapshot: { term: row.term, currentPosition: row.currentPosition, delta7d: row.delta7d, delta30d: row.delta30d, country: row.country, rankingUrl: row.rankingUrl },
                    }}
                  />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="p-3 border-t border-border flex items-center justify-between">
          <span className="text-xs text-muted-foreground font-mono">Página {page + 1} de {totalPages}</span>
          <div className="flex items-center gap-2">
            <button className="text-xs px-3 py-1 rounded-md bg-muted text-muted-foreground hover:text-foreground disabled:opacity-40 font-mono"
              onClick={() => setPage((p) => p - 1)} disabled={page === 0}>Anterior</button>
            <button className="text-xs px-3 py-1 rounded-md bg-muted text-muted-foreground hover:text-foreground disabled:opacity-40 font-mono"
              onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages - 1}>Siguiente</button>
          </div>
        </div>
      )}
    </div>
  );
}
