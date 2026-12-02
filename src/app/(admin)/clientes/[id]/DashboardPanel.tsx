"use client";

import { useState, useTransition, useCallback, useEffect } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import {
  TrendingUp, TrendingDown, Minus, Download, Loader2,
  Search, HelpCircle, CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Legend, ReferenceLine,
} from "recharts";
import { getDashboardData, type DashboardData, type DashboardFilters, type KpiData, type QueryRow } from "./dashboard-actions";

// ─── Filter bar ─────────────────────────────────────────────────────────────

const RANGES = [
  { value: "7d", label: "7d" },
  { value: "28d", label: "28d" },
  { value: "90d", label: "90d" },
  { value: "12m", label: "12m" },
] as const;

const COMPARE = [
  { value: "previous", label: "Periodo anterior" },
  { value: "year", label: "Año anterior" },
  { value: "none", label: "Sin comparar" },
] as const;

function FilterBar({
  filters,
  onChange,
}: {
  filters: DashboardFilters;
  onChange: (f: Partial<DashboardFilters>) => void;
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      {/* Range */}
      <div className="flex bg-muted rounded-md p-0.5">
        {RANGES.map((r) => (
          <button
            key={r.value}
            onClick={() => onChange({ range: r.value })}
            className={cn(
              "px-2.5 py-1 font-mono text-[0.6rem] rounded transition-colors",
              filters.range === r.value
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Compare */}
      <select
        value={filters.compare}
        onChange={(e) => onChange({ compare: e.target.value as DashboardFilters["compare"] })}
        className="font-mono text-[0.6rem] bg-card border border-border rounded px-2 py-1 text-foreground"
      >
        {COMPARE.map((c) => (
          <option key={c.value} value={c.value}>{c.label}</option>
        ))}
      </select>

      {/* Device */}
      <select
        value={filters.device}
        onChange={(e) => onChange({ device: e.target.value })}
        className="font-mono text-[0.6rem] bg-card border border-border rounded px-2 py-1 text-foreground"
      >
        <option value="all">Todo dispositivo</option>
        <option value="mobile">Móvil</option>
        <option value="desktop">Escritorio</option>
        <option value="tablet">Tablet</option>
      </select>

      {/* Country */}
      <select
        value={filters.country}
        onChange={(e) => onChange({ country: e.target.value })}
        className="font-mono text-[0.6rem] bg-card border border-border rounded px-2 py-1 text-foreground"
      >
        <option value="all">Todo país</option>
        <option value="mex">México</option>
        <option value="usa">Estados Unidos</option>
        <option value="esp">España</option>
        <option value="col">Colombia</option>
        <option value="arg">Argentina</option>
      </select>

      {/* Brand filter */}
      <select
        value={filters.brand}
        onChange={(e) => onChange({ brand: e.target.value as DashboardFilters["brand"] })}
        className="font-mono text-[0.6rem] bg-card border border-border rounded px-2 py-1 text-foreground"
      >
        <option value="all">Todas</option>
        <option value="branded">Marca</option>
        <option value="non-branded">Sin marca</option>
      </select>

      {/* Intent filter */}
      <select
        value={filters.intent}
        onChange={(e) => onChange({ intent: e.target.value })}
        className="font-mono text-[0.6rem] bg-card border border-border rounded px-2 py-1 text-foreground"
      >
        <option value="all">Toda intención</option>
        <option value="informational">Informacional</option>
        <option value="commercial">Comercial</option>
        <option value="transactional">Transaccional</option>
        <option value="navigational">Navegacional</option>
      </select>

      {/* Section (URL prefix) */}
      <input
        type="text"
        value={filters.section}
        onChange={(e) => onChange({ section: e.target.value })}
        placeholder="/blog, /servicios..."
        className="font-mono text-[0.6rem] bg-card border border-border rounded px-2 py-1 text-foreground w-32 placeholder:text-muted-foreground/50"
      />
    </div>
  );
}

// ─── KPI Card ───────────────────────────────────────────────────────────────

function KpiCard({ kpi }: { kpi: KpiData }) {
  const formatValue = (v: number | null, fmt: string) => {
    if (v == null) return "—";
    if (fmt === "number") return v.toLocaleString("es-MX");
    if (fmt === "percent") return `${v}%`;
    if (fmt === "position") return v.toFixed(1);
    return v.toFixed(2);
  };

  const isPositive = kpi.delta != null && kpi.delta > 0;
  const isNegative = kpi.delta != null && kpi.delta < 0;
  // For position, lower is better
  const isGood = kpi.format === "position" ? isNegative : isPositive;
  const isBad = kpi.format === "position" ? isPositive : isNegative;

  return (
    <div className="bg-card rounded-lg border border-border p-4">
      <p className="font-mono text-[0.55rem] text-muted-foreground uppercase tracking-wider mb-1">{kpi.label}</p>
      <div className="flex items-end gap-2">
        <span className="text-2xl font-bold text-foreground leading-none">{formatValue(kpi.value, kpi.format)}</span>
        {kpi.delta != null && (
          <span className={cn(
            "flex items-center gap-0.5 font-mono text-[0.6rem] font-medium pb-0.5",
            isGood ? "text-emerald-500" : isBad ? "text-red-500" : "text-muted-foreground"
          )}>
            {isPositive ? <TrendingUp className="h-3 w-3" /> : isNegative ? <TrendingDown className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
            {Math.abs(kpi.delta)}%
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Intent badge (matches ResearchPanel) ───────────────────────────────────

const INTENT_COLORS: Record<string, string> = {
  informational: "text-ds-blue bg-ds-blue/10 border-ds-blue/30",
  commercial:    "text-yellow-500 bg-yellow-500/10 border-yellow-500/30",
  transactional: "text-emerald-500 bg-emerald-500/10 border-emerald-500/30",
  navigational:  "text-muted-foreground bg-muted border-border",
};

const INTENT_SHORT: Record<string, string> = {
  informational: "Info",
  commercial:    "Comm",
  transactional: "Trans",
  navigational:  "Nav",
};

function IntentBadge({ intent }: { intent: string | null }) {
  if (!intent) return null;
  return (
    <span className={cn("text-[0.5rem] font-mono px-1.5 py-0.5 rounded border", INTENT_COLORS[intent] ?? "bg-muted text-muted-foreground border-border")}>
      {INTENT_SHORT[intent] ?? intent.slice(0, 4)}
    </span>
  );
}

// ─── Query Table ────────────────────────────────────────────────────────────

type QueryTab = "top" | "winners" | "losers" | "questions";

function QueryTable({ queries }: { queries: QueryRow[] }) {
  const [tab, setTab] = useState<QueryTab>("top");
  const [sortKey, setSortKey] = useState<"clicks" | "impressions" | "position">("clicks");
  const [sortAsc, setSortAsc] = useState(false);

  const filtered = (() => {
    switch (tab) {
      case "winners": return queries.filter((q) => q.deltaClicks != null && q.deltaClicks > 0);
      case "losers": return queries.filter((q) => q.deltaClicks != null && q.deltaClicks < 0);
      case "questions": return queries.filter((q) => q.isQuestion);
      default: return queries;
    }
  })();

  const sorted = [...filtered].sort((a, b) => {
    const av = a[sortKey] ?? 0;
    const bv = b[sortKey] ?? 0;
    return sortAsc ? av - bv : bv - av;
  });

  function handleSort(key: typeof sortKey) {
    if (sortKey === key) setSortAsc(!sortAsc);
    else { setSortKey(key); setSortAsc(false); }
  }

  function exportCsv() {
    const header = "Consulta,Intención,Pregunta,Clics,Impresiones,CTR,Posición,Δ Clics,Δ Posición\n";
    const rows = sorted.map((q) =>
      `"${q.query}",${q.intent ?? ""},${q.isQuestion},${q.clicks},${q.impressions},${q.ctr ?? ""},${q.position ?? ""},${q.deltaClicks ?? ""},${q.deltaPosition ?? ""}`
    ).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "consultas-seo.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  const TABS: { key: QueryTab; label: string }[] = [
    { key: "top", label: "Top" },
    { key: "winners", label: "Ganadoras" },
    { key: "losers", label: "Perdedoras" },
    { key: "questions", label: "Preguntas" },
  ];

  return (
    <div className="bg-card rounded-xl border border-border">
      {/* Tabs + export */}
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <div className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "px-2.5 py-1 font-mono text-[0.6rem] rounded transition-colors",
                tab === t.key ? "bg-muted text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button onClick={exportCsv} className="flex items-center gap-1 font-mono text-[0.55rem] text-muted-foreground hover:text-foreground">
          <Download className="h-3 w-3" /> CSV
        </button>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border/50">
              <th className="text-left font-mono text-[0.55rem] text-muted-foreground uppercase px-4 py-2 w-1/3">Consulta</th>
              <th className="text-center font-mono text-[0.55rem] text-muted-foreground uppercase px-2 py-2">Intent</th>
              <th className="text-right font-mono text-[0.55rem] text-muted-foreground uppercase px-2 py-2 cursor-pointer" onClick={() => handleSort("clicks")}>Clics</th>
              <th className="text-right font-mono text-[0.55rem] text-muted-foreground uppercase px-2 py-2 cursor-pointer" onClick={() => handleSort("impressions")}>Impr.</th>
              <th className="text-right font-mono text-[0.55rem] text-muted-foreground uppercase px-2 py-2">CTR</th>
              <th className="text-right font-mono text-[0.55rem] text-muted-foreground uppercase px-2 py-2 cursor-pointer" onClick={() => handleSort("position")}>Pos.</th>
              <th className="text-right font-mono text-[0.55rem] text-muted-foreground uppercase px-2 py-2">Δ</th>
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, 50).map((q, i) => (
              <tr key={i} className="border-b border-border/30 hover:bg-muted/30">
                <td className="px-4 py-1.5 text-foreground truncate max-w-[300px]">
                  <div className="flex items-center gap-1.5">
                    {q.isQuestion && <HelpCircle className="h-3 w-3 text-purple-400 shrink-0" />}
                    <span className="truncate">{q.query}</span>
                  </div>
                </td>
                <td className="px-2 py-1.5 text-center"><IntentBadge intent={q.intent} /></td>
                <td className="px-2 py-1.5 text-right font-mono">{q.clicks.toLocaleString()}</td>
                <td className="px-2 py-1.5 text-right font-mono text-muted-foreground">{q.impressions.toLocaleString()}</td>
                <td className="px-2 py-1.5 text-right font-mono text-muted-foreground">{q.ctr != null ? `${q.ctr}%` : "—"}</td>
                <td className="px-2 py-1.5 text-right font-mono">{q.position ?? "—"}</td>
                <td className="px-2 py-1.5 text-right font-mono">
                  {q.deltaClicks != null && (
                    <span className={cn(q.deltaClicks > 0 ? "text-emerald-500" : q.deltaClicks < 0 ? "text-red-500" : "text-muted-foreground")}>
                      {q.deltaClicks > 0 ? "+" : ""}{q.deltaClicks}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length === 0 && (
        <div className="p-8 text-center">
          <Search className="h-6 w-6 text-muted-foreground/30 mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">Sin consultas para estos filtros</p>
        </div>
      )}
    </div>
  );
}

// ─── Main Dashboard ─────────────────────────────────────────────────────────

export function DashboardPanel({ clientId }: { clientId: string }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // Read filters from URL searchParams with defaults
  const filtersFromUrl: DashboardFilters = {
    range: (searchParams.get("range") as DashboardFilters["range"]) || "28d",
    compare: (searchParams.get("compare") as DashboardFilters["compare"]) || "previous",
    device: searchParams.get("device") || "all",
    country: searchParams.get("country") || "all",
    brand: (searchParams.get("brand") as DashboardFilters["brand"]) || "all",
    intent: searchParams.get("intent") || "all",
    section: searchParams.get("section") || "",
  };

  const [filters, setFilters] = useState<DashboardFilters>(filtersFromUrl);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, startTransition] = useTransition();

  const fetchData = useCallback(() => {
    startTransition(async () => {
      const result = await getDashboardData(clientId, filters);
      setData(result);
    });
  }, [clientId, filters]);

  useEffect(() => { fetchData(); }, [fetchData]);

  function updateFilters(partial: Partial<DashboardFilters>) {
    const next = { ...filters, ...partial };
    setFilters(next);
    // Sync to URL searchParams
    const params = new URLSearchParams();
    if (next.range !== "28d") params.set("range", next.range);
    if (next.compare !== "previous") params.set("compare", next.compare);
    if (next.device !== "all") params.set("device", next.device);
    if (next.country !== "all") params.set("country", next.country);
    if (next.brand !== "all") params.set("brand", next.brand);
    if (next.intent !== "all") params.set("intent", next.intent);
    if (next.section) params.set("section", next.section);
    const qs = params.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data.hasData) {
    return (
      <div className="space-y-6">
        <FilterBar filters={filters} onChange={updateFilters} />
        <div className="bg-card rounded-xl border border-border p-12 text-center">
          <Search className="h-8 w-8 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-sm font-medium text-muted-foreground">Sin datos de dashboard</p>
          <p className="text-xs text-muted-foreground/60 mt-1 max-w-md mx-auto">
            Los snapshots se generan diariamente a las 5:30 AM. Si es un cliente nuevo,
            los datos aparecerán después de la primera corrida del job.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Filters */}
      <FilterBar filters={filters} onChange={updateFilters} />

      {loading && (
        <div className="flex items-center gap-2 font-mono text-[0.6rem] text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Actualizando...
        </div>
      )}

      {/* Section notice */}
      {data.sectionActive && (
        <div className="bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
          <p className="text-[0.6rem] text-amber-700 font-mono">
            Con sección activa, los totales son a nivel página (no sitio completo).
          </p>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {data.kpis.map((kpi) => (
          <KpiCard key={kpi.label} kpi={kpi} />
        ))}
      </div>

      {/* Traffic chart */}
      <div className="bg-card rounded-xl border border-border p-5">
        <p className="font-mono text-[0.6rem] text-muted-foreground uppercase tracking-wider mb-4">Tráfico orgánico</p>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={data.current}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
              tickFormatter={(v: string) => v.slice(5)}
            />
            <YAxis tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const tasks = data.taskMarkers.filter((m) => m.date === label);
                return (
                  <div className="bg-card border border-border rounded p-2 shadow-lg">
                    <p className="font-mono text-[0.6rem] text-muted-foreground mb-1">{String(label)}</p>
                    {payload.map((p, i) => (
                      <p key={i} className="text-[0.65rem]" style={{ color: String(p.color) }}>
                        {p.name}: {(p.value as number)?.toLocaleString()}
                      </p>
                    ))}
                    {tasks.map((t, i) => (
                      <p key={`t${i}`} className="text-[0.6rem] text-emerald-500 mt-1 flex items-center gap-1">
                        <CheckCircle2 className="h-2.5 w-2.5 inline" /> {t.title}
                      </p>
                    ))}
                  </div>
                );
              }}
            />
            <Line type="monotone" dataKey="clicks" stroke="#6366f1" strokeWidth={2} dot={false} name="Clics" />
            {data.comparison.length > 0 && (
              <Line
                data={data.comparison}
                type="monotone"
                dataKey="clicks"
                stroke="#6366f1"
                strokeWidth={1}
                strokeDasharray="5 5"
                dot={false}
                name="Clics (comp.)"
                opacity={0.4}
              />
            )}
            {/* Task completion markers */}
            {data.taskMarkers.map((marker, i) => (
              <ReferenceLine
                key={i}
                x={marker.date}
                stroke="#10b981"
                strokeDasharray="3 3"
                strokeWidth={1}
                label={{
                  value: "✓",
                  position: "top",
                  fill: "#10b981",
                  fontSize: 12,
                }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Intent breakdown + Rank distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Intent stacked bars */}
        {data.intentBreakdown.length > 0 && (
          <div className="bg-card rounded-xl border border-border p-5">
            <p className="font-mono text-[0.6rem] text-muted-foreground uppercase tracking-wider mb-4">Clics por intención</p>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data.intentBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(v) => v.slice(5)} />
                <YAxis tick={{ fontSize: 9 }} />
                <Tooltip contentStyle={{ fontSize: 11, background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} />
                <Bar dataKey="informational" stackId="a" fill="#3b82f6" name="Info" />
                <Bar dataKey="commercial" stackId="a" fill="#eab308" name="Comm" />
                <Bar dataKey="transactional" stackId="a" fill="#10b981" name="Trans" />
                <Bar dataKey="navigational" stackId="a" fill="#6b7280" name="Nav" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Rank distribution bars */}
        {data.rankDistribution.length > 0 && (
          <div className="bg-card rounded-xl border border-border p-5">
            <p className="font-mono text-[0.6rem] text-muted-foreground uppercase tracking-wider mb-4">Keywords por rango</p>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data.rankDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={(v) => v.slice(5)} />
                <YAxis tick={{ fontSize: 9 }} />
                <Tooltip contentStyle={{ fontSize: 11, background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }} />
                <Legend iconSize={8} wrapperStyle={{ fontSize: 10 }} />
                <Bar dataKey="top3" stackId="a" fill="#10b981" name="Top 3" />
                <Bar dataKey="top10" stackId="a" fill="#3b82f6" name="4–10" />
                <Bar dataKey="top20" stackId="a" fill="#6b7280" name="11–20" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Query table */}
      <div>
        <p className="font-mono text-[0.6rem] text-muted-foreground uppercase tracking-wider mb-3">Consultas</p>
        <QueryTable queries={data.queries} />
      </div>
    </div>
  );
}
