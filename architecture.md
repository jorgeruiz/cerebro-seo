# Cerebro SEO — Architecture

**Última actualización:** 2026-12-03 (v14 — keywords: URL objetivo, dedup, superseded, aprobaciones, agent API keywords)

---

## 1. Stack técnico

```
Frontend:    Next.js 14 (App Router) + TypeScript + TailwindCSS + shadcn/ui
Charts:      Recharts (consistencia con Cerebro)
Backend:     Next.js API Routes + tRPC (tRPC pendiente de implementar en Fase 2)
DB:          PostgreSQL 16 + Prisma ORM v5.22
Auth:        NextAuth v4 (Google OAuth — solo equipo interno, sin magic link)
Jobs:        BullMQ v5 + Redis / ioredis v5
Crawler:     Cheerio (default) + Playwright (fallback para SPAs)
Cache:       Redis para datos de DataForSEO (TTL 24h-7d según endpoint)
Deploy:      Easypanel VPS (proyecto separado de Cerebro)
Dev local:   OrbStack — PostgreSQL 16 + Redis 7 via docker-compose (Docker Desktop no arranca en MacBook Air M4 / macOS Tahoe 26.2)
Repo:        github.com/jorgeruiz/cerebro-seo (privado, cuenta personal jorgeruiz)
```

**Notas técnicas importantes:**
- **Prisma v5.22** (no v7): Prisma 7 eliminó soporte de `url` en el datasource del schema y cambió el formato de enums — incompatible con el setup estándar de Next.js. Se usa v5 como versión estable.
- **shadcn estilo `base-nova`**: la versión instalada usa `@base-ui/react` como primitivos (no Radix UI). El patrón `asChild` **no existe** en este estilo. Para links con apariencia de botón, usar `buttonVariants({ variant })` aplicado directamente a `<Link>` de Next.js.
- **tRPC v11 activo**: `@trpc/server` instalado. `appRouter` en `src/server/trpc/router.ts`, handler en `/api/trpc/[trpc]`. `clientesRouter` con `clientes.crear` (admin) y `clientes.listar` (protegido). El endpoint REST `POST /api/clientes` sigue activo en paralelo — se eliminará cuando el wizard frontend migre a tRPC.
- **Roles ADMIN/EDITOR vía `ADMIN_EMAILS`**: env var en Easypanel con emails separados por coma. El callback `jwt` de NextAuth normaliza (lowercase+trim) y evalúa en cada refresh — sin tocar la BD. Todos los usuarios autenticados ven todos los clientes activos. `ClientUser` granular dormido en v1.

---

## 2. Estructura de carpetas (estado real)

```
cerebro-seo/
├── prisma/
│   └── schema.prisma              # Schema completo con todos los modelos
├── src/
│   ├── app/
│   │   ├── (admin)/               # Grupo de rutas admin/editor
│   │   │   ├── layout.tsx         # Verifica sesión + rol; redirige CLIENT a /portal
│   │   │   └── clientes/
│   │   │       ├── page.tsx                   # Listado de clientes (server component)
│   │   │       ├── nuevo/
│   │   │       │   └── page.tsx               # Wizard de alta (3 pasos, client component)
│   │   │       └── [id]/
│   │   │           ├── page.tsx               # Detalle del cliente (server component)
│   │   │           ├── ClientPortadaChart.tsx # Gráfica principal Recharts (client)
│   │   │           └── InsightCards.tsx       # Cards de insights proactivos (client)
│   │   ├── (auth)/
│   │   │   ├── layout.tsx
│   │   │   └── login/
│   │   │       └── page.tsx       # Login: Google OAuth + magic link
│   │   ├── api/
│   │   │   ├── auth/[...nextauth]/route.ts  # Handler NextAuth
│   │   │   ├── clientes/route.ts            # POST: crea cliente (temporal → tRPC Fase 2)
│   │   │   └── jobs/init/route.ts           # GET: inicializa workers (interno, con secret)
│   │   ├── globals.css
│   │   ├── layout.tsx             # Root layout: fuente Inter + SessionProvider
│   │   └── page.tsx               # Redirect a /clientes
│   ├── components/
│   │   ├── layout/
│   │   │   ├── SessionProvider.tsx  # Wrapper "use client" para NextAuth
│   │   │   └── Sidebar.tsx          # Navegación lateral con branding Click Society
│   │   └── ui/                      # shadcn/ui (base-nova): avatar, badge, button,
│   │                                #   card, dropdown-menu, input, label, select, separator
│   ├── env.ts                     # Validación de ENV con Zod al startup
│   ├── lib/
│   │   ├── auth.ts                # NextAuth authOptions + getSession helper
│   │   ├── db.ts                  # Singleton PrismaClient con hot-reload seguro
│   │   ├── redis.ts               # Singleton ioredis (maxRetriesPerRequest: null para BullMQ)
│   │   └── utils.ts               # cn() helper de shadcn
│   ├── middleware.ts              # Protección de rutas via next-auth/middleware
│   ├── server/
│   │   └── jobs/                  # Sistema de multiagentes (ver sección 5)
│   │       ├── init.ts            # Punto de entrada: importa workers + inicia schedulers
│   │       ├── queues.ts          # 5 queues BullMQ + tipos TypeScript de job data
│   │       ├── schedulers.ts      # Cron jobs por cliente (idempotentes con jobId)
│   │       ├── processors/
│   │       │   └── insights-processor.ts  # Lógica InsightsAgent (separada de BullMQ)
│   │       └── workers/
│   │           ├── base-worker.ts         # Factory: logging, ApiUsage, alertas de fallo
│   │           └── insights-worker.ts     # Worker BullMQ (concurrency: 3)
│   └── types/
│       └── next-auth.d.ts         # Extensión de tipos: Session.user.id y Session.user.role
├── components.json                # Config shadcn (style: base-nova)
├── .env.example                   # Plantilla de variables de entorno
├── next.config.mjs
├── package.json                   # Next 14.2, Prisma 5.22, BullMQ 5.76, Anthropic SDK 0.95
├── tailwind.config.ts
└── tsconfig.json
```

**Implementado en Sesión 3 (ahora existe):**
```
src/server/providers/
├── seo-data.ts    # Interface SeoDataProvider + tipos auxiliares
└── dataforseo.ts  # DataForSeoProvider: getKeywordRanking, bulkGetRankings,
                   #   getDomainAuthority, getBacklinksSummary, getOrganicCompetitors,
                   #   getCompetitorPages, getStrikingDistanceKeywords, getKeywordIdeas,
                   #   getTopKeywords, getKeywordGaps, getSerpQuestions, getQuestionKeywords
                   #   + stubs: getKeywordSuggestions, getKeywordVolume, getSerp

src/server/research/
├── types.ts              # ResearchData, ResearchSuggestion, CostBreakdown, ResearchEstimate
└── research-service.ts   # runResearch(), estimateResearchCost(), generateSuggestions()

src/server/sites/
└── resolve-site.ts       # resolveSite(clientId, siteId?) — guard multi-proyecto

scripts/
└── validate-dataforseo.ts  # Script de validación SERP Live (15 queries, ejecutado ×2)

prisma/migrations/
└── 20260510075453_init/    # Primera migración — 21 tablas creadas
    └── migration.sql
```

**Módulos del cliente (todos activos):**
```
src/app/(admin)/clientes/[id]/
├── page.tsx                    # Portada: GSC real, GA4, NextStepsPanel, operativa del mes
├── keywords/page.tsx           # Rankings con sparkline, filtros, export CSV
├── terminos-busqueda/page.tsx  # Queries GSC con filtros
├── trafico-paginas/page.tsx    # Tráfico GA4+GSC fusionado por URL
├── backlinks/page.tsx          # BacklinksAgent: perfil, evolución, cambios semana
├── competencia/page.tsx        # CompetitorAgent: SoV, keyword gaps
├── ai-search/page.tsx          # AI Search Visibility semanal por LLM
├── analisis/page.tsx           # Análisis on-demand Claude Sonnet 4.6
├── oportunidades/page.tsx      # SEO Opportunities algorítmico (5 tipos)
├── reporte/page.tsx            # Reporte mensual Claude + PDF exportable
├── research/page.tsx           # Research hub (tabs: Oportunidades, Keyword Ideas, AEO)
├── keyword-ideas/page.tsx      # Keyword Ideas DataForSEO Labs (accesible via tab Research)
├── timeline/page.tsx           # Eventos/Timeline 7 fuentes 90 días
├── audit/page.tsx              # Site Audit + AEO Readiness (10 checks)
├── contenido/page.tsx          # Plan de Contenido on-demand Claude
├── aeo-research/page.tsx       # AEO/GEO Research (clusters + Claude) (accesible via tab Research)
├── configuracion/page.tsx      # CRUD keywords/competidores/GSC/GA4
├── insights/page.tsx           # Historial insights (tabs: activos/resueltos/ignorados)
├── insights/[insightId]/page.tsx # Detalle de insight
├── AddToPlanButton.tsx         # ★ Modal "Agregar al Plan" (reutilizable desde cualquier módulo)
├── add-to-plan-action.ts      # ★ Server action: crear PlanTask con sourceRef + dedup
└── plan-mensual/               # ★ Plan Mensual completo
    ├── page.tsx                # Página del plan (server component)
    ├── PlanMensualPanel.tsx    # Panel principal: tareas, pasos, acciones, progreso
    ├── TerminalPanel.tsx       # Terminal web interactiva (Agent SDK multi-turn)
    └── actions.ts              # Server actions: execute, void, review, merge
```

**Terminal Web API:**
```
src/app/api/terminal/
├── open/route.ts              # Abre sesión: adquiere locks plan+repo
├── send/route.ts              # Enqueue turn job
├── save/route.ts              # Enqueue save job (build + commit)
├── close/route.ts             # Enqueue close job (WIP commit + release locks)
├── preview/route.ts           # Enqueue diff preview job
└── stream/[sessionId]/route.ts # SSE: Redis XREAD BLOCK + replay from Last-Event-ID
```

**Worker de Plan Mensual (servicio separado — Dockerfile.worker):**
```
src/worker/
├── plan-runner.ts             # Entry point worker
├── task-processor.ts          # Ejecución step-by-step: código (branch) y contenido (directo)
├── terminal-handler.ts        # Worker terminal-sessions queue (Agent SDK multi-turn)
├── repo-manager.ts            # Git ops: branch, merge, commit, revert, PR, build, preview
├── plan-lock.ts               # Redis distributed locks: plan, repo, build semaphore
├── memory-classifier.ts       # Clasifica docs del repo (FULL/TEMPLATE/ABSENT)
├── agent-permissions.ts       # Allowed bash prefixes + contentOnly guard
├── placeholder-guard.ts       # Detecta [COMPLETAR markers en changed files
├── image-executor.ts          # Generación de imágenes AI (Higgsfield + QA)
└── wp-executor.ts             # Ejecución de tareas WordPress vía plugin proxy
```

**Content lane (blog directo a main — sin plan branch):**
```
src/lib/
├── github-blog-publisher.ts   # commitFiles, buildMdxContent, hasSection, publishBlogArticle
└── wp-staged-change.ts        # Tipos NextjsStagedBlogChange (+ WP staged changes)

scripts/
└── normalize-catalog-schemas.ts  # Normaliza headings ## Blog/Landing/Micrositios (dry-run/--apply)
```

**Data steps (ejecutados dentro de Cerebro SEO, sin terminal ni repo):**
```
src/worker/
└── data-step-executor.ts       # keyword_research, apply_keywords
```

Tres carriles de ejecución:
- **Carril de código** (meta tags, landings, técnico): rama del plan → agente con repo → build → PR → merge.
- **Carril de contenido** (blogs Next.js): Claude genera datos del artículo → staged en PlanStep → user revisa → "Publicar" → commit atómico a main vía GitHub API. Sin rama, sin PR, sin merge.
- **Carril de datos** (keyword research, análisis): APIs internas (DataForSEO, GSC, GA4) + Claude → stagedChange → HUMAN aprueba → AI aplica a BD. Sin terminal ni repo.

**Catálogo de tareas v2** (`src/lib/plan/task-catalog.ts`):
- 29 actionTypes como enum cerrado. Cada entrada tiene: steps por plataforma, gates, signals, negativeSignals, acceptance, complexity, risk, wordRange.
- `resolveStepsWithCapabilities()` degrada AI→HUMAN si falta endpoint WP.
- `DEPRECATED_ALIASES` mapea tipos legacy a los canónicos.
- `WORD_RANGES`: informational (1200-1800), short_answer_aeo (600-900), landing (800-1200).

**Clasificador** (`src/lib/plan/classify-task.ts`):
- `classifyTask()`: Claude tool-use con enum cerrado + validación determinista (disambiguation, negative signals, confidence threshold 0.75).
- `classifyTaskQuick()`: señales-only, sin LLM — solo para tests y pre-filtros, nunca como clasificador final.
- Disambiguation: 40 reglas declarativas en `src/lib/plan/disambiguation.ts`.

**Gates** (`src/lib/plan/plan-gates.ts`):
- G1-G8 evaluados antes de descomponer. G1 (cliente activo), G3 (githubRepo), G7 (anti-canibalización) tienen lógica real. G4-G6, G8 diferidos a ejecución.

**Evidence** (`src/lib/plan/task-data-resolver.ts`):
- Queries a BD (audit issues, keywords, targets) inyectadas en prompts de pasos.

**Decomposer** (`src/server/jobs/processors/task-decomposer.ts`):
- Flow: classifyTask() → evaluateGates() → getCatalogEntry() → resolveStepsWithCapabilities() → resolveTaskEvidence() → crear PlanSteps.
- LLM NO genera estructura — solo llena parámetros dentro de steps del catálogo.
- Estados: NEEDS_DEFINITION (clasificación fallida), NEEDS_INPUT (inputs incompletos), BLOCKED (gate fallido).

**Post-completion** (`src/lib/task-verifier.ts`, `src/lib/notion-bitacora.ts`):
- Botón "Verificar": fetch URL producción → meta tags, schema, HTTP status (✓/⚠/✗).
- Botón "Cargar a Notion": Bitácora (1 entrada/tarea) + Estrategia Mensual.
  - Draft persistido en MonthlyPlan.notionReport ANTES de enviar.
  - Idempotente: notionBitacoraIds y notionEstrategiaId evitan duplicados en retry.
  - Cerebro web endpoints: POST /api/internal/bitacora y /api/internal/estrategia.

**Política de plataforma** (`src/lib/platform-policy.ts`):
- `getPlatformPolicy(platform)` — fuente única de verdad para: executable, needsRepo, closeFlow, kindLabels, humanReasons, usesTerminal, ineligibilityReason.
- Reemplaza los if/else dispersos en actions.ts, decomposer, site-platform.

**Paquetes de infraestructura** (`src/lib/plan/packages/`):
- PackageDefinition interface: id, preflight, detect, installSteps, verify.
- blog-contract.ts: single source of truth para rutas (content/blog/{slug}.mdx, public/blog/{slug}/portada.webp), frontmatter, heading ## Blog, write prefixes.
- SitePackage model: tracks installed packages per site (status, version, installedBy).
- blog_bootstrap (v1): detect uses blog-contract regexes + /blog route; install via agent with contract paths.
- landing_bootstrap, microsite_bootstrap: v0 (defined, not active).
- install_package actionType: creates PlanTask from PackageDefinition.installSteps.
- Análisis recibe "PAQUETES:" en contexto; G4 remedy enlaza al paquete faltante.

**Composición del plan** (`src/lib/plan/plan-composer.ts`, `plan-bridge.ts`):
- ClientPlanConfig: maxTasks, mix (urgentCap/easyWinTarget/strategicTarget), categoryMinimums, humanMinutesCap, apiCostCapUsd. Stored in Client.planConfig (Json?).
- classifyCandidateType: urgent/easy_win/strategic. Urgencia per-candidate (no global): fix_broken_links solo urgent si el destino tenía tráfico.
- scoreCandidate: impact × confidence ÷ effort × categoryWeight.
- composePlan: 5 fases — prerrequisitos (install_package que desbloquea, antes de cuotas) → urgentes (tope 30%) → mínimos categoría → easy wins → estratégicas.
- install_package como prerrequisito: no consume cuota strategic, muestra unblocks[].
- selectionReason/exclusionReason en cada candidata. Determinístico.
- plan-bridge: computeTrafficDeltas (PageMetric 28d vs 28d), per-candidate urgency signals (cruza AuditIssue con PageMetric), package candidates determinísticas, dedup 3 meses.
- Análisis genera candidatas en 6 categorías (no 3 bloques). priority/effort/mode del LLM ignorados — salen del catálogo.
- Flow: Análisis → actionComposeProposal → composeProposal (bridge) → composePlan → ProposalPanel (UI) → actionConfirmProposal → actionSendToPlan.

**Templates legacy** (`src/lib/task-templates.ts`):
- `resolveTaskMode(steps)` = fuente de verdad para task.mode (still used).
- `DECOMPOSER_VERSION` = versión del generador (para redo de tareas outdated).

**Preflight del plan** (en actions.ts):
- `actionRunPreflight()` verifica: sitio, URL, plataforma, repo (Next.js), cerebroClientId (WP).
- `actionFixPreflight()` aplica correcciones inline (dropdown plataforma, input URL/repo).
- "Activar plan" deshabilitado hasta que todo pase.

**Análisis en background** (insights-worker.ts):
- Job `analysis:generate` en cola `ai-analysis` — no bloquea UI.
- Botón "En 2° plano" en AnalysisPanel.

**Pre-push hook**: `.git/hooks/pre-push` corre `next lint` antes de cada push.

**Lógica AEO/GEO y análisis:**
```
src/lib/
├── aeo-readiness.ts            # Scoring AEO (puro, sin Prisma): buildAeoReport()
├── aeo-classify.ts             # Clasificación clusters AEO/GEO con Claude
├── claude-analysis.ts          # Análisis on-demand Claude Sonnet 4.6
├── claude-content-plan.ts      # Plan de contenido on-demand
└── seo-advisor/                # Asesor SEO (NextStepPlan)
    ├── advisor-processor.ts    # Prompt + Claude + post-procesado + plan mensual
    ├── signals.ts              # Señales determinísticas desde BD (score breakdown, top pages, gaps)
    ├── preconditions.ts        # Steps de setup sin Claude
    ├── validation.ts           # Zod schema para NextStep
    └── types.ts                # 8 kinds, origin (data/ai-insight)

src/server/crawler/
├── site-crawler.ts             # Crawler Cheerio BFS 50 págs
└── aeo-prober.ts               # Prober AEO: 10 checks vía fetch ($0 costo)
```

**Pendiente de implementar:**
```
src/
└── server/
    └── trpc/routers/clientes.ts   # Migración de POST /api/clientes → tRPC (deuda técnica)
```

---

## 3. Modelo de datos (schema real, v2)

### Modelos NextAuth (agregados en sesión 2)

```prisma
enum UserRole { ADMIN EDITOR CLIENT }

model User {
  id            String    @id @default(cuid())
  name          String?
  email         String    @unique
  emailVerified DateTime?
  image         String?
  role          UserRole  @default(EDITOR)
  createdAt     DateTime  @default(now())
  accounts      Account[]
  sessions      Session[]
}

model Account {
  id                String  @id @default(cuid())
  userId            String
  user              User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  type              String
  provider          String
  providerAccountId String
  refresh_token     String? @db.Text
  access_token      String? @db.Text
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String? @db.Text
  session_state     String?
  @@unique([provider, providerAccountId])
}

model Session {
  id           String   @id @default(cuid())
  sessionToken String   @unique
  userId       String
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  expires      DateTime
}

model VerificationToken {
  identifier String
  token      String   @unique
  expires    DateTime
  @@unique([identifier, token])
}
```

### ApiUsage — columnas reales (verificado contra BD 2026-05-10)

```prisma
model ApiUsage {
  id       String   @id @default(cuid())
  provider String                          // "dataforseo", "anthropic", etc.
  endpoint String                          // e.g. "serp/organic/live/validation"
  cost     Decimal  @db.Decimal(10, 6)    // CUIDADO: es "cost", no "costUsd"
  clientId String?
  date     DateTime @default(now())        // CUIDADO: es "date", no "createdAt"

  @@index([provider, date])
  @@index([clientId, date])
}
```

> **Nota para queries manuales:** usar `cost` y `date`, no `costUsd` ni `createdAt`. Ejemplo:
> ```sql
> SELECT provider, endpoint, cost, date FROM "ApiUsage" ORDER BY date DESC LIMIT 10;
> ```

### Modelos de negocio (campos nuevos vs v1 marcados con ★)

Los modelos base (Client, Site, MonthlyCycle, Task, Hypothesis, Keyword, KeywordRanking, Competitor, Audit, Backlink, PageMetric, Insight, TimelineEvent, AiSearchVisibility, ClientUser, ApiUsage) mantienen la misma estructura. Campos y modelos agregados:

```prisma
model Insight {
  // ... campos base sin cambios ...
  suggestedAction  String?  @db.Text  // ★ acción recomendada en lenguaje natural
  dataPoints       Json?              // ★ evidencia numérica que soporta el insight
}

model KeywordRanking {
  // ... campos base sin cambios ...
  delta  Int?  // ★ cambio de posición vs período anterior
}

model Competitor {
  // ... campos base sin cambios ...
  snapshotData  Json?  // ★ último snapshot de DataForSEO Labs (DA, traffic, keywords)
}

model Audit {
  // ... campos base sin cambios ...
  summary  String?  @db.Text  // ★ resumen en lenguaje natural generado por Haiku 4.5
}

// ★ nuevo modelo: registro de ejecución de jobs para observabilidad
model JobLog {
  id        String   @id @default(cuid())
  jobName   String
  clientId  String?
  status    String   // success | failed
  error     String?  @db.Text
  attempts  Int
  createdAt DateTime @default(now())
  @@index([jobName, createdAt])
}

// ★ nuevo modelo (Sesión 34): planes de contenido on-demand generados por Claude
model ContentPlan {
  id           String   @id @default(cuid())
  clientId     String
  month        String                       // YYYY-MM del ciclo al que pertenece
  ideas        Json                         // ContentPlanResult serializado
  model        String                       // "claude-sonnet-4-6"
  inputTokens  Int      @default(0)
  outputTokens Int      @default(0)
  cost         Decimal  @db.Decimal(10, 6)
  triggeredBy  String?                      // email del usuario que lo generó
  createdAt    DateTime @default(now())

  client       Client   @relation(fields: [clientId], references: [id])

  @@index([clientId, createdAt])
}

// ★ nuevo modelo (Sesión 36): investigación AEO/GEO con clusters de preguntas
model AeoResearch {
  id            String   @id @default(cuid())
  clientId      String
  seeds         String[]
  clusters      Json                       // AeoResearchResult serializado
  model         String
  inputTokens   Int      @default(0)
  outputTokens  Int      @default(0)
  cost          Decimal  @db.Decimal(10, 6)
  questionCount Int      @default(0)
  triggeredBy   String?
  createdAt     DateTime @default(now())

  client        Client   @relation(fields: [clientId], references: [id])

  @@index([clientId, createdAt])
}

// ★ NextStepPlan: ELIMINADO en S2f (migración remove_nextstepplan). El asesor SEO
// ahora genera PlanTasks directamente via claude-analysis.ts → add-to-plan-action.ts.

// ★ nuevo modelo (S4a): sesiones de terminal web interactiva
model TerminalSession {
  id           String   @id @default(cuid())
  planId       String
  taskId       String?
  userId       String
  agentSessionId String?                  // Agent SDK session ID para resume
  status       String   @default("OPEN") // OPEN | CLOSED
  messageCount Int      @default(0)
  totalCost    Decimal  @db.Decimal(10, 6) @default(0)
  inputTokens  Int      @default(0)
  outputTokens Int      @default(0)
  bitacora     String?  @db.Text          // Resumen generado al cerrar
  createdAt    DateTime @default(now())
  closedAt     DateTime?

  plan         MonthlyPlan @relation(fields: [planId], references: [id])

  @@index([planId, status])
}

// ★ PlanTask.sourceRef (S2f): JSON con {module, itemId?, snapshot} para trazabilidad
// de origen (keywords, audit, competencia, etc.) y deduplicación en add-to-plan.

// ★ Audit.aeoScore (Sesión 35): score 0-100 de legibilidad para IA, nullable para audits viejos
model Audit {
  // ... campos base ...
  aeoScore     Int?                        // 0-100, solo en audits "complete"
}
```

**Enums sin cambios:** `SeoPlan`, `ClientStatus`, `CycleStatus`, `TaskStatus`, `ValidationStatus`, `BacklinkStatus`, `InsightType`, `EventType`.

---

## 4. Dockerfile y estrategia de migraciones

### Estructura del Dockerfile (capas independientes)

```dockerfile
# Capa 1: dependencias npm (invalidada solo si package.json cambia)
COPY package.json package-lock.json ./
RUN npm ci

# Capa 2: Prisma (invalidada solo si prisma/schema.prisma cambia)
# SEPARADA del código fuente para evitar regenerar cliente en cada cambio de src/
COPY prisma ./prisma
RUN npx prisma generate

# Capa 3: código fuente (invalidada en cada cambio)
COPY . .
RUN SKIP_ENV_VALIDATION=1 NODE_OPTIONS="--max-old-space-size=4096" npm run build
```

La separación de la capa Prisma antes del `COPY . .` es crítica. Sin ella, cualquier cambio en `src/` invalida `prisma generate` y el build completo — costoso en Easypanel donde cada capa se sube.

> **Heap de Node en build:** `next build` requiere mínimo ~4GB de heap. El default de Node (~1.5GB) agota el heap a los ~270s en Easypanel y falla con OOM. `NODE_OPTIONS` es local al `RUN` — no queda en la imagen ni afecta el runtime.

### Variables de entorno en build

Las variables de producción (DATABASE_URL, NEXTAUTH_SECRET, etc.) **no están disponibles en build time** — Easypanel las inyecta solo en runtime. El Dockerfile usa ARG + ENV con placeholders solo para que `npm run build` no falle por validación de env:

```dockerfile
ARG DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder"
ENV DATABASE_URL=$DATABASE_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN SKIP_ENV_VALIDATION=1 NODE_OPTIONS="--max-old-space-size=4096" npm run build
# Limpiar vars placeholder — las reales vienen de Easypanel en runtime
ENV DATABASE_URL=""
```

`SKIP_ENV_VALIDATION=1` hace bypass de `envSchema.parse` en `src/env.ts`. En runtime la validación corre normalmente.

### Estrategia de migraciones

**Flujo correcto:**
1. Local: `DATABASE_URL="..." npx prisma migrate dev --name nombre_descriptivo`
2. Commit del archivo `prisma/migrations/<timestamp>_<nombre>/migration.sql`
3. Push → Easypanel hace nuevo build → `startup.mjs` corre `node_modules/.bin/prisma migrate deploy`
4. `migrate deploy` es idempotente: aplica solo migraciones pendientes según `_prisma_migrations`

**Si se aplicó SQL raw de emergencia en producción:**
```bash
# 1. Crear el archivo migration.sql con el SQL exacto que se aplicó
mkdir -p prisma/migrations/20YYMMDDHHMMSS_nombre
echo "ALTER TABLE ..." > prisma/migrations/20YYMMDDHHMMSS_nombre/migration.sql

# 2. Registrar con prisma migrate resolve (calcula checksum real del archivo)
DATABASE_URL="..." npx prisma migrate resolve --applied 20YYMMDDHHMMSS_nombre

# 3. Verificar
DATABASE_URL="..." npx prisma migrate status
```
Nunca hacer INSERT manual a `_prisma_migrations` — Prisma verifica el checksum SHA-256 y falla si no coincide con el archivo SQL real.

### Variables de entorno críticas en producción (Easypanel)

| Variable | Valor en Easypanel | Notas |
|---|---|---|
| `REDIS_URL` | `redis://default:[pwd]@apps_cerebro-seo-redis:6379` | Hostname Easypanel: `<proyecto>_<servicio>` — underscore separa proyecto de servicio, guiones se preservan dentro del nombre del servicio. Password embebido. |
| `NEXTAUTH_URL` | `https://seo.clicksociety.com.mx` | URL pública. NO `localhost`. |
| `NEXTAUTH_URL_INTERNAL` | `https://seo.clicksociety.com.mx` | Igual que `NEXTAUTH_URL`. Si apunta a `localhost`, el middleware falla en el contenedor. |
| `DATABASE_URL` | `postgresql://cerebro:[pwd]@apps_cerebro-db:5432/cerebro_seo` | BD interna Easypanel. Servicio Postgres `cerebro-db` (host interno `apps_cerebro-db`), compartido con cerebro-web. La DB de Cerebro SEO es `cerebro_seo`; la de cerebro-web es `cerebro_db`. Rotar password en sesión coordinada con ambos servicios. |
| `ADMIN_EMAILS` | `jorge@clicksociety.com.mx,felix@clicksociety.com.mx` | Lista de emails ADMIN, separados por coma sin espacios. Cambios requieren restart del servicio. |

> **Nota Redis**: `ioredis` usa dos clientes en el código. `redis` (cache) tiene `maxRetriesPerRequest: 0` + `enableOfflineQueue: false` para fallar rápido. `redisBullMQ` tiene `maxRetriesPerRequest: null` como requiere BullMQ. Ambos tienen `.on('error', ...)` listener para evitar crash por excepción no manejada.

---

## 4. Provider Layer

Toda integración con APIs externas de SEO se abstrae detrás de `SeoDataProvider`. Permite cambiar/agregar proveedores sin tocar lógica de negocio ni frontend.

**Estado:** ✅ Implementado (Sesión 3). Archivos: `src/server/providers/seo-data.ts` y `src/server/providers/dataforseo.ts`.

```typescript
// src/server/providers/seo-data.ts

export interface SeoDataProvider {
  name: string;

  // Rankings
  getKeywordRanking(params: {
    keyword: string;
    domain: string;
    country: string;
    language: string;
  }): Promise<RankingResult>;
  bulkGetRankings(keywords: KeywordQuery[]): Promise<RankingResult[]>;

  // Backlinks
  getBacklinks(domain: string, options?: BacklinkOptions): Promise<Backlink[]>;
  getDomainAuthority(domain: string): Promise<number>;

  // Keyword research
  getKeywordSuggestions(seed: string, country: string): Promise<KeywordSuggestion[]>;
  getKeywordVolume(keywords: string[], country: string): Promise<KeywordVolume[]>;

  // Competitor analysis
  getCompetitorOverview(domain: string): Promise<CompetitorData>;
  getOrganicCompetitors(domain: string): Promise<string[]>;

  // SERP
  getSerp(keyword: string, country: string): Promise<SerpResult>;
}

export class DataForSeoProvider implements SeoDataProvider { /* ... */ }
```

**Métodos implementados en DataForSeoProvider:**
- `getKeywordRanking()` — SERP Live, depth 100, con retry exponencial
- `bulkGetRankings()` — SERP Standard Queue con polling (max 10 min, batches de 100)
- `getDomainAuthority()` — Labs Domain Rank, cache Redis 7d
- `getBacklinksSummary()` — Backlinks Summary, cache Redis 24h

**Stubs (Fase 2-3):** `getKeywordSuggestions`, `getKeywordVolume`, `getCompetitorOverview`, `getOrganicCompetitors`, `getSerp`.

**Nota de costos DataForSEO:** el precio base $0.002/query es para depth:10. depth:100 cuesta $0.0155/query ($0.002 + 9 × $0.0015). Para tracking masivo en producción usar Standard Queue.

**Beneficios:**
- Swap del provider sin refactorizar frontend ni lógica de negocio.
- Tests con `MockProvider` trivial.
- Cada llamada se loggea en `ApiUsage` con costo y `clientId`.

---

## 4b. Higgsfield — Generación de imágenes AI

**API:** `https://api.higgsfield.ai` — REST async (submit + poll).
**Auth:** `Key {HIGGSFIELD_KEY_ID}:{HIGGSFIELD_KEY_SECRET}` (env vars del worker).
**Modelo:** `recraft/v4.1/text-to-image` ($0.035/imagen).
**Flujo:** POST /{model} → poll GET /requests/{id}/status (backoff 2s→10s, timeout 120s) → completed/failed/nsfw.

**Implementación:** `src/worker/image-executor.ts`
- Genera imagen → optimiza con sharp (WebP, max 1600px, <200KB) → QA con Claude Vision → upload
- WP: POST /media via proxy + PUT /update con featured_image_id
- Next.js: escribe en public/images/blog/ + actualiza frontmatter MDX
- Límites: max 2 imágenes/tarea, costos en ApiUsage (provider="higgsfield")
- Guard blog-only en worker (no solo en prompt del decomposer)
- Fallos → WAITING_HUMAN con motivo explícito

**Restricciones:**
- Solo imágenes conceptuales/ilustraciones para blogs. Landings/servicios → HUMAN siempre.
- Si la imagen necesita personas/productos/instalaciones reales → HUMAN.
- Brand colors: WP vía GET /kit, Next.js vía DESIGN.md.

---

## 5. Sistema de Multiagentes (infraestructura transversal)

El sistema de multiagentes ya está construido como infraestructura. No es una fase del roadmap — es la capa de inteligencia que acompaña todo el sistema. Los agentes se activan conforme las fases proveen datos reales.

### Arquitectura

```
BullMQ Scheduler (cron)
├── Queue: data-collection   → agentes de recolección (sin Claude)
├── Queue: ai-analysis       → agentes que usan Claude API
└── Queue: sync              → sincronización con Cerebro/Notion
```

Los agentes coordinan a través de:
- **Redis** — estado temporal, cache de APIs, resúmenes entre agentes (TTL por tipo de dato)
- **PostgreSQL** — outputs permanentes
- **BullMQ job chaining** — un job encola el siguiente al terminar

### Los 9 agentes

| Agente | Queue | Modelo Claude | Estado |
|---|---|---|---|
| InsightsAgent | ai-analysis | Sonnet 4.6 | ✅ Activo |
| CrawlerAgent (Site Audit) | data-collection | Sin Claude | ✅ Activo (semanal quick + mensual complete) |
| RankTrackingAgent | data-collection | Sin Claude | ✅ Activo (diario priority + semanal bulk) |
| CerebroSyncAgent | sync | Sin Claude | ✅ Activo (6h clientes + 15min tareas) |
| BacklinksAgent | data-collection | Sin Claude | ✅ Activo (jueves 5 AM) |
| CompetitorAgent | data-collection | Sin Claude | ✅ Activo (días 1 y 15, 7 AM) |
| AiSearchAgent | data-collection | Haiku 4.5 | ✅ Activo (viernes 6 AM) |
| CycleCloseAgent | ai-analysis | Sonnet 4.6 | ✅ Activo (día 1 del mes) |
| ReportAgent | ai-analysis | Sonnet 4.6 | ✅ Activo (día 2 del mes) |

### InsightsAgent — optimización de contexto

El InsightsAgent usa Sonnet 4.6 con prompt caching de 3 bloques:

| Bloque | Contenido | Cambia | Cache |
|---|---|---|---|
| A | System prompt + perfil cliente + objetivos del ciclo | Nunca en el mes | ✅ `cache_control: ephemeral` |
| B | Tendencias diarias (rankings resumidos, audit score) | 1× por día | ✅ TTL 25h en Redis |
| C | Contexto del trigger (ranking drop, audit complete, etc.) | Cada llamada | ❌ dinámico |

**Costo estimado por ejecución:** ~$0.022 (con 75-80% de tokens desde caché).
**Costo mensual para 10 clientes (diario):** ~$8-10 USD.

**Regla maestra:** Claude nunca recibe datos crudos. Un audit de 500 páginas llega a Claude como ~200 tokens (agrupado por tipo de issue). Rankings de 200 keywords llegan como resumen agregado en Redis.

### Cuándo usar cada modelo

| Tarea | Modelo |
|---|---|
| Narrar resumen de audit | Haiku 4.5 |
| Clasificar keywords por intent | Haiku 4.5 |
| Resumen ejecutivo del reporte (sintetiza secciones ya escritas) | Haiku 4.5 |
| Generar insights proactivos (correlación múltiples fuentes) | Sonnet 4.6 |
| Validar hipótesis con datos del mes (razonamiento causal) | Sonnet 4.6 |
| Narrativa del reporte mensual | Sonnet 4.6 |
| Análisis estratégico inter-mensual (desde Cerebro chat) | Opus 4.7 |
| Scores, clasificaciones determinísticas | Algoritmo (sin Claude) |

### Redis key namespace

```
# Cache de APIs externas
cache:dataforseo:domain:{domain}:rank        TTL 7d
cache:dataforseo:backlinks:{domain}:summary  TTL 24h
cache:dataforseo:kw:{kw}:{country}:volume    TTL 30d

# Idempotencia de jobs
job:tracking:{clientId}:{dateISO}:done       set de keywordIds procesados
job:audit:{siteId}:{dateISO}:inprogress      lock flag, TTL 2h

# Resúmenes entre agentes (evitar re-computar)
agent:rankings:{clientId}:summary:{weekISO}  RankingsSummary JSON, TTL 48h
agent:audit:{siteId}:latest                  AuditOutput comprimido, TTL 8h

# Contexto para prompt caching (InsightsAgent)
insights:ctx:{clientId}:{yearMonth}:profile  Bloque A, TTL resto del mes + 2d
insights:ctx:{clientId}:{dateISO}:trends     Bloque B, TTL 25h
insights:ran:{clientId}:{dateISO}:{trigger}  Idempotencia, TTL 25h
```

---

## 6. Jobs en background

| Job | Agente | Frecuencia | Estado |
|---|---|---|---|
| `tracking:rankings-priority` | RankTrackingAgent | Diario 3 AM | ✅ Activo |
| `tracking:rankings-bulk` | RankTrackingAgent | Lunes 4 AM | ✅ Activo |
| `crawler:audit-quick` | CrawlerAgent | Miércoles 2 AM | ✅ Activo |
| `crawler:audit` | CrawlerAgent | Día 1 del mes, 1 AM | ✅ Activo (+ AEO Readiness en complete) |
| `insights:generate` | InsightsAgent | Diario 6 AM | ✅ Activo |
| `sync:cerebro` | CerebroSyncAgent | Cada 6 horas | ✅ Activo (upsert + lista blanca) |
| `sync:cerebro-tasks` | CerebroSyncAgent | Cada 15 min | ✅ Activo (por cliente SEO) |
| `analysis:backlinks` | BacklinksAgent | Jueves 5 AM | ✅ Activo |
| `analysis:competitors` | CompetitorAgent | Días 1 y 15, 7 AM | ✅ Activo |
| `analysis:ai-search` | AiSearchAgent | Viernes 6 AM | ✅ Activo |
| `cycle:close` | CycleCloseAgent | Día 1 del mes, 2 AM | ✅ Activo |
| `report:monthly` | ReportAgent | Día 2 del mes, 6 AM | ✅ Activo |

---

## 7. Integración con Cerebro

**Decisión tomada (07-may-2026):** REST API interna con shared secret. Descartado Prisma multi-schema.

### Bridge bidireccional (operativo)
- `src/lib/cerebro-bridge.ts` — sync clientes y tareas desde Cerebro/Notion
- Workers BullMQ: `sync:cerebro` (6h) + `sync:cerebro-tasks` (15min por cliente SEO)
- Upsert por `cerebroClientId`, lista blanca de estados Notion

### Endpoints internos (legacy, pendientes de decisión)
- `/api/internal/recommendations` — plan mensual para consumidores externos
- 5 callers: Oportunidades, Audit Issues, Plan de Contenido, AEO Research, Análisis Claude
- Análisis Claude usa `decomposeAction()` (Claude Sonnet) para descomponer acciones compuestas en sub-tareas antes de enviar
- Fire-and-forget (no persiste envíos en BD de Cerebro SEO)

### Endpoints internos expuestos por Cerebro SEO
- `GET /api/internal/cerebro/clients/[id]/monthly-summary` — resumen mensual para Cerebro
- `GET /api/internal/diagnostico` — diagnóstico técnico del cliente
- `GET /api/internal/recommendations` — recomendaciones priorizadas
- `GET /api/internal/constructor/metrics` — métricas para Constructor

Ver `integration_cerebro.md` para detalle de contratos de datos.

---

## Plan Mensual — Motor de ejecución con Agent SDK

### Arquitectura general

El plan mensual ejecuta tareas SEO directamente sobre repos Next.js de clientes
usando Claude Agent SDK (`@anthropic-ai/claude-agent-sdk` → `query()`).

```
Proceso web (Next.js)                   Worker separado (plan-runner.ts)
┌──────────────────────────┐            ┌──────────────────────────────────┐
│ PlanMensualPanel.tsx      │            │ Cola: plan-task-execution        │
│  - Execute task           │ ──Redis──▶│  concurrency: 1                  │
│  - Void task (git revert) │            │  1. Acquire plan+repo locks      │
│  - Submit for Review      │            │  2. Checkout plan branch         │
│  - Merge plan             │            │  3. Merge default into plan      │
│                           │            │  4. Classify memory              │
│ TerminalPanel.tsx         │            │  5. For each step:               │
│  - SSE stream via Redis   │ ──Redis──▶│     AI: agent + build + guard    │
│  - Send/Save/Preview/Close│            │     HUMAN: pause → WAITING      │
│                           │            │  6. Commit + Push + Create PR    │
│ AddToPlanButton.tsx       │            │  7. Task → DONE or WAITING       │
│  - Agregar desde módulo   │            │                                  │
│  - Dedup por sourceRef    │            │ Cola: terminal-sessions          │
│  - Enqueue decomposition  │            │  concurrency: 1                  │
└──────────────────────────┘            │  - Agent SDK multi-turn          │
                                         │  - Save: build + commit          │
                                         │  - Close: WIP commit + bitácora  │
                                         └──────────────────────────────────┘
```

### Branch-per-plan

Cada plan mensual trabaja en su propia rama: `plan/{slug}-{YYYY-MM}`.
- Commits etiquetados `[task:<id>] <título>`
- Merge default → plan antes de cada tarea (detecta conflictos)
- PR automático al completar primera tarea, actualizado en cada tarea siguiente
- Void = `git revert` de commits `[task:<id>]` (nunca force push)
- Submit for Review: guard `[COMPLETAR` + audit de commits (todos [task:id] son DONE)
- Merge: API GitHub merge commit → actualiza plan status

### Locks distribuidos (Redis)

| Lock | Key | Propósito | TTL |
|------|-----|-----------|-----|
| Plan Lock | `plan-lock:{planId}` | Solo una tarea o terminal por plan | 30min, auto-renew 5min |
| Repo Lock | `repo-lock:{githubRepo}` | Evitar git ops concurrentes en mismo repo | 30min, auto-renew 5min |
| Build Semaphore | `build-semaphore` | Una sola build a la vez en el VPS | 15min wait, throw BUILD_BUSY |

### Memory classifier

Clasifica 4 archivos del repo del cliente para determinar si tiene suficiente contexto:
- `docs/site-spec.md` — especificación del sitio
- `docs/site-map.md` — mapa de rutas
- `docs/site-state.md` — estado actual
- `docs/catalog-schemas.md` — catálogo de productos/servicios

Estados: FULL (>200 chars útiles), TEMPLATE (solo headings), ABSENT.

**Gate granular por tipo de tarea:**
- CODE: requiere spec + map + state FULL
- CONTENT (blog): requiere lo anterior + catalog-schemas con sección `## Blog`
- CONTENT (landing): lo anterior + sección `## Landing Pages`

### Placeholder guard

Archivos modified/added que contienen `[COMPLETAR` bloquean:
- Tareas AI: no pasan a DONE (el agente debe completar todo)
- Submit for Review: rechazado si hay placeholders en la rama

### Terminal Web

Sesión interactiva con Agent SDK para tareas HYBRID/HUMAN.

**Flujo:**
1. `POST /api/terminal/open` — crea TerminalSession, adquiere locks plan+repo
2. `POST /api/terminal/send` — enqueue turn job (Agent SDK `query()` con `resume: sessionId`)
3. `GET /api/terminal/stream/[sessionId]` — SSE con Redis XREAD BLOCK
4. `POST /api/terminal/preview` — git diff stat + per-file diff
5. `POST /api/terminal/save` — build + commit + push + update PR
6. `POST /api/terminal/close` — WIP commit si unsaved, bitácora a BD, release locks

**Inactivity:** 60min inactividad, 120min máximo total. Checker cada 2min.

### Add-to-Plan (S2f)

Botón "Agregar al Plan" disponible en 9 módulos del cliente. Crea PlanTask con `sourceRef` (module + itemId + snapshot) para trazabilidad y deduplicación. Enqueue task-decompose job para que Claude genere los PlanSteps.

### Colas BullMQ

| Cola | Propósito |
|------|-----------|
| `plan-task-execution` | Ejecución de tareas del plan (worker) |
| `terminal-sessions` | Turnos de terminal web (worker) |
| `task-decompose` | Descomposición de tareas en pasos (proceso web, ai-analysis) |
| `ai-analysis` | InsightsAgent + advisor + análisis (proceso web) |
| `data-collection` | Rankings, backlinks, competitors, AI search (proceso web) |

### Variables de entorno (solo worker)

| Variable | Descripción |
|---|---|
| `GITHUB_PAT_CLIENT_REPOS` | Token GitHub con acceso a repos de clientes |
| `WORKSPACES_DIR` | Ruta al volumen persistente para repos clonados |
| `AGENT_MAX_TURNS` | Máx turnos del agente (default: 30) |
| `AGENT_TIMEOUT_MIN` | Timeout en minutos (default: 10) |
| `AGENT_MAX_BUDGET_USD` | Presupuesto máximo por tarea (default: $2.00) |
| `ANTHROPIC_API_KEY` | API key para Claude (billing directo) |

### Volumen

`WORKSPACES_DIR` debe ser un volumen persistente en Easypanel montado en el
servicio worker. Los repos clonados persisten entre jobs (solo se hace fetch+reset,
no clone completo cada vez).

### Seguridad del PAT

- Nunca en .git/config: se pasa via `GIT_CONFIG_KEY_0=http.extraheader`
- Nunca en logs: `sanitizePat()` reemplaza antes de escribir
- Nunca en URLs guardadas en BD

---

## 8. Caching strategy

| Tipo de dato | TTL | Justificación |
|---|---|---|
| Domain Authority | 7 días | No cambia rápido |
| Backlinks summary | 24 horas | Cambian lento |
| SERP de keyword (rank tracking) | Sin caché | Necesitamos histórico diario |
| Keyword volume | 30 días | Estable |
| Competidores orgánicos | 7 días | Estable |
| GSC data | 24 horas | API gratuita, fresca diaria |
| GA4 data | 4 horas | API gratuita |
| Contexto InsightsAgent Bloque A | Resto del mes | Idéntico para todas las calls del mes |
| Contexto InsightsAgent Bloque B | 25 horas | Regenerado una vez al día |

---

## 9. Seguridad

- **Auth:** NextAuth v4. Google OAuth únicamente — herramienta 100% interna, sin acceso de clientes finales.
- **Session strategy: JWT obligatorio en producción.** `session.strategy: "jwt"` es requerido cuando se usa `next-auth/middleware` en Next.js App Router. Con `strategy: "database"` (default de PrismaAdapter), la cookie `session-token` contiene un UUID opaco. El middleware llama `getToken()` internamente, que solo decodifica JWTs — al recibir un UUID falla silenciosamente y redirige al login aunque la sesión exista en Postgres. PrismaAdapter sigue activo y persiste `User` y `Account` correctamente.
- **Roles:** `UserRole` enum en BD (ADMIN, EDITOR). El rol efectivo se asigna vía `ADMIN_EMAILS` env var en el callback `jwt` de NextAuth — normalizado lowercase+trim, idempotente en cada refresh de token. Si el email está en la lista → ADMIN; si no → rol de BD (`@default(EDITOR)`). `ClientUser` permanece en schema para granularidad futura, no se usa en v1. **`ADMIN_EMAILS` sobreescribe `User.role` de BD.**
- **Variable `ADMIN_EMAILS`** (requerida en producción): lista de emails separados por coma. Formato: `admin1@dominio.com,admin2@dominio.com` (sin espacios). Cambios requieren restart del servicio para tomar efecto.
- **Autorización server-side:** Admin layout verifica rol ADMIN o EDITOR.
- **Row-level security:** toda query Prisma filtrada por `clientId` derivado de la sesión. Nunca confiar en `clientId` del request.
- **Bridge Cerebro:** shared secret en header `x-internal-secret`, validado en ambos servicios.
- **API keys de proveedores:** solo en variables de entorno, nunca en commits.
- **Webhook validation:** firma HMAC para webhooks de DataForSEO.
- **Sin PII en logs de producción.**

---

## 10. Agent API (read-only para agentes Grok)

Auth: Bearer token (`AGENT_API_TOKEN`), rate limit 60 req/min, logging a `JobLog`.

**Endpoints principales:**

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | /api/agent/v1/clients | Lista clientes activos |
| GET | /api/agent/v1/clients/{id} | Detalle de cliente |
| GET | /api/agent/v1/clients/{id}/plans | Planes del cliente (incluye approvedBy/At) |
| POST | /api/agent/v1/clients/{id}/plans | Crear plan mensual |
| GET | /api/agent/v1/plans/{planId} | Plan con acciones (incluye approvedBy/At) |
| PATCH | /api/agent/v1/plans/{planId} | Cambiar status del plan |
| POST | /api/agent/v1/plans/{planId}/actions | Agregar acciones a un plan |
| GET | /api/agent/v1/approvals?since=ISO | Aprobaciones recientes |
| GET | /api/agent/v1/clients/{id}/rankings | Rankings con urlMatch, superseded, cannibalization |
| GET | /api/agent/v1/clients/{id}/keywords/duplicates | Duplicados de keywords + corridas |
| GET | /api/agent/v1/keywords/{id} | Detalle keyword |
| PATCH | /api/agent/v1/keywords/{id} | Editar targetUrl |
| DELETE | /api/agent/v1/keywords/{id} | Soft-delete keyword |
| PATCH | /api/agent/v1/keywords/batch | Editar targetUrl en lote |
| POST | /api/agent/v1/keywords/{id}/rerun | Relanzar keyword FAILED (rate-limit 10 min) |

**Keyword management (2026-12-03):**
- `Keyword.targetUrl`: editable por UI y API; validación de dominio del cliente
- `KeywordRanking.urlMatch`: computed al crear ranking (targetUrl vs rankingUrl)
- `KeywordRanking.superseded`: FAILED con retry OK marcadas automáticamente
- Canibalización: 2+ URLs distintas para misma keyword en 14 días (computed on-the-fly)
- Dedup: Redis lock en scheduler (15 min TTL) previene double-fire

---

## 11. Variables de entorno

Ver `.env.example` en la raíz. Validadas con Zod en `src/env.ts` al startup — la app no arranca si falta cualquier variable requerida.

---

## 12. Decisiones técnicas pendientes

1. **Single Sign-On real** entre Cerebro y Cerebro SEO: cookie en dominio padre `clicksociety.mx` vs login separado con mismas credenciales. *Resolver antes de Fase 2 en producción.*
2. **Almacenamiento de PDFs:** recomendación: Cloudflare R2. Confirmar al implementar ReportAgent en Fase 4.
3. **AI Search Visibility provider:** DataForSEO LLM APIs vs Profound vs stack propio. *Definir en Fase 4.*
