# Cerebro SEO — Project State

> Documento vivo. Se actualiza al inicio y cierre de cada sesión de trabajo.

**Última actualización:** 2026-12-07 (Panel agente asesor, plataforma fix, panel colapsable)
**Fase actual:** Auto-ejecución + agente asesor. AI Overviews en progreso.
**Próximo hito:** AI Overviews de Google (DataForSEO) → Feature 3 de petición-cerebro-keywords.

### ✅ Panel agente asesor + fix plataforma (2026-12-07)

**PRs:**
- PR #8: Auto-ejecución al aprobar (dispatch, cola Agent API, reconciliador) — MERGED
- PR #9: Botón Aprobar en planes de agente (pendiente merge)
- PR #10: Agente asesor en todos los clientes + panel colapsable

**Implementado:**
1. **Fix detectPlatform**: low-confidence OTRO no pisa NEXTJS. Sync protege platform existente.
2. **resolveAgentSite(clientId)**: resolver único de sitio para el agente. Prioriza repo.
3. **Agente en todos los clientes**: modo advisor (WP/MIGRACION/OTRO) y changes (NEXTJS+repo).
   - Herramientas: get_plan_tasks, get_task_detail (ambos modos). propose/submit solo en changes.
   - System prompt asesor: guía paso a paso (WP/Elementor, GSC, GA4, GMB).
   - Badge "Modo asesor" / "Modo cambios". Soporte taskId para precargar contexto.
4. **Panel derecho colapsable**: riel 40px, localStorage, visible desde lg.

**Pendiente:**
- Merge PR #9 (botón aprobar) y PR #10 (agente asesor)
- Poner APPROVAL_RECONCILER_DRY_RUN=false en worker
- Re-despachar Click Society y Química Ecológica
- Configurar EASYPANEL_DEPLOY_WEB/WORKER en GitHub Secrets

### ✅ Gestión de keywords + aprobaciones (2026-12-03)

**Contexto:** Petición del analista SEO (peticion-cerebro-keywords.md) + pedido de Jorge para aprobaciones.

**Implementado:**

1. **Aprobar para Ejecutor** (commit `6ebc079`):
   - Schema: `approvedBy`/`approvedAt` en MonthlyPlan y PlanTask
   - Server actions: actionApproveTask, actionApprovePlan, actionApproveBatch
   - Agent API: GET /api/agent/v1/approvals?since=ISO + approval data en planes existentes
   - UI: botón por tarea, "Aprobar todo" por plan, badge de aprobación

2. **URL objetivo editable + canibalización** (commit `e9d0e7a`):
   - Schema: `urlMatch` en KeywordRanking, `targetUrlChangedBy`/`At` en Keyword
   - UI: columna URL objetivo editable inline, filtros URL equivocada/sin objetivo/canibalización
   - Agent API: PATCH /keywords/{id}, PATCH /keywords/batch, GET /keywords/{id}
   - Rankings API: incluye keywordId, urlMatch, cannibalization[], country, language, locationCode
   - Rank tracking: computa urlMatch automáticamente al crear ranking

3. **Detectar/fusionar keywords duplicadas** (commit `150ada6`):
   - Lib keyword-dedup: detección por term normalizado + país + idioma, y corridas duplicadas
   - UI: DuplicatesPanel con merge individual/masivo, limpieza de corridas
   - Agent API: GET /clients/{id}/keywords/duplicates, DELETE /keywords/{id}
   - Scheduler guard: Redis lock (15 min) previene double-fire del cron

4. **FAILED superseded + relanzar** (commit `9396c41`):
   - Schema: `superseded` Boolean en KeywordRanking (backfill en migración)
   - Processor: auto-marca FAILED como superseded cuando retry OK
   - UI: filtro FAILED, botón rerun por keyword, superseded excluidas de stats
   - Agent API: superseded en GET rankings, POST /keywords/{id}/rerun (rate-limit 10 min)

**Pendiente:**
- Feature #3: AI Overviews de Google (DataForSEO `load_async_ai_overview`)
- Feature #2 de pedido original de Jorge: La Oficina API (Cerebro WEB, otro repo)

### ✅ F2e — Contexto del cliente + verificación de afirmaciones (2026-11-19)

**Decisión (Jorge):** el agente no se bloquea por falta de contexto. Genera y publica.
Afirmaciones sin fuente → tarea para Félix en Notion. Confirmadas → aprendizaje en Notion.

**Implementado:**
- ClaimCheck model (PENDING/CONFIRMED/DENIED) con relación a Client + PlanTask
- getClientContext(clientId): bridge context + verifiedServices + confirmed claims. Cache Redis 1h.
- formatContextForPrompt: inyecta identidad, servicios, claims confirmados, aprendizajes
- extractAndValidateClaims: risk patterns regex + cruce con contexto
- persistUnsourcedClaims: crea ClaimChecks + tarea agrupada en Notion via POST /api/internal/tareas
- executeWpSeo: recibe clientContext completo; prompt exige claims[] en la respuesta JSON
- SeoComparisonBlock: muestra claims con fuente (context=verde, page=gris, none=amber)
- Tarea de Notion: responsable Félix, 3 días hábiles, lista de afirmaciones

**Pendiente:**
- Sync worker: leer estado de tareas de Notion, resolver CONFIRMED→aprendizaje + DENIED→corrección
- Texto en vivo de la URL target (§4 del prompt): fetch directo al publicar
- Verificar en producción: hombre parado de Ayrisa

### ✅ F2c — Cierre pruebas producción (2026-11-16)

**§1 Seguridad del contenido:**
- Client.verifiedServices / excludedServices (String[]): campos persistentes
  editables en /configuracion. Prompt de executeWpSeo y Análisis los reciben.
- SeoComparisonBlock: tabla actual vs propuesto + GSC 28d (impresiones, clics, CTR, posición)
- resolveWpPostId: /resolve-url (url_to_postid) + fallback slug matching. Si page_id=0 → BLOCKED
- getWpSeo: lee metas actuales del plugin para comparación

**§2 UX del plan:**
- Botón "Reintentar" en tareas BLOCKED (RetryBlockedButton)
- Script migrate-categories.ts: migra categorías viejas a las 6 del catálogo

**§3 Paquetes:**
- Job packages:detect (domingos 3AM): detecta paquetes instalados en repos Next.js
- package-detect-processor.ts + package-detect-worker.ts

**§4 Rank tracking:**
- Diagnóstico: DataForSEO SERP depth:30. "sin posición" = fuera del top 30.
  GSC muestra posiciones porque mide impresiones a cualquier posición.
  Los jobs pueden no haber corrido (mismo issue de colas delayed).

**Pendiente de verificar en producción:**
- /configuracion: sección "Servicios verificados" visible y funcional
- Reintentar en tareas BLOCKED de Ayrisa
- /paquetes sin excepción
- Quicsa con blog_bootstrap detectado
- migrate-categories.ts corrido en producción

### ✅ F2b — Composición del plan mensual (2026-11-14)

**Core (implementado):**
- humanMinutes por actionType en catálogo (0-30 min por pasos HM)
- impactBasis por actionType (10 métricas: ctr_impressions, traffic_loss, keyword_gap, etc.)
- ClientPlanConfig en Client.planConfig (Json?) con defaults
- plan-composer.ts: clasificación urgente/easy_win/strategic (determinística)
- Scoring: impact × confidence ÷ effort × categoryWeight
- Selección en 5 fases: urgentes → mínimos categoría → easy wins → estratégicas
- Tope de capacidad humana (240 min default) — excluye las que se pasan
- Exclusión de duplicados (mismo target en últimos 3 meses)
- selectionReason y exclusionReason en cada candidata
- 18 tests: clasificación, scoring, topes, mínimos, duplicados, determinismo

**Catálogo:**
- humanMinutes por actionType (0-30 min según pasos HM)
- impactBasis por actionType (10 métricas: ctr_impressions, traffic_loss, keyword_gap, etc.)
- ImpactBasis type exportado

**ClientPlanConfig (Client.planConfig Json?):**
- maxTasks=10, urgentCap=30%, easyWinTarget=50%, strategicTarget=25%
- categoryMinimums: technical 1, content 2, aeo_geo 1
- humanMinutesCap=240, apiCostCapUsd=5.0
- resolveConfig() merge parciales con defaults

**Plan Composer (src/lib/plan/plan-composer.ts):**
- classifyCandidateType: urgent/easy_win/strategic (determinístico, per-candidate)
- Urgencia per-candidate (CandidateUrgencySignals): fix_broken_links solo urgent si el destino tenía tráfico
- scoreCandidate: impact × confidence ÷ effort × categoryWeight
- composePlan: prerrequisitos → urgentes → mínimos categoría → easy wins → estratégicas
- install_package como prerrequisito: entra antes de cuotas, no consume strategic, muestra unblocks
- Stats de mezcla sobre TODOS los seleccionados (mínimos cuentan para su tipo)
- selectionReason y exclusionReason en cada candidata

**Plan Bridge (src/lib/plan/plan-bridge.ts):**
- computeTrafficDeltas: PageMetric 28d vs 28d, dropThresholdPct configurable (default 30%)
- Per-candidate urgency: cruza AuditIssue (404) con PageMetric (clicks > 0) por URL
- Package candidates determinísticas (detecta paquetes faltantes sin LLM, marca isPrerequisite)
- Dedup: recent targets últimos 3 meses
- composeProposal: integra todo y llama composePlan

**Análisis Claude:**
- Prompt cambiado de 3 bloques a 6 categorías del catálogo
- priority/effort/mode ya no los genera el LLM — salen del catálogo
- Min 6 candidatas (antes 8)

**UI:**
- ProposalPanel: stats, mix bars (real vs objetivo), seleccionadas/excluidas/bloqueadas, quitar/restaurar, confirmar
- PlanConfigEditor: maxTasks, humanMinutesCap, apiCostCap, mix, categoryMinimums, guardar/restaurar defaults
- actionComposeProposal + actionConfirmProposal (server actions)

**Tests:** 23 del composer (clasificación, scoring, selección, determinismo, topes, mínimos, duplicados, urgentes, prerrequisitos, unblocks)

**Pendiente para E2E:**
- Probar con análisis real en producción: análisis → "Componer propuesta" → revisar → confirmar

### ✅ F2 — Paquetes de infraestructura: blog_bootstrap (2026-11-14)

- SitePackage model con PackageStatus enum (PENDING/INSTALLING/INSTALLED/FAILED/ROLLBACK)
- PackageDefinition interface: preflight, detect, installSteps, verify
- blog_bootstrap (v1): detect catalog-schemas ## Blog + /blog route; install via agent
- landing_bootstrap (v0) y microsite_bootstrap (v0) definidos pero no activos
- install_package actionType en catálogo (infrastructure, HYBRID)
- G4 remedy enlazado: "Agregar al plan: install_package(blog_bootstrap)"
- Análisis Claude: recibe paquetes en contexto; no propone create_blog sin blog_bootstrap
- UI /clientes/[id]/paquetes: cards + auto-detect + "Agregar al plan"
- UI /admin/preparacion-sitios: tabla de readiness de todos los sitios Next.js
- landing_bootstrap faltante: template de landing, detección de Elementor (WP), convención de rutas
- microsite_bootstrap faltante: convención de rutas (subdomain vs path), layout compartido

### ✅ F1d — Cierre de gaps Fase 1 (2026-11-13)

**P1: Evidence concreta en pasos**:
- REQUIRED_EVIDENCE por actionType (fix_redirect, fix_broken_links, verify_indexation, etc.)
- Evidence insuficiente → NEEDS_INPUT con descripción y remedio
- Evidence almacenada en step.stagedChange {type:"evidence", rows:[...]}
- EvidenceTable component: tabla en "Qué hacer" de pasos HM (URL, valor, propuesto, fuente, fecha)
- validateNoVagueReferences: rechaza "las URLs"/"las keywords" sin filas concretas

**P2: Gates reales G4, G6, G8**:
- G4: fetch catalog-schemas.md via GitHub API, verificar ## Blog / ## Landing Pages → BLOCKED si falta
- G6: create_landing en Next.js requiere site-spec.md; WP requiere plugin activo
- G8: WP page lookup via proxy — si targetUrl no matchea slug → BLOCKED
- G5: tests confirman fallback AI→HM (9 tests)

**P3: Tarjeta NEEDS_DEFINITION completa**:
- 4 acciones: Reclasificar, Manual libre, Dividir, Anular
- Dividir: N objetivos → N sub-tareas, cada una clasificada independientemente
- Anular: VOIDED + ClassificationEvent
- Todas registran ClassificationEvent

**P4: Word range dinámico + checkPreDone**:
- wp-executor lee WORD_RANGES del catálogo (informational 1200-1800, AEO 600-900, landing 800-1200)
- checkPreDone: H1 presente, meta_title 50-65, meta_description 140-160, sin [COMPLETAR]
- Si falla → WAITING_HUMAN con detalle de issues

**P5: Scripts producción + runbook**:
- docs/plan-mensual/runbook-produccion.md: 4 comandos documentados
- export-classification-fixtures.ts: exporta tareas reales como fixtures
- eval-classifier.ts: confirmación de costo si >$1 USD

**Tests: 54 archivos, 550 tests, 0 fallos, 0 lint errors**

### ✅ F1c — Decomposer acotado + Gates + Evaluación (2026-11-13)

**Clasificador LLM (F1b)**:
- `classifyTask()`: Claude tool-use con enum cerrado de 29 actionTypes
- `classifyTaskQuick()`: señales-only (para tests/pre-filtro, nunca como clasificador final)
- Disambiguation: 40 reglas declarativas del spec §6
- NEEDS_DEFINITION: si confidence < 0.75 o `other`
- DEPRECATED_ALIASES: edit_page_widgets→edit_page_text, upload_media→add_image, etc.

**Decomposer (F1c-1)**:
- LLM ya NO genera estructura de pasos — solo llena parámetros
- Steps vienen del catálogo (task-catalog.ts, 29 entradas)
- `resolveStepsWithCapabilities()`: fallback automático si plugin WP no tiene capability
- `resolveTaskEvidence()`: evidencia de BD (audit issues, keywords, targets) inyectada en prompts

**Gates G1-G8 (F1c-2)**:
- G1: cliente activo con servicio SEO (real)
- G2: plataforma migración (real)
- G3: Next.js requiere githubRepo (real)
- G4-G6: stubs (verificación en ejecución)
- G7: anti-canibalización keyword (real)
- G8: stub (verificación en ejecución)

**Worker adjustments (F1c-3)**:
- Image guard: blog OR declared slot (usage=featured_image|inline)
- Word range: 1200-1800 informacional, 600-900 AEO, 800-1200 landing
- Dead code cleanup: ~250 líneas eliminadas del decomposer legacy

**Evaluación (F1c-4)**:
- 60 fixtures (28 actionTypes, 7 ambiguos marcados)
- Quick (señales): 65.0% — esperado bajo, substring matching
- Full (LLM): **91.7% (55/60)** — 5 fallos son todos tareas multi-acción ambiguas
- Tasa de other: 8.3% (solo tareas que mezclan 2 acciones)
- Script: `npx tsx scripts/eval/run-classification-eval.ts --mode=full`

**Archivos nuevos:**
- `src/lib/plan/task-catalog.ts` — 29 actionTypes, steps, gates, signals, acceptance
- `src/lib/plan/classify-task.ts` — classifyTask (LLM), classifyTaskQuick (señales)
- `src/lib/plan/disambiguation.ts` — 40 reglas declarativas
- `src/lib/plan/capabilities.ts` — mapeo capability→endpoint WP
- `src/lib/plan/plan-gates.ts` — evaluateGates G1-G8
- `src/lib/plan/task-data-resolver.ts` — resolveTaskEvidence
- `scripts/eval/` — fixtures + eval script + resultados

**Archivos modificados:**
- `src/server/jobs/processors/task-decomposer.ts` — reescrito: classifier→gates→catalog→steps
- `src/lib/claude-analysis.ts` — prompt con 29 actionTypes del catálogo
- `src/app/.../actions.ts` — actionReclassifyTask, actionSetManualTask
- `src/app/.../PlanMensualPanel.tsx` — NeedsDefinitionCard, BLOCKED/NEEDS_INPUT cards

**Migraciones:** add_classification_fields, add_classification_event

**Tests: 52 archivos, 529 tests, 0 fallos, 0 lint errors**

### ✅ UI-FIXES — Botones, terminal, análisis background (2026-11-06)

- Botón "Hecho" en pasos HUMAN: corregida condición isActionable — aparece en el primer paso pendiente
- Botón "Manual" en pasos AI: admin puede completar cualquier paso AI manualmente (override)
- actionCompleteHumanStep: acepta AI steps, rechaza RUNNING
- Terminal stuck fix: sesiones ACTIVE con >15 min inactividad o >60 min se auto-cierran al abrir nueva
- Análisis Claude en background: botón "En 2° plano" encola en ai-analysis queue, no bloquea UI
- SEO step context: payload incluye task.objective para saber qué páginas optimizar

### ✅ COHERENCE — Preflight de coherencia en decomposer (2026-11-05)

- validateTaskCoherence(): valida actionType vs título, category vs actionType, targetKeyword
- Auto-corrige: "Crear landing ... keyword" → create_landing (no keyword_research)
- Category siempre coincide con actionType después de corrección
- Keyword extraída de comillas si falta targetKeyword
- inferActionType: category primero, landing antes que keyword, keyword solo con intención explícita

### ✅ BLOG-ROUTING + IMAGE GUARD (2026-11-01)

- PlanTask.actionType String? — campo dedicado para ruteo (migración add_action_type)
- plan-actions.ts: inferCategory() desde actionType/título (no kind.toLowerCase())
- isNextjsBlogTask: checa actionType=create_blog primero, category=blog como fallback
- Image executor: guard content_brief vacío → WAITING_HUMAN (no crash)
- Template payloads completos: image (brief), publish (endpoint/slug), seo (context)

### ✅ WP-PLATFORM — Publicar en WordPress + getPlatformPolicy (2026-10-31)

- Botón "Publicar en WordPress" con preview y resultado detallado
- Server guards: submit/merge rechazan WP
- getPlatformPolicy(): fuente única de verdad por plataforma
- Kind labels dinámicos (WP: Plugin/Manual, Next.js: Código)
- Plan preflight: valida plataforma/URL/repo con corrección inline

### ✅ DATAFORSEO — Endpoints corregidos (2026-11-05)

- keyword_suggestions → related_keywords (disponible en cuenta)
- labs/search_volume → keywords_data/google_ads/search_volume (universal)
- Guard seeds vacíos → WAITING_HUMAN (no 404)
- Credenciales: sin comillas en Easypanel, API password (no login password)

### ✅ KEYWORD-FIX — Keyword como dato de la tarea, no del título (2026-10-30)

Problema: content_package fallaba porque usaba task.title ("Redactar artículo '...'") como keyword.

Solución:
- **PlanTask.targetKeyword**: campo dedicado, llenado desde candidata o sourceRef.snapshot.keyword
- **resolveKeyword()**: payload.keyword → task.targetKeyword → texto entre comillas → sanitizado → WAITING_HUMAN
- **parseClaudeJson()**: parser robusto que extrae {…} o […] de respuestas mixtas texto+JSON
- **meta_title**: 50-65 chars, palabras significativas (no texto exacto para keywords largas)
- **WAITING_HUMAN**: si Claude no genera JSON o falta keyword → paso pendiente con respuesta visible, no FAILED

**Archivos nuevos:** keyword-resolver.ts, parse-claude-json.ts, template-flow.test.ts
**Modificados:** wp-executor.ts (keyword chain + JSON parser + no default kind), task-processor.ts (WAITING_HUMAN signals), add-to-plan-action.ts (targetKeyword from snapshot.keyword/term/query), analisis/plan-actions.ts (keywordObjetivo → targetKeyword), task-decomposer.ts (template payloads con kind/keyword)
**Tests fijos:** wp-executor (TDZ + class mock), site-platform (WP eligible), publish-wp-plan-action (blogs skip)
**Suite: 416/416 — 100% verde**

### ✅ NOTION-UPLOAD + VERIFY — Cargar a Notion y verificación (2026-10-28/29)

**Botón "Cargar a Notion"** — visible cuando plan está al 100% (ACTIVE, IN_REVIEW, PUBLISHED):
- Bitácora: 1 entrada por tarea DONE vía POST /api/internal/bitacora (Cerebro web)
- Estrategia Mensual: objetivos + resumen vía POST /api/internal/estrategia (nuevo endpoint en cerebro-web)
- Borrador siempre persistido en MonthlyPlan.notionReport ANTES de enviar
- Idempotente: tareas ya enviadas se saltan en retry (notionBitacoraIds)
- Estrategia no se duplica (notionEstrategiaId)
- UI muestra resultado detallado + botón "Reintentar" si hay errores parciales
- Trigger explícito (botón), no automático en merge — funciona igual para Next.js y WP

**Botón "Verificar"** — visible en cada tarea DONE:
- Fetch a URL de producción + verificación de meta tags, schema, HTTP status
- Resultado inline: ✓ pass / ⚠ warn / ✗ fail por check

**Pre-push hook** — `next lint` corre antes de cada push. Evita errores de lint en deploy.

**Archivos nuevos:**
- `cerebro-web/app/api/internal/estrategia/route.ts` — endpoint interno Bearer auth
- `src/lib/task-verifier.ts` — verifyTask, verifyMetaTags, verifyJsonLd

**Archivos modificados:**
- `prisma/schema.prisma` — MonthlyPlan: notionReport, notionBitacoraIds, notionEstrategiaId, notionUploadedAt
- `src/lib/notion-bitacora.ts` — sendEstrategia, uploadPlanToNotion (con draft + idempotencia)
- `src/app/.../actions.ts` — actionUploadToNotion, actionVerifyTask; quitado fire-and-forget de merge
- `src/app/.../PlanMensualPanel.tsx` — NotionUploadButton, VerifyTaskButton

**Migraciones:** add_notion_report_fields

### ✅ PLAN-FIXES — Correcciones Plan Mensual (2026-10-28)

1. **actionExecuteTask**: githubRepo solo requerido para NEXTJS. WP ejecuta sin repo. MIGRACION/OTRO → error claro.
2. **task-templates.ts**: catálogo determinístico por (actionType × platform). resolveTaskMode = única fuente de verdad. Reemplaza enforceModeRules para modo. 10 actionTypes × 2 plataformas.
3. **Secuencia de pasos**: solo el primer paso pendiente es accionable. Ordering enforcement en actionCompleteHumanStep. Double-execution guard.
4. **Filtro lighthouse/auditorías**: descarta candidatas y pasos de "auditar velocidad/Lighthouse/PageSpeed". Prompt reforzado con "PROHIBIDO proponer auditar".
5. **Plugin compat < 1.6.0**: "seo" mapeado como equivalente de "seo_write" en isActionExecutable y applyCapabilities.
6. **generatorVersion**: PlanTask.generatorVersion almacena DECOMPOSER_VERSION al crear pasos. Migración add_generator_version.

**Archivos nuevos:**
- `src/lib/task-templates.ts` — getTemplate, applyCapabilities, resolveTaskMode, buildModeReason, DECOMPOSER_VERSION
- `src/lib/__tests__/task-templates.test.ts` — 14 tests

**Archivos modificados:**
- `prisma/schema.prisma` — PlanTask.generatorVersion
- `src/app/.../actions.ts` — actionExecuteTask (platform guards), actionCompleteHumanStep (ordering)
- `src/app/.../PlanMensualPanel.tsx` — Ejecutar basado en pasos, StepRow.isActionable
- `src/server/jobs/processors/task-decomposer.ts` — template path, resolveTaskMode, anti-audit filter
- `src/lib/claude-analysis.ts` — audit candidate filter, prompt prohibition
- `src/lib/analysis-candidates.ts` — isActionExecutable seo→seo_write compat

### ✅ CONTENT-LANE — Carril de contenido para blogs Next.js (2026-10-25)

Blogs Next.js ahora usan un carril separado que NO pasa por la rama del plan:
- Claude genera datos del artículo (título, categoría, tags, extracto, cuerpo Markdown)
- Se guarda como `NextjsStagedBlogChange` en PlanStep.stagedChange
- El usuario revisa el texto + portada y hace clic en "Publicar en main"
- Commit atómico directo a main vía GitHub API (blobs → tree → commit → update ref)
- Sin rama, sin PR, sin merge, sin conflictos de plantilla

**Archivos nuevos:**
- `src/lib/github-blog-publisher.ts` — commitFiles, buildMdxContent, hasSection, publishBlogArticle
- `src/lib/__tests__/github-blog-publisher.test.ts` — 27 tests
- `scripts/normalize-catalog-schemas.ts` — normaliza headings en catalog-schemas.md

**Archivos modificados:**
- `src/worker/task-processor.ts` — router: blog CONTENT → processNextjsBlogTask
- `src/worker/agent-permissions.ts` — contentOnly guard para Write/Edit
- `src/app/(admin)/clientes/[id]/plan-mensual/actions.ts` — actionPublishNextjsBlog
- `src/app/(admin)/clientes/[id]/plan-mensual/PlanMensualPanel.tsx` — NextjsBlogPublishBlock UI

### ✅ DATA-STEPS — Pasos de datos (keyword_research) + humanReason (2026-10-26)

Nuevo tipo de paso AI ejecutado dentro de Cerebro SEO (sin terminal ni repo):
- **keyword_research**: getKeywordIdeas + getKeywordVolume (Labs search volume, implementado) + cruce GSC + Claude → tabla de keywords en stagedChange
- **apply_keywords**: upsert Keyword (isPriority, targetUrl, category) desde datos aprobados
- **getKeywordVolume** implementado: Labs search volume endpoint, batch 700 kw, cache 30d
- **Keyword.category** agregado (migración `add_keyword_category`)

Decomposer overhaul:
- **AI por defecto**: todo lo que se resuelva con APIs internas
- **HUMAN solo con humanReason**: `terminal` | `config` | `external_tool` | `wp_manual`
- PROHIBIDO: pedir al equipo usar DataForSEO, CSV, Drive, hojas de cálculo
- Platform validation: WP no acepta "terminal"; MIGRACION/null → task BLOCKED
- Tarea IYPIG: [AI keyword_research] → [HUMAN config: aprobar] → [AI apply_keywords]

**Archivos nuevos:**
- `src/worker/data-step-executor.ts` — executeKeywordResearch, executeApplyKeywords
- `src/server/jobs/processors/__tests__/task-decomposer-humanreason.test.ts` — 12 tests

**Archivos modificados:**
- `prisma/schema.prisma` — Keyword.category String?
- `src/server/providers/dataforseo.ts` — getKeywordVolume (real impl)
- `src/server/providers/seo-data.ts` — KeywordVolume.keywordDifficulty
- `src/server/jobs/processors/task-decomposer.ts` — humanReason schema, platform validation, data step templates
- `src/worker/task-processor.ts` — parseDataAction, parseApplyAction routing
- `src/app/.../PlanMensualPanel.tsx` — KeywordResearchTable component

**Quicsa (conflicto MERGE_CONFLICT):** No resolver el conflicto. Resetear plan y re-ejecutar blog por carril nuevo:
1. Archivar el plan actual desde la UI (botón Archivar)
2. Crear nuevo plan para el mismo mes
3. Los blogs irán por el carril de contenido automáticamente (kind=CONTENT, category=blog)
4. Las tareas de código (meta tags, landings) seguirán usando la rama del plan

---

## ⚠ DEUDAS ACTIVAS — LEER ANTES DE CONTINUAR

> Esta sección se escribe al inicio de cada contexto para que no se pierda entre el historial.

### ✅ Deuda de roles — RESUELTA (2026-06-03)

Estrategia C+A implementada y desplegada. Root cause identificado: NextAuth `jwt` callback solo corre en sign-in/token expiry, no en cada `getServerSession()`. El JWT de Félix tenía `role: EDITOR` cacheado. Fix: se agregó el chequeo de `ADMIN_EMAILS` también al callback `session` en `src/lib/auth.ts` — así el rol se recalcula en cada request al servidor sin requerir re-login. Jorge: `jorge@clicksociety.com.mx`. Félix: `felix@clicksociety.com.mx`. Ambos en `ADMIN_EMAILS` de Easypanel.

### 🟡 Deuda de seguridad: Credenciales pendientes de rotación

Rotadas en sesión 12 (2026-05-20):
- ✅ `NEXTAUTH_SECRET` — generado con `openssl rand -base64 32`, validado con login fresco
- ✅ `SEO_INTERNAL_SECRET` — generado y aplicado (preventivo para bridge Fase 2)
- ✅ Redis password — generado con `openssl rand -hex 32`, aplicado en `cerebro-seo-redis` Y en `REDIS_URL` de `cerebro-seo`, validado con GSC/GA4 cargando datos

Ya rotadas previamente: Anthropic, Notion Integration Token, Google OAuth Client Secret, DataForSEO.

**Pendientes:**
- ⏸ Postgres password — **APLAZADO**. El servicio `cerebro-db` es Postgres **compartido** entre Cerebro web y Cerebro SEO. Requiere sesión coordinada que actualice `DATABASE_URL` en ambos servicios simultáneamente. No rotar en sesión solo-Cerebro-SEO.
- N/A: Meta Access Token — no existe en Cerebro SEO (verificado 2026-05-20).

### 🟡 Deuda operativa: Auto-deploy de Easypanel

El auto-deploy tras `git push` no siempre se dispara. Varias veces en la saga requirió redeploy manual vía API tRPC. Investigar configuración webhook GitHub → Easypanel.

### ✅ Env vars de producción — CONFIGURADAS (2026-06-15)

Las variables de entorno estaban vacías en Easypanel — root cause del 502. En Sesión 39 se configuraron todas, y en Sesión 40 se corrigió el DATABASE_URL:
- `DATABASE_URL` → postgres compartido `cerebro-db` (`apps_cerebro-db:5432/cerebro_seo`, user `cerebro`, password `CerebroClick2026#`). La database `cerebro_seo` vive en el mismo servidor que `cerebro_db` (Cerebro web).
- `REDIS_URL` → `apps_cerebro-seo-redis:6379` (con password rotado)
- `NEXTAUTH_URL` → `https://seo.clicksociety.com.mx`
- `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `DATAFORSEO_*`, `ANTHROPIC_API_KEY`, `NOTION_API_KEY`, `CEREBRO_API_URL`, `SEO_INTERNAL_SECRET`, `GOOGLE_PAGESPEED_API_KEY`

**⚠️ Nota:** En Sesión 39 se creó erróneamente un postgres nuevo `cerebro-seo-db`. La BD real con 42 clientes y 2 usuarios siempre estuvo en `cerebro-db` (database `cerebro_seo`). El servicio `cerebro-seo-db` fue eliminado en Sesión 40.

**✅ Verificado:** Login Google OAuth funcionando. Jorge (ADMIN) y Felix (EDITOR) son los 2 usuarios existentes..

### 🟡 Deuda operativa: Ejecutar cleanup-and-resync en producción (Sesión 41)

La tabla Client tiene 160 registros basura (duplicados del sync viejo). El fix ya está desplegado (`451d55f`), pero falta ejecutar la limpieza + resync en producción:
1. `docker exec <app-container> npx tsx scripts/cleanup-and-resync.ts`
2. Verificar: `SELECT COUNT(*), COUNT(DISTINCT "cerebroClientId") FROM "Client"` → iguales
3. Correr sync una segunda vez para confirmar que no duplica

Backup ya realizado (2026-06-22). Sin riesgo de pérdida de datos — la verdad vive en Notion.

### 🟡 Deuda de seguridad: Secrets en imagen Docker

El Dockerfile usa `ARG`/`ENV` con valores placeholder antes del build. Easypanel logs y capas de imagen pueden exponer metadata de los ARGs. Refactorizar a runtime-only vars en sesión futura (no urgente, los placeholders no son los secrets reales).

---

## 1. Estado general

| Área | Estado | Notas |
|---|---|---|
| Concepto y visión | ✅ Completo | Tesis reformulada: contexto > métricas |
| Spec de producto | ✅ v3 | 4 fases, sin vista cliente, sin Fase 5 |
| Arquitectura técnica | ✅ v2 | Multiagentes como infraestructura transversal |
| Cuenta DataForSEO | ✅ Completo | $50 depositados, credenciales verificadas, SERP test exitoso |
| Repo GitHub | ✅ Completo | `jorgeruiz/cerebro-seo` (privado), commits en main |
| `.env.local` | ✅ Completo | Todas las credenciales: DataForSEO, Google OAuth, Anthropic, Notion, NextAuth secret, internal secrets |
| `.gitignore` | ✅ Completo | Excluye `.env*.local`, `validation-report.md`, `node_modules`, `.next/` |
| `docker-compose.yml` | ✅ Completo | postgres:16-alpine + redis:7-alpine — ambos servicios corriendo via OrbStack |
| Docker / OrbStack | ✅ Completo | OrbStack instalado y corriendo — resuelve el bloqueador de Docker Desktop |
| BD local (Postgres + Redis) | ✅ Completo | Ambos servicios healthy, conectados, verificados |
| Prisma migrations | ✅ Completo | `init` (21 tablas) + `add_client_services` (TEXT[] services). Ambas en `_prisma_migrations` de producción. |
| Next.js + TypeScript | ✅ Completo | App Router, Tailwind, shadcn base-nova |
| Prisma schema | ✅ Completo | Todos los modelos + NextAuth (ADMIN/EDITOR) + JobLog |
| Auth (NextAuth) | ✅ Completo | Google OAuth + JWT strategy + roles. Validado en producción: `https://seo.clicksociety.com.mx` |
| Layout + branding | ✅ Completo | Main sidebar colapsable + ClientSidebar contextual por cliente. Gradiente Click Society |
| App arranca con BD real | ✅ Verificado | `npm run dev` → 307 redirect a `/api/auth/signin` (correcto) |
| Sistema de multiagentes | ✅ Completo | 3 queues BullMQ, base-worker, InsightsAgent con prompt caching |
| Listado de clientes | ✅ Completo | Grid con alertas, tareas, estado del ciclo |
| Wizard de alta de cliente | ✅ Completo | 3 pasos: datos, propiedades GSC/GA4, keywords/competidores |
| Vista detalle del cliente | ✅ Completo | Portada con GSC real (snapshot 28d + gráfica 365d), CTA conectar, lock icons módulos no-SEO |
| Provider layer DataForSEO | ✅ Completo | `seo-data.ts` (interface) + `dataforseo.ts` (4 métodos reales + stubs) |
| Script de validación DataForSEO | ✅ Ejecutado (×2) | Sesión 3: $0.228 USD sin BD. Sesión 4: $0.225 USD con BD — 15 rows en ApiUsage |
| ApiUsage table poblada | ✅ Completo | 15 rows, $0.225 USD total — datos reales de Sesión 4 |
| Auth: scopes GSC+GA4 | ✅ Completo | `auth.ts` actualizado: `webmasters.readonly` + `analytics.readonly` + refresh token |
| Conexión GSC | ✅ Completo + validado | Provider con caché Redis 24h. Snapshot 28d + gráfica 365d en portada. Datos confirmados en producción con Molino Azteca. |
| Conexión GA4 | ✅ Completo | Snapshot 28d con deltas vs período anterior. Ga4SnapshotCards en portada. CTA si ga4Property vacío. Sesión 11. |
| `google-oauth.ts` | ✅ Completo | Helper OAuth2Client con auto-refresh de tokens persistido en DB |
| Seed de clientes | ✅ Completo | 42 clientes + 42 sites sembrados en producción desde Notion (via consola del contenedor) |
| Login simplificado | ✅ Completo | Solo Google OAuth (sin magic link eliminado) |
| Build de producción | ✅ Completo | `npm run build` sin errores — tailwind.config.ts y globals.css corregidos |
| Deploy inicial Easypanel | ✅ Completo | App en producción. HTTP 307 verificado. BD `cerebro_seo` creada. Migraciones aplicadas. |
| URL producción (custom) | ✅ Activo | `https://seo.clicksociety.com.mx` → HTTP 307 → `/api/auth/signin`. DNS A record en clicksociety.com.mx. |
| Build Docker producción | ✅ Completo | `force-dynamic` en páginas Prisma, `lazyConnect` en Redis, `SKIP_ENV_VALIDATION=1`. Dockerfile reestructurado. `NODE_OPTIONS=--max-old-space-size=4096` + `cpus:1` en next.config. VPS tiene 4GB swap en `/swapfile`. |
| Redis producción | ✅ Completo | `apps_cerebro-seo-redis:6379` (underscore después de `apps`, guiones en el nombre del servicio — formato Easypanel). Password rotado 2026-05-20. Dos clientes separados. |
| Filtrado por servicio SEO | ✅ Completo | Toggle SEO/Todos en `/clientes`. Badges de servicios en tarjetas. Lock icons en módulos SEO para clientes sin ese servicio. |
| Roles ADMIN/EDITOR | ✅ Completo | C+A desplegado. Jorge + Félix = ADMIN vía `ADMIN_EMAILS`. Fix `session` callback garantiza re-eval en cada request. |
| Validación GSC datos | ✅ Validado | Números coherentes vs Search Console directo. |
| Validación GA4 datos | ✅ Validado | Números cuadran vs GA4 → Reports → Traffic Acquisition → Organic Search. |
| Módulo Términos de búsqueda | ✅ Implementado | `/clientes/[id]/terminos-busqueda`. Filtros device/country/range, tabla ordenable, SSR, cache 24h. Header Dark UI (Sesión 35). |
| Módulo Tráfico de páginas | ✅ Implementado | `/clientes/[id]/trafico-paginas`. Fusión GA4+GSC por URL (outer join), columnas condicionales, SSR, nulls al final. Header Dark UI (Sesión 35). |
| Bridge Cerebro web | ✅ Operativo | `cerebro-bridge.ts`, workers sync clientes y tareas activos (cada 6h y 15min). Endpoint `/api/internal/cerebro/.../monthly-summary` disponible. |
| Sección Operativa del mes | ✅ Implementado | 3 bloques en portada: Estrategia (focus+goals), Tareas (status badges), Hipótesis (validation badges). Estado vacío con "(Sync pendiente)". |
| Validación calidad datos DataForSEO | ⏸ Diferido | Comparar `validation-report.md` vs GSC real. Pendiente para Fase 2 cuando se active tracking. |
| Configuración editable del cliente | ✅ Completo | `/clientes/[id]/configuracion`. CRUD keywords (soft delete, priority cap 10, bulk paste 100), CRUD competidores (cap 5), edición GSC/GA4. Sesión 20. |
| Módulo Keywords — trigger manual | ✅ Completo | Botones "Trackear priority/bulk" visibles solo para ADMIN en `/clientes/[id]/keywords`. Enqueuean job BullMQ inmediato. Sesión 20. |
| Módulo Backlinks | ✅ Activo | `/clientes/[id]/backlinks`. BacklinksAgent semanal (jueves 5 AM). KPI cards, gráfica evolución, top 20, cambios semana. Insights algorítmicos. Sesión 21. |
| Módulo Competencia | ✅ Activo | `/clientes/[id]/competencia`. CompetitorAgent quincenal (días 1 y 15, 7 AM). SoV chart, cards por competidor, tabla keyword gaps. Insights algorítmicos. Sesión 22. |
| Módulo AI Search Visibility | ✅ Activo | `/clientes/[id]/ai-search`. AI-search worker semanal. Tasa de mención Claude Haiku, gráfica semanal, breakdown por LLM, detalle por query. Sesión 23. |
| Módulo Análisis Claude | ✅ Activo | `/clientes/[id]/analisis`. Análisis on-demand Sonnet 4.6. Contexto completo de BD (ciclo, keywords, backlinks, competidores, AI search, insights). JSON estructurado (oportunidades + riesgos + recomendaciones). Sesión 24. |
| Módulo SEO Opportunities | ✅ Activo | `/clientes/[id]/oportunidades`. Análisis algorítmico GSC 28d. 5 tipos: quick wins (pos 4-10), CTR bajo query, sin cobertura, posición pobre, CTR bajo página. Sin APIs externas — usa solo datos GSC. Sesión 25. |
| Módulo Reporte Mensual | ✅ Activo | `/clientes/[id]/reporte`. Agrega datos del período (rankings, backlinks, AI search, ciclo) y genera reporte ejecutivo con Claude Sonnet 4.6. Selector de mes, historial de reportes, secciones: logros, desafíos, métricas, oportunidades, plan. Sesión 26. |
| Sidebar navegación | ✅ Completo | Íconos Lucide reales en todos los nav items. Settings solo visible para ADMIN. Sesión 33b (commit `69d9482`). |
| Módulo Plan de Contenido | ✅ Activo | `/clientes/[id]/contenido`. Plan de contenido on-demand con Claude Sonnet 4.6. 4 tipos (blog/landing/pilar/soporte), 3 prioridades, historial de planes. ADMIN-only. Migración `add_content_plan`. Sesión 34 commit `c82b0d6`. |
| Módulo AEO Research | ✅ Activo | `/clientes/[id]/aeo-research`. Recopila preguntas de búsqueda (DataForSEO Labs + SERP PAA), clasifica con Claude Sonnet 4.6 en clusters AEO (featured snippets) y GEO (citación por LLMs). KPI strip, cluster cards expandibles, historial. ADMIN-only. Migración `20260614120000_add_aeo_research`. Sesión 36 commit `1294d7b`. |
| AEO Readiness (Site Audit) | ✅ Activo | 10 checks algorítmicos de legibilidad para IA dentro de Site Audit (modo complete). Prober: robots.txt AI bots, llms.txt, content negotiation, .md routes, SSR content, sitemap. Score 0-100 persistido en `Audit.aeoScore`. Costo $0. Migración `20260902120000_add_aeo_readiness`. Sesión 35 commit `4877e92`. |
| Integración Constructor (directa) | ✅ Activo | Orquestador eliminado como intermediario. Cerebro SEO envía steps del plan mensual directamente a Constructor. Ruteo inteligente: blog/landing/meta → endpoints directos ($0, 3-8s); schema/tecnico/interlinking → agente SSE (~$0.05, 30-90s); setup/otro → HUMAN_TASK con pasos generados por Claude. Env vars en Easypanel: `CONSTRUCTOR_URL`, `CONSTRUCTOR_INTERNAL_SECRET`. |
| Página Plan Mensual (S3) | ✅ Activo | `/clientes/[id]/plan-mensual`. Progress bar gradiente Click Society, tareas agrupadas por modo (IA/Hibrido/Manual), pasos expandibles con badges AI/HT, polling 15s, botones Ejecutar/Completar/Reintentar/Anular, watchdog para tareas stuck, auto-activacion del plan, placeholder terminal S4. Link en sidebar (ClipboardList). |
| Modelo PlanExecution | ✅ Activo | PlanExecution (status, yearMonth) + StepExecution (PENDING/QUEUED/RUNNING/APPLIED/FAILED/HUMAN_TASK/IGNORED). Campos: resultUrl, detailedSteps (Json), prompt. idempotencyKey unique por step. |
| Análisis Plan Mensual | ✅ Activo | Segundo modo en `/analisis`. Claude genera 5-12 tareas clasificadas IA/Híbrido/HT rankeadas por urgencia/impacto. Selección individual o por tipo. Botón "Enviar al Plan Mensual" crea PlanExecution y redirige. |
| Clasificación IA/Híbrido/HT | ✅ Activo | 3 tipos de ejecución: IA (Constructor 100%), Híbrido (Constructor + revisión humana), HT (100% manual). Badges azul/púrpura/naranja. Filtros por tipo en Plan Mensual. |
| Generación de contenido | ✅ Activo | `content-generator.ts`: Claude Sonnet genera artículos (800-1500 palabras) y landings (400-800 palabras) antes de enviar a Constructor. |
| Sync framework Notion | ✅ Activo | Campo "Plataforma Blog" de Notion → `Site.framework` (nextjs/wordpress/custom). Guard en actionApprovePlan: solo clientes con framework=nextjs. |
| Advisor v3 | ✅ Activo | System prompt reescrito con anti-patrones, árbol de decisión para kinds, regla de descomposición. 8 kinds (meta, contenido-blog, contenido-landing, contenido-optimizar, interlinking, schema, tecnico, otro). Campo `origin` (data/ai-insight). Señales enriquecidas (score breakdown, top 20 páginas, área más débil). Post-procesado con filtros de steps internos/vagos. |
| Desglose de acciones Análisis | ✅ Activo | `decomposeAction()` en `claude-analysis.ts`: Claude Sonnet descompone `accion` en sub-tareas. Schema cerrado: 8 kinds. Validación runtime con fallback. |
| Módulo Research | ✅ Activo | `/clientes/[id]/research` con tabs: Oportunidades (nuevo), Keyword Ideas (existente), AEO Research (existente). Servicio `src/server/research/` reutilizable por wizard. DataForSEO: `getOrganicCompetitors` (competitors_domain), `getCompetitorPages` (relevant_pages), `getStrikingDistanceKeywords` (ranked_keywords pos 4-20). Claude Sonnet para sugerencias. Modelo `ResearchReport` con `clientId` + `siteId` (multi-proyecto nativo). Costo ≤ $0.45/ejecución. Cache 7d por dominio. Sesión A-F2. |
| resolveSite guard | ✅ Activo | `src/server/sites/resolve-site.ts`. 10 reemplazos de `Site.findFirst({ where: { clientId } })` en 6 archivos. Errores tipados: `NoSiteError` (0 sites), `AmbiguousSiteError` (>1 sites). Guard de pertenencia siteId↔clientId. Sesión A. |

### 🟡 Deuda: keyword-ideas SSR en cada page load

`/clientes/[id]/keyword-ideas/page.tsx` llama a `dataForSeoProvider.getKeywordIdeas()` directamente en SSR en cada page load (cacheado 7d en Redis). Si el cache expira y el usuario navega, hace una llamada a DataForSEO ($0.025) sin confirmación. Migrar a on-demand con botón "Generar" en sesión futura.

---

## 2. Decisiones tomadas (con fecha)

| Fecha | Decisión |
|---|---|
| 2026-05-07 | App separada de Cerebro (hermana, no hija). Repos, BD y deploy independientes. |
| 2026-05-07 | Stack: Next.js 14 + Prisma v5 + PostgreSQL + NextAuth v4. |
| 2026-05-07 | Subdominio: `seo.clicksociety.mx`. |
| 2026-05-07 | Provider primario: DataForSEO (pay-per-use). Provider layer abstraído. |
| 2026-05-07 | Equipo con Google OAuth (ADMIN/EDITOR). Sin acceso de usuarios externos. Herramienta 100% interna. |
| 2026-05-07 | Ciclo mensual SEO como entidad de primera clase. |
| 2026-05-07 | Hipótesis verificables como diferenciador del producto. |
| 2026-05-07 | AI Search Visibility incluido en v1. |
| 2026-05-07 | Sync con Cerebro: REST interno con shared secret. Descartado Prisma multi-schema. |
| 2026-05-07 | **Prisma v5** (no v7): Prisma 7 tiene breaking changes incompatibles. |
| 2026-05-07 | **shadcn estilo `base-nova`**: usa `@base-ui/react` (no Radix). `asChild` no existe — usar `buttonVariants` + `<Link>`. |
| 2026-05-07 | **tRPC para APIs internas**. REST solo para: webhooks externos, NextAuth, bridge Cerebro. `/api/clientes` es temporal → migrar a tRPC en Fase 2. |
| 2026-05-07 | **Sistema de multiagentes como infraestructura transversal**, no como fase del roadmap. |
| 2026-05-07 | **Fase 0 parcialmente completada fuera del flujo formal**: DataForSEO verificado con SERP test. Validación vs GSC se hace con el DataForSeoProvider en Fase 1. |
| 2026-05-07 | **Docker para desarrollo local**: PostgreSQL 16 + Redis 7 via docker-compose. Easypanel solo para producción. |
| 2026-05-07 | **Roadmap reordenado a 4 fases**. Sistema de multiagentes como infraestructura. |
| 2026-05-07 | **Frecuencia de tracking**: diario top 10 keywords (`isPriority: true`), semanal resto. |
| 2026-05-07 | **Cerebro SEO es herramienta 100% interna** para equipo (ADMIN/EDITOR). Eliminada vista cliente, magic link, UserRole.CLIENT, Fase 5. |
| 2026-05-07 | **Tesis del producto reformulada**: Cerebro SEO no compite en métricas SEO crudas — compite en CONTEXTO. Cruza datos SEO (DataForSEO, GSC, GA4) con Notion (clientes, tareas, estrategia, bitácora) y Cerebro web (análisis, conversaciones, hipótesis). |
| 2026-05-07 | **Repo GitHub**: `jorgeruiz/cerebro-seo` (privado, cuenta personal `jorgeruiz`). Click Society no usa GitHub Organizations por costo. |
| 2026-05-07 | **Análisis on-demand de Claude** movido a Fase 3. NO es chat full-featured. |
| 2026-05-07 | **Google OAuth Client ID** creado dedicado a Cerebro SEO (mismo Google Cloud project que Cerebro web; APIs GSC y GA4 ya habilitadas). |
| 2026-05-08 | **Costo real DataForSEO SERP Live**: $0.0155/query (depth:100), no $0.002 (eso es depth:10). Para producción con Standard Queue y depth:30 el costo baja sustancialmente. |
| 2026-05-10 | **OrbStack como reemplazo de Docker Desktop** para desarrollo local. Docker Desktop no arranca en MacBook Air M4 / macOS Tahoe 26.2. OrbStack es compatible 100% con `docker-compose.yml`. |
| 2026-05-10 | **Prisma requiere DATABASE_URL en el entorno del proceso** (no solo en `.env.local`). Comandos `prisma migrate dev` y `prisma studio` necesitan `DATABASE_URL=... npx prisma ...` o equivalente. Next.js carga `.env.local` automáticamente pero Prisma CLI no. |
| 2026-05-12 | **NextAuth usa `session.strategy: "jwt"` en producción.** Database strategy es incompatible con `next-auth/middleware` en Next.js 14 App Router: el middleware llama `getToken()` que solo decodifica JWTs — con database strategy la cookie tiene un UUID opaco y `getToken()` falla silenciosamente redirigiendo a `/login`. PrismaAdapter sigue activo para persistir User y Account. |
| 2026-05-12 | **Páginas server con Prisma/Redis requieren `export const dynamic = "force-dynamic"`.** Next.js intenta pre-renderizarlas en `npm run build`. Como BD y Redis no son accesibles en build time, el build falla. Páginas afectadas: `clientes/page.tsx`, `clientes/[id]/page.tsx`. |
| 2026-05-12 | **Dockerfile: ARG → ENV antes del `npm run build`.** Los ARGs de Docker no son visibles en el entorno de ejecución de `RUN` a menos que se exporten como ENV. Placeholders necesarios para que el build no falle aunque BD/Redis no estén disponibles. Redis además requiere `lazyConnect: true` en ioredis para no intentar conexión al importar el módulo. |
| 2026-05-12 | **Dominio de producción:** `seo.clicksociety.com.mx` (no `seo.clicksociety.mx`). El dominio de Click Society es `clicksociety.com.mx`, no el TLD `.mx`. DNS A record apuntando a `76.13.121.6`. |
| 2026-05-13 | **ADMIN ve todos los clientes sin filtrar por ClientUser.** `ClientUser` limita visibilidad solo para EDITORs (por email, no userId). Acceso EDITOR a cliente no asignado devuelve 404, no 403. |
| 2026-05-13 | **NextAuth en producción usa `session.strategy: "jwt"`.** Database strategy es incompatible con `next-auth/middleware` en App Router. PrismaAdapter sigue activo para persistir User y Account. |
| 2026-05-13 | **Páginas server que tocan Prisma o BullMQ requieren `export const dynamic = "force-dynamic"`.** Evita pre-render en build cuando BD/Redis no están accesibles. Páginas afectadas: `clientes/page.tsx`, `clientes/[id]/page.tsx`. |
| 2026-05-13 | **Cerebro SEO maneja todos los clientes activos (42), no solo SEO.** Vista default filtra `services.has("seo")`. Toggle "Todos los activos" muestra los 42. Costo variable (DataForSEO, Claude) solo aplica a clientes con `"seo"` en services. |
| 2026-05-13 | **Toggle SEO/Todos en `/clientes` con persistencia en localStorage via URL searchParam.** Default: filtro SEO activo. |
| 2026-05-13 | **Migraciones SIEMPRE con `prisma migrate dev` en local y `prisma migrate deploy` en producción.** Nunca SQL raw sin sincronizar `_prisma_migrations`. Si se aplicó SQL raw de emergencia, usar `prisma migrate resolve --applied <nombre>` antes del próximo deploy. |
| 2026-05-14 | **Cerebro SEO maneja todos los clientes activos (42), no solo SEO.** Vista default filtra a clientes con `services` incluyendo `"seo"` (~12). Toggle "Todos los activos" muestra los 42. Costo variable (DataForSEO, Claude) solo aplica a clientes con `"seo"` en services. |
| 2026-05-14 | **Campo `services String[]` en Client** (migración `add_client_services`). Valores normalizados: `seo`, `google_ads`, `meta_ads`, `contenidos`. Campo "Servicio" en Notion (multi_select). 12 clientes con SEO, 38 con Google Ads, 8 Meta Ads, 6 Contenidos. |
| 2026-05-14 | **Workers BullMQ**: jobs de tracking/insights/backlinks/competitors/ai-search solo se encolan para clientes con `services.includes("seo")`. Audit y sync aplican a todos los activos. |
| 2026-05-14 | **Módulos SEO de vista detalle**: muestran lock icon + tooltip para clientes sin servicio SEO. Módulos sin lock: Términos de búsqueda, Tráfico de páginas, Eventos, Site Audit. |
| 2026-05-14 | **Dockerfile estructurado para invalidar caché correctamente**: `COPY prisma ./prisma` + `RUN prisma generate` ANTES del `COPY . .` para que la capa Prisma sea independiente del código fuente. Cualquier cambio en `src/` invalida solo las capas posteriores. |
| 2026-05-14 | **Migraciones siempre con `prisma migrate deploy` en startup** (no `db push`). Si una migración fue aplicada con SQL raw, usar `prisma migrate resolve --applied <nombre>` para registrarla en `_prisma_migrations` con el checksum correcto ANTES del siguiente deploy. |
| 2026-05-14 | **`startup.mjs` corre `prisma migrate deploy` que es idempotente**: si la migración ya está en `_prisma_migrations`, la salta sin re-aplicar el SQL. Garantiza arranque limpio en todos los deploys. |
| 2026-05-21 | **`NODE_OPTIONS=--max-old-space-size=2048` (inicial).** Build de Next.js requiere heap extra — el default Node (~1.5GB) agota el heap. Se eligió 2048 porque el VPS tenía 3.8GB RAM sin swap. Superado en Sesión 34b — ver decisión 2026-06-14. |
| 2026-05-24 | **4GB de swap configurados en VPS (`/swapfile`). Persistente en `/etc/fstab`.** Resuelve definitivamente los OOM kills de builds y prepara terreno para el crawler de site audit (Sesión 18). Con swap disponible, `--max-old-space-size=4096` es viable — actualizado en Sesión 34b tras 3er OOM. |
| 2026-06-14 | **Heap de build subido a 4096 + `cpus:1` en next.config.mjs.** El OOM del Sesión 34 (SIGABRT, heap 2046/2048MB) fue causado por el crecimiento acumulado de la app (~30 rutas dinámicas) combinado con el swap/RAM del servidor. `cpus:1` evita que Next.js lance varios workers de compilación en paralelo (cada uno con su propio heap) → reduce el pico de memoria total. El heap de 4096 da margen usando el swap de 4GB. Build confirmado: 308s, `✓ Compiled successfully`, `/clientes/[id]/contenido` en artefacto. |
| 2026-05-15 | **REDIS_URL en producción usa hostname interno `apps_cerebro-seo-redis`** — Easypanel genera hostnames con formato `<proyecto>_<servicio>`: underscore separa proyecto de servicio, guiones se preservan dentro del nombre del servicio. El error original era un hostname incompleto (sin prefijo `apps_`), no los guiones en sí. |
| 2026-05-15 | **Credenciales rotadas tras exposición accidental**: Anthropic API key, Notion Integration Token, Google OAuth Secret, DataForSEO API key. Pendiente rotar: Meta Access Token (si aplica), NEXTAUTH_SECRET, Postgres password, Redis password, SEO_INTERNAL_SECRET. |
| 2026-05-16 | **NextAuth usa `session.strategy: "jwt"` en producción.** Database strategy es incompatible con `next-auth/middleware` en App Router: el middleware llama `getToken()` que solo decodifica JWTs, con database strategy recibe un UUID opaco y falla silenciosamente. PrismaAdapter sigue activo para persistir User y Account. |
| 2026-05-16 | **`NEXTAUTH_URL_INTERNAL` debe ser el dominio público en producción**, no `http://localhost:3000`. Next.js usa esta variable para llamadas internas del middleware — si apunta a localhost, el middleware falla en el contenedor. |
| 2026-05-16 | **ADMIN ve todos los clientes activos; EDITOR solo los asignados vía `ClientUser` por email.** La tabla `ClientUser` está actualmente vacía — EDITORs sin asignaciones ven lista vacía. Requiere estrategia de roles resuelta antes de dar acceso al equipo. |
| 2026-05-16 | **El schema tiene `role UserRole @default(EDITOR)`**: todo login nuevo queda como EDITOR. Jorge promovido a ADMIN vía `UPDATE "User" SET role='ADMIN'` directamente en BD de producción (2026-05-17). No es escalable sin mecanismo automático. |
| 2026-05-16 | **Cerebro SEO maneja 42 clientes activos**. Vista default filtra a los 12 con servicio `seo`. Toggle "Todos los activos" muestra los 42. Costo variable (DataForSEO/Claude) solo para clientes con `services.includes("seo")`. |
| 2026-05-16 | **`REDIS_URL` en producción**: `redis://default:[password]@apps_cerebro-seo-redis:6379`. Hostname Easypanel: `apps_cerebro-seo-redis` (underscore proyecto-servicio, guiones en nombre servicio). Password embebido en la URL. Dos clientes en el código: `redis` (cache, fail-fast) y `redisBullMQ` (BullMQ, `maxRetriesPerRequest: null`). |
| 2026-05-16 | **Providers (GSC, GA4, DataForSEO) tienen `try/catch` en operaciones Redis.** Si Redis está caído, los providers van directo a la API externa (sin caché, pero con datos). Redis caído no bloquea el render de páginas. |
| 2026-05-19 | **GA4 validado en producción: el provider filtra a tráfico orgánico (`sessionDefaultChannelGrouping = "Organic Search"`)**, no tráfico total. Al validar los números del panel contra GA4 directo, ir a **Reports → Traffic Acquisition → Organic Search**, NO al Home/Overview de GA4 (que suma todos los canales). Comparar contra el total es falso negativo. |
| 2026-05-19 | **GSC y GA4 con datos reales validados en producción. Fase 1 COMPLETA.** |
| 2026-05-19 | **Estrategia de roles: `ADMIN_EMAILS` env var.** Lista de emails separados por coma en Easypanel → jwt callback promueve a ADMIN en cada login sin tocar la BD. Retrocompatible: si la var no está definida, el rol viene de la BD. `@default(EDITOR)` en schema sigue activo — todo login nuevo que no esté en ADMIN_EMAILS entra como EDITOR. |
| 2026-05-19 | **ClientUser granular dormido.** Todos los usuarios autenticados (ADMIN y EDITOR) ven todos los clientes activos. ClientUser se activará en Fase 2+ si se necesita restricción por cuenta. EDITOR no ve costos de API (no hay UI de costos expuesta). |
| 2026-05-20 | **Estrategia de roles C+A desplegada**: (C) EDITOR ve todos los clientes activos igual que ADMIN — `ClientUser` ya no filtra en `/clientes` ni en `[id]`. (A) Rol asignado por `ADMIN_EMAILS` en callback `jwt` de NextAuth, normalizado lowercase+trim, idempotente en cada refresh. `ClientUser` permanece en schema dormido. Jorge y Félix configurados en `ADMIN_EMAILS`. |
| 2026-05-20 | **`ADMIN_EMAILS` es la autoridad sobre roles en producción.** Sobreescribe `User.role` de BD en cada login. El `UPDATE` manual del 2026-05-17 queda obsoleto — la fuente única de verdad para promoción de ADMIN es la env var de Easypanel. |
| 2026-05-20 | **Postgres `cerebro-db` es compartido con Cerebro web.** Rotación de password requiere coordinar actualización de `DATABASE_URL` en ambos servicios simultáneamente. NO rotar en sesiones solo-Cerebro-SEO. |
| 2026-05-20 | **Credenciales rotadas (sesión 12)**: `NEXTAUTH_SECRET`, `SEO_INTERNAL_SECRET`, Redis password. Postgres password aplazado (compartido con cerebro-web). Meta Access Token N/A en Cerebro SEO. |
| 2026-05-21 | **SSO entre Cerebro y Cerebro SEO: Opción B — Login separado con mismas credenciales Google OAuth.** Cookie compartida en dominio padre descartada. Cero acoplamiento entre apps prevalece sobre fricción de 1 click para equipo de 3 personas. Reconsiderar si escala el equipo o se comercializa (Auth0, Clerk). |
| 2026-05-21 | **Bridge Cerebro: workers construidos pero NO schedulados.** Bloqueador: 3 endpoints en Cerebro web no existen aún (`/api/internal/seo/clients`, `…/tasks/active`, `…/strategy/current`). Activar descomentando TODO en `src/server/jobs/schedulers.ts` cuando Cerebro web los exponga. | ~~SUPERADA — ver decisión 2026-05-21 abajo~~ |
| 2026-05-21 | **Bridge Cerebro 100% operativo.** Workers `sync:cerebro` (cada 6h) y `sync:cerebro-tasks` (cada 15min × cliente SEO) schedulados y activos en producción desde Sesión 16. `schedulers.ts` restaurado — ya no hay bloque TODO comentado. `CEREBRO_BASE_URL` es **variable de entorno requerida en producción** (Easypanel → env vars del servicio `cerebro-seo`). Sin ella los workers arrancan pero todos los requests al bridge fallan silenciosamente con `console.warn`. |
| 2026-05-21 | **`ClientStatus.PAUSED`** = cliente que ya no aparece en Cerebro (eliminado/desactivado). `ClientStatus.INACTIVE` no existe en el schema — usar `PAUSED`. |
| 2026-05-31 | **Soft delete en `Keyword` y `Competitor`**: `deletedAt DateTime?` — no borrar filas de BD, solo setear timestamp. Toda query activa filtra `deletedAt: null`. Migración `add_keyword_softdelete_competitor_timestamps`. `rank-tracking-processor` actualizado con `deletedAt: null`. |
| 2026-05-31 | **Configuración del cliente en página dedicada `/configuracion`**: las keywords y competidores se gestionan ahí, no en el wizard de alta (que solo hace alta inicial). El wizard mantiene su lógica actual — no se modifica. |
| 2026-05-31 | **`Array.from(new Set(...))` en vez de `[...new Set(...)]`** en server actions TypeScript. El spread de iterables requiere `downlevelIteration` o target ES2015+ — `Array.from()` es seguro con cualquier target. |
| 2026-06-05 | **Sidebar: Settings solo visible para ADMIN.** El nav item de `/settings` se oculta para EDITORs en `Sidebar.tsx` usando la sesión del servidor. Íconos Lucide reales en todos los items (reemplaza placeholders). Commit `69d9482`. |
| 2026-06-10 | **Plan de Contenido on-demand.** Módulo `/contenido/` genera planes de contenido SEO con Claude Sonnet 4.6. Cruza keywords, gaps de competidores, oportunidades GSC y ciclo activo. Modelo `ContentPlan` en BD (tabla separada, historial por cliente por mes). Costo estimado $0.01–0.03/plan — no se encola en BullMQ (on-demand, igual que Análisis Claude). |
| 2026-09-26 | **`Client.domain` marcado `@deprecated`** en schema.prisma. Nuevas lecturas deben usar `Site.url`. Campo se mantiene por backward compat con Notion sync. |
| 2026-09-26 | **`resolveSite(clientId, siteId?)` reemplaza todos los `Site.findFirst({ where: { clientId } })`** — 10 sitios en 6 archivos de producción. Guard de pertenencia: con `siteId` valida `site.clientId === clientId`, sin `siteId` retorna el site único o lanza error tipado (`NoSiteError` / `AmbiguousSiteError`). Preparación para multi-proyecto sin cambios de schema. |
| 2026-09-26 | **Orden de migración multi-proyecto:** wizard de nuevo proyecto ANTES de migración siteId en modelos. El wizard necesita `getOrganicCompetitors` y Research extendido, no los 14 modelos con siteId. |
| 2026-06-14 | **AEO Research (Capa A pilar AEO/GEO).** Módulo `/aeo-research/` recopila preguntas via DataForSEO Labs `keyword_suggestions` (filtrado a palabras-pregunta, cache 7d) + SERP PAA extraction (cache 7d, $0.002/req × seed). Las preguntas se clasifican con Claude Sonnet 4.6 en clusters temáticos AEO (featured snippets/PAA/voz) y GEO (citación por ChatGPT/Gemini/Perplexity/Claude). Modelo `AeoResearch` en BD (clusters Json = `AeoResearchResult` completo). ADMIN-only, seeds automáticas desde keywords `isPriority`. Costo estimado $0.01–0.05/análisis (labs + PAA + Claude). Capa B (escalar a Perplexity/SearchGPT APIs reales) queda como próximo push. |
| 2026-06-14 | **Sección global `/research` (Sesión 37).** Research ephemero sin cliente: modo keywords (ideas + preguntas + clusters AEO/GEO con Claude) y modo dominio (rank overview). Resultados solo en memoria React — sin modelo Prisma nuevo. `classifyAeoResearchEphemeral` en `aeo-classify.ts` clasifica sin guardar a BD. `ApiUsage` se loggea con `clientId: null` (campo ya nullable). Sidebar: ítem "Research" (FlaskConical, visible ADMIN + EDITOR). Útil para preventa, análisis de campañas y research ad-hoc sin cliente asignado. |
| 2026-06-14 | **Portapapeles de estrategia por cliente (Sesión 38).** EN MEMORIA — no persiste en BD, localStorage ni sessionStorage. React Context (`ClipboardContext`) montado en `clientes/[id]/layout.tsx` keyed por clientId: persiste al navegar entre módulos del mismo cliente, se resetea al cambiar de cliente. Items: keyword/aeo_cluster/content_idea con payload markdown. Botones Plus/Check en keyword-ideas (columna nueva "Copiar"), AeoResearchPanel (ClusterCard header), ContentPlanPanel (IdeaCard header). Página `/portapapeles`: items agrupados por tipo, "Copiar todo" (navigator.clipboard), "Vaciar", warning temporal, empty state. Guard 4a (beforeunload) implementado. Guard 4b (navegación interna Next.js App Router): NO implementado — router.events no existe en App Router; se documenta como limitación menor. |
| 2026-06-22 | **Sync de clientes: lista blanca de Estado + upsert + ocultamiento.** CAUSA RAÍZ de 160 duplicados: sync sin filtro ni upsert creaba clientes nuevos en cada corrida. FIX: (1) `notion-direct.ts` lee Notion con filtro OR `Estado ∈ {Activo, En Pausa}` (lista blanca — Cancelado, Proyecto, Consultoría NO pasan). (2) Worker `cerebro-sync-worker.ts` hace upsert por `cerebroClientId` (nunca insert ciego). (3) Clientes que salen del filtro → `status: PAUSED` (ocultos, no borrados). Regla de negocio documentada: solo lista blanca, nunca lista negra. Script `scripts/cleanup-and-resync.ts` para limpieza + repoblado. |
| 2026-09-03 | **AEO Readiness como capa algorítmica del Site Audit.** 10 checks ($0 costo) que evalúan legibilidad para crawlers de IA: robots.txt (GPTBot/ClaudeBot/PerplexityBot/OAI-SearchBot), Content-Signal, llms.txt, llms-full.txt, rutas .md, content negotiation, Link header/tag alternate, SSR content (> 200 palabras sin JS), sitemap. Score 0-100 con pesos (robots + SSR pesan doble). Nunca recomendar user-agent sniffing (cloaking). La vía correcta es content negotiation. |
| 2026-09-03 | **Orquestador: un POST por oportunidad, sub-tareas en el payload.** No mandar 1 tarea por sub-acción — el Orquestador hace fan-out. Preserva el vínculo con el objetivo padre y evita que la regla de agrupación colapse como duplicados. |
| 2026-09-03 | **sourceId y oppType van dentro de payload, no top-level.** El intake de Cerebro lee `payload.sourceId` y `payload.oppType`. Como campos top-level se ignoran en silencio. |
| 2026-09-03 | **sourceUrl nunca null para la agrupación del Orquestador.** La agrupación requiere `sourceUrl + sourceCategory` no-null. Si las sub-tareas no comparten targetUrl, usar `/clientes/{clientId}/analisis` como fallback. |
| 2026-09-03 | **`priority` (no `prioridad`) en el body del intake.** Mantener nombre existente de la interfaz `OrchestratorPayload`. Mapeo: alto→alta, medio→media, bajo→baja. |
| 2026-09-03 | **NO se manda `actionType` desde Análisis Claude.** La clasificación es lookup del Orquestador, no de Cerebro SEO. |
| 2026-09-03 | **decomposeAction() no tiene límite explícito de sub-tareas.** max_tokens 1500 es el freno implícito (~10-12 sub-tareas). JSON truncado → fallback a 1 sub-tarea. |
| 2026-09-03 | **Envíos al Orquestador son fire-and-forget.** No se persisten en BD de Cerebro SEO. El botón pierde estado al recargar. Duplicados prevenidos solo por merge del Orquestador (sourceUrl + sourceCategory). |
| 2026-09-26 | **Plan mensual estable (pull, no push).** Cerebro SEO genera plan lazy la primera vez que se pide (`type=monthly`), lo persiste y devuelve idéntico todo el mes. Max 6 steps accionables. El Orquestador pide (pull), Cerebro SEO no empuja (push). |
| 2026-09-26 | **8 kinds en el catálogo del advisor.** Agregados `contenido-optimizar` (reescribir body text existente) e `interlinking` (enlaces internos). Claude no defaultea a "meta" — tiene árbol de decisión explícito. |
| 2026-09-26 | **Campo `origin` en NextStep (v3).** `"data"` = métrica lo dicta, `"ai-insight"` = recomendación estratégica. Informativo para el equipo, no afecta ejecución. |
| 2026-09-26 | **Responsabilidades Cerebro SEO vs Orquestador.** SEO detecta y analiza. Orquestador decide, descompone y ejecuta. `decomposeAction` debería migrar al Orquestador (refactor futuro). |
| 2026-09-26 | **Steps internos no se generan.** El advisor no genera steps de configuración de la plataforma (benchmark, tracking, keywords). Esos los genera `preconditions.ts` como categoria "setup". |
| 2026-09-30 | **Orquestador eliminado como intermediario.** Cerebro SEO envía steps directamente a Constructor. `orchestrator-actions.ts` es dead code (no se borra por ahora). Todos los botones "Enviar al Orquestador" eliminados de 5 componentes (Oportunidades, Audit, Contenido, Análisis, AEO). Reemplazados por botones clipboard "Agregar al Plan del Mes". |
| 2026-09-30 | **Ruteo inteligente a Constructor.** 3 rutas: `direct-blog` ($0, 3-8s, /blog/publish), `direct-landing` ($0, 3-8s, /content/publish), `direct-meta` (fallback a agente SSE por falta de page_paths estructurados), `agent` (~$0.05, 30-90s, /change-requests/create-and-execute), `human` (no llama a Constructor). Meta tags usará endpoint directo cuando el Advisor incluya page_paths. |
| 2026-09-30 | **Constructor identifica proyectos por `notion_client_id`** que es el `cerebroClientId` de nuestro modelo Client. No usamos `project_id` UUID de Constructor. |
| 2026-09-30 | **Env vars Constructor:** `CONSTRUCTOR_URL` (no `CONSTRUCTOR_BASE_URL`) y `CONSTRUCTOR_INTERNAL_SECRET`. Ambas opcionales en env.ts pero requeridas en runtime para ejecutar planes. Ya configuradas en Easypanel. |
| 2026-09-30 | **Plan Mensual como página dedicada** (`/clientes/[id]/plan-mensual`). Sustituye la visión ad-hoc de envíos individuales al Orquestador. Filtrable por mes, progress bar, polling 15s. |
| 2026-09-30 | **IGNORED en StepExecutionStatus.** Permite ignorar tareas fallidas para alcanzar 100% de progreso. Solo aplicable a steps con status FAILED. |
| 2026-09-30 | **Human Tasks generan pasos detallados + prompt con Claude.** Al procesar un step HT, el worker llama a Claude Haiku/Sonnet para generar: (1) lista de pasos accionables (máx 8), (2) prompt listo para pegar en Code. Ambos se guardan en BD (detailedSteps Json, prompt Text). |
| 2026-09-30 | **Campo `framework` en Site.** Valores: "nextjs", "wordpress", "custom", null. Solo clientes con framework "nextjs" pueden ejecutar tareas en Constructor. Dato viene de Notion (sync pendiente). |
| 2026-09-30 | **Contenido (blog/landing) lo redacta Cerebro SEO con Claude** y lo envía a Constructor vía endpoints directos. Si Constructor falla, el contenido se puede copiar y pegar en la sección de Blog de Constructor manualmente. |
| 2026-09-30 | **"Revisar en producción" (HT) no bloquea la ejecución.** HTs pendientes no impiden que el worker siga con los siguientes steps. El usuario los completa manualmente cuando quiera. |

---

## 3. Decisiones pendientes

1. **SSO entre Cerebro y Cerebro SEO para el equipo**: ¿cookie en dominio padre `clicksociety.mx` o login separado con mismas credenciales? *Resolver antes de que Fase 2 esté en producción.*
2. **AI Search Visibility provider**: DataForSEO LLM APIs vs Profound vs stack propio. *Resolver en Fase 4.*
3. ~~**Profundidad de SERP en tracking producción**~~ ✅ RESUELTO 2026-05-27: depth:30 Standard Queue (~$0.00195/req). Todos los clientes SEO directos (12).

---

## 4. Backlog de Fase 1

**Completado (Sesiones 1–4):**
- [x] Proyecto Next.js 14 inicializado (App Router + TypeScript + Tailwind + shadcn base-nova)
- [x] Prisma schema completo: modelos de negocio + NextAuth (ADMIN/EDITOR) + JobLog
- [x] `src/env.ts`: validación de ENV con Zod al startup
- [x] `src/lib/redis.ts`, `src/lib/db.ts`: singletons de ioredis y Prisma
- [x] NextAuth v4: Google OAuth + roles (ADMIN/EDITOR) inyectados en sesión
- [x] Middleware de protección de rutas
- [x] Sistema de multiagentes: `queues.ts`, `base-worker.ts`, `insights-processor.ts`, `insights-worker.ts`, `schedulers.ts`, `init.ts`
- [x] Layout admin: Sidebar con branding (gradiente Click Society)
- [x] Página de login: Google OAuth
- [x] Listado de clientes: grid con estado del ciclo, alertas, tareas pendientes
- [x] Wizard de alta de cliente: 3 pasos
- [x] Vista detalle de cliente: portada con gráfica mock, InsightCards, operativa, 9 módulos placeholder
- [x] `POST /api/clientes`: endpoint REST temporal (migrar a tRPC en Fase 2)
- [x] `.env.example` con todas las variables
- [x] Setup git: `git init` + `.gitignore` + primer commit + push a `jorgeruiz/cerebro-seo`
- [x] `docker-compose.yml` creado (postgres:16-alpine + redis:7-alpine)
- [x] `.env.local` completo con todas las credenciales reales
- [x] Provider layer: `src/server/providers/seo-data.ts` (interface) + `src/server/providers/dataforseo.ts` (4 métodos reales + stubs)
- [x] Script de validación: `scripts/validate-dataforseo.ts` — ejecutado dos veces
- [x] OrbStack instalado — Docker Desktop reemplazado en MacBook Air M4
- [x] `docker compose up -d` → postgres + redis corriendo (healthy)
- [x] `prisma migrate dev --name init` → migración `20260510075453_init` aplicada, 21 tablas creadas
- [x] `prisma generate` → Prisma Client v5.22 generado
- [x] App arranca con BD real: `npm run dev` → 307 /api/auth/signin (correcto)
- [x] ApiUsage poblada: 15 rows ($0.225 USD) de re-ejecución del script de validación

**Completado (Sesiones 6 y 7 — deploy y login producción):**
- [x] Setup Easypanel completo vía API tRPC: servicios Redis + App, env vars, dominios, build type
- [x] `Dockerfile` + `startup.mjs`: build multi-stage, crea BD `cerebro_seo`, corre migraciones, arranca Next.js
- [x] `src/env.ts`: guard `SKIP_ENV_VALIDATION=1` para build Docker
- [x] `src/lib/redis.ts`: `lazyConnect: true` — evita ECONNREFUSED en build time
- [x] `export const dynamic = "force-dynamic"` en `clientes/page.tsx` y `clientes/[id]/page.tsx`
- [x] `src/lib/auth.ts`: `session.strategy: "jwt"` — fix crítico para que el middleware funcione en App Router
- [x] `src/types/next-auth.d.ts`: extensión JWT con `id` y `role`
- [x] Login en producción verificado: `jorge@clicksociety.com.mx` → `/clientes` con sesión activa
- [x] DNS `seo.clicksociety.com.mx` → `76.13.121.6` activo
- [x] Google OAuth redirect URI `https://seo.clicksociety.com.mx/api/auth/callback/google` registrado

**Completado (Sesión 5):**
- [x] `auth.ts`: scopes GSC + GA4 con access_type offline + prompt consent para refresh token
- [x] `env.ts`: eliminado EMAIL_SERVER/FROM, PAGESPEED y bridge opcionales
- [x] `login/page.tsx`: simplificado a solo Google OAuth button
- [x] `google-oauth.ts`: helper OAuth2Client con auto-refresh persistido
- [x] `google-search-console.ts`: provider GSC con caché Redis 24h
- [x] `google-analytics-4.ts`: provider GA4 con caché Redis 4h, filtro Organic Search
- [x] `notion-direct.ts`: lectura directa Notion (TEMPORAL) para seed de clientes
- [x] `scripts/seed-clients.ts`: script de siembra de clientes desde Notion
- [x] `clientes/[id]/page.tsx`: fetch real GSC + GA4, log a ApiUsage, KPI cards GA4
- [x] `ClientPortadaChart.tsx`: acepta datos reales, fallback si GSC no configurado
- [x] `tailwind.config.ts`: colores shadcn/ui completos (fix build pre-existente)
- [x] `globals.css`: fix `outline-ring/50` incompatible con Tailwind v3
- [x] `.eslintrc.json`: `argsIgnorePattern: ^_` para stubs del DataForSEO provider
- [x] Build de producción exitoso (`npm run build`)
- [x] Commit + push a `jorgeruiz/cerebro-seo`

**Completado (Sesiones 8 y 9 — 2026-05-13/14):**
- [x] `actions.ts`: server actions `listGscSites()`, `setClientGscProperty()`, `getGscSnapshot()` (snapshot 28d con deltas vs período anterior)
- [x] `GscConnectSection.tsx`: CTA para conectar GSC cuando `site.gscProperty` no está configurado
- [x] `GscSnapshotCards.tsx`: 4 KPI cards (clics, impresiones, posición, CTR) con TrendingUp/TrendingDown
- [x] `ClientPortadaChart.tsx`: rangos 28d/90d/12m (removido 7d), default 90d, fetch de 365d para soportar 12m sin extra calls
- [x] Tests vitest: `google-search-console.test.ts` — 4 casos (happy path, ceros, caché hit)
- [x] `services String[]` en Client — migración `add_client_services` + seed desde Notion (42 clientes, 12 con SEO)
- [x] `ServiceToggle.tsx`: filtro SEO/Todos persistido en localStorage + URL searchParam
- [x] Lock icons en módulos SEO de portada para clientes sin servicio SEO contratado
- [x] BullMQ schedulers: jobs de costo variable solo para clientes con `services.includes("seo")`
- [x] Dockerfile reestructurado: capa Prisma independiente del código fuente
- [x] Migración `add_client_services` registrada en `_prisma_migrations` via `prisma migrate resolve --applied`
- [x] Seed de clientes corrido en producción: 42 clientes + servicios desde Notion

**Completado (Sesiones 10/11 — 2026-05-15 a 2026-05-18):**
- [x] `fix: fallback correcto en ClientPortadaChart cuando gscData es null`
- [x] `fix: aumentar heap de Node a 4GB durante build para evitar OOM`
- [x] `fix: eliminar fallback hardcodeado de Redis y desacoplar providers de Redis`
- [x] `fix: dos clientes Redis separados (cache fail-fast + BullMQ)`
- [x] Rol de Jorge promovido a ADMIN en producción vía UPDATE directo en BD
- [x] `feat: GA4 snapshot 28d con deltas en portada del cliente` (Ga4SnapshotCards, getGa4Snapshot, CTA)
- [x] `feat: infraestructura tRPC + clientesRouter en paralelo a /api/clientes`

**Completado (Sesión 12 — 2026-05-20):**
- [x] Estrategia de roles C+A implementada y desplegada en producción
- [x] NEXTAUTH_SECRET rotado y validado
- [x] SEO_INTERNAL_SECRET rotado
- [x] Redis password rotado y validado con app + GSC/GA4

**Pendiente (Sesión 13):**
- [ ] **Validar acceso de Félix**: login en ventana incógnito fresca para confirmar rol ADMIN y visibilidad de clientes
- [ ] **Rotar Postgres password**: coordinar con sesión que también actualice `cerebro-web` (compartido)
- [ ] **Migrar wizard /api/clientes → tRPC**: Fase 2, requiere `@trpc/client` + `@trpc/react-query`

---

## 5b. Próximo paso concreto para el chat nuevo

**LEER ESTO PRIMERO** — estado al 2026-05-18:

1. **GA4 en portada** (último deliverable de Fase 1): implementar `getGa4Snapshot(clientId)` en `actions.ts` análogo a `getGscSnapshot()`, y `Ga4SnapshotCards.tsx` análogo a `GscSnapshotCards.tsx`. El provider `GoogleAnalytics4Provider.getOverview()` ya existe en `src/server/providers/google-analytics-4.ts`. El scope `analytics.readonly` ya está en OAuth. Jorge tiene tokens GA4 en producción (los solicitó al hacer login con scope offline).

2. **Verificar estado GA4**: algunos clientes tienen `ga4Property` en `Site` (los que Jorge configuró en el wizard). Los que no, mostrarán el bloque GA4 vacío o con CTA.

3. **Validar GSC**: Jorge debe entrar a `https://seo.clicksociety.com.mx`, abrir Molino Azteca y confirmar que la gráfica y snapshot son coherentes con Search Console directo.

4. **Resolver estrategia de roles** antes de dar acceso a Félix/Cindy.

5. Tras GA4 + validaciones + roles: **Fase 1 oficialmente cerrada**, arrancar planificación de Fase 2.

---

## 5. Backlog por fases (post Fase 1)

### Fase 2 — Datos reales fluyendo
- [x] GSC + GA4 en portada con datos reales ✅ Sesión 11
- [x] Módulo Términos de búsqueda (GSC) ✅ Sesión 13
- [x] Módulo Tráfico de páginas (GA4 + GSC) ✅ Sesión 14
- [x] Bridge Cerebro web (`cerebro-bridge.ts` + workers sync) ✅ Sesiones 15–16 — **100% operativo**
- [x] Primer site audit técnico (crawler + PageSpeed Insights) ✅ Sesión 18
- [x] Configuración editable del cliente (keywords + competidores + GSC/GA4) ✅ Sesión 20
- [x] Trigger manual de rank tracking (ADMIN) en módulo Keywords ✅ Sesión 20
- [x] Sync con Notion: clientes, tareas, estrategia (focus/goals) vía bridge ✅ Sesión 16 — workers `sync:cerebro` (6h) + `sync:cerebro-tasks` (15min) operativos
- [ ] Sync de bitácora vía bridge — DEUDA: Cerebro web no expone el endpoint todavía. No prioritario salvo que el equipo lo pida.
- [x] InsightsAgent activo para los 12 clientes SEO ✅ (`INSIGHTS_PILOT_CLIENT_IDS` no definido en Easypanel → todos activos)
- [ ] tRPC routers: `clientesRouter`, `ciclosRouter`, `insightsRouter`

### Fase 3 — Módulos SEO + Análisis
- [x] RankTrackingAgent ✅ Sesión 19
- [x] Módulo Backlinks (BacklinksAgent + vista + insights) ✅ Sesión 21
- [x] Módulo Competencia (CompetitorAgent + vista + SoV + gaps) ✅ Sesión 22
- [x] Módulo AI Search Visibility (worker Haiku + vista + chart semanal) ✅ Sesión 23
- [x] Módulo Análisis Claude on-demand (Sonnet 4.6 + contexto completo + JSON estructurado) ✅ Sesión 24
- [x] Módulo SEO Opportunities (algorítmico, 5 tipos, sin APIs externas) ✅ Sesión 25
- [x] Módulo Reporte Mensual (agregación BD + Claude Sonnet + render ejecutivo) ✅ Sesión 26
- [ ] Refactorizar `POST /api/clientes` → tRPC

### Fase 4 — IA y reportes
- [x] Módulo Keyword Ideas (DataForSEO Labs + AddKeywordButton) ✅ Sesión 27
- [x] Módulo Eventos/Timeline (7 fuentes, agrupado por mes, EventCard) ✅ Sesión 28
- [x] CycleCloseAgent (cierre atómico de ciclo + validación de hipótesis) ✅ Sesión 29
- [x] Reporte PDF exportable (@react-pdf/renderer, A4, diseño limpio) ✅ Sesión 30
- [x] Sparkline de tendencia en tabla de keywords (SVG inline, 30 días, color por trend) ✅ Sesión 31
- [x] Export CSV de keywords con filtros aplicados ✅ Sesión 31
- [x] Mejoras módulo Insights: sort severidad, Dark UI detalle, página historial /insights (tabs activos/resueltos/ignorados) ✅ Sesión 31
- [x] Historial de audits: selector de audits pasados, gráfica evolución de scores (Recharts), Dark UI completo ✅ Sesión 31
- [x] Fix Félix: `session` callback evalúa ADMIN_EMAILS en cada request — sin necesidad de re-login ✅ Sesión 31
- [x] Búsqueda de clientes en tiempo real + sort inteligente (alertas → tareas → nombre) ✅ Sesión 31
- [x] Dashboard global `/dashboard` con KPIs, alertas críticas, actividad 7d, estado de ciclos ✅ Sesión 31
- [x] Página `/settings` — estado sistema (DB/Redis), colas BullMQ, workers últimas ejecuciones, costos del mes, admins ✅ Sesión 32
- [x] Dark UI sweep completo — KeywordsTable, GscQueriesTable, PagesTrafficTable ✅ Sesión 33
- [x] Sidebar: íconos Lucide reales en todos los nav items + Settings solo visible para ADMIN ✅ Sesión 33b
- [x] Módulo Plan de Contenido (`/contenido/`) — `claude-content-plan.ts`, modelo `ContentPlan`, ADMIN-only, historial ✅ Sesión 34 commit `c82b0d6`
- [x] Módulo AEO Research (`/aeo-research/`) — `classifyAeoResearchForClient`, modelo `AeoResearch`, ADMIN-only, seeds de priority keywords, historial, clusters AEO/GEO ✅ Sesión 36 commit `1294d7b`
- [x] Sección global `/research` — research efímero sin cliente (keywords + dominio + AEO/GEO), sidebar FlaskConical, `classifyAeoResearchEphemeral`, `ApiUsage` con clientId null ✅ Sesión 37 commit `acec61e`
- [x] Portapapeles de estrategia por cliente — en memoria, por cliente, NO persistente; layout.tsx keyed; botones en keyword-ideas/aeo-research/contenido; página /portapapeles con copy markdown ✅ Sesión 38 commit `6ef3d69`
- [x] AEO Readiness en Site Audit — 10 checks algorítmicos de legibilidad para IA ($0 costo), score en Audit, UI con checks y fixes ✅ Sesión 35 commit `4877e92`
- [x] Integración Orquestador — botón en 5 módulos (Oportunidades, Audit, Contenido, AEO Research, Análisis Claude) ✅ Sesiones varias
- [x] Desglose de acciones Análisis Claude → Orquestador — decomposeAction + sub-tareas en payload ✅ Sesión 35 commits `27cdb45` + `bba2ea2`
- [ ] Persistir envíos al Orquestador en BD para evitar duplicados y tracking
- [ ] Agregar límite explícito de sub-tareas en decomposeAction (prompt + código)
- [ ] Loguear costo de decomposeAction en ApiUsage
- [ ] Probar AEO Readiness contra clientes reales (trigger-aeo-probe.ts)

---

## 6. Bloqueadores actuales

| Bloqueador | Dueño | Acción requerida |
|---|---|---|
| ~~Validación acceso Félix~~ | ~~Resuelto~~ | **RESUELTO (Sesión 31).** Fix en `session` callback de `auth.ts` — ADMIN_EMAILS re-evaluado en cada request. No requiere re-login. |
| ~~Workers de sync Cerebro~~ | ~~Resuelto~~ | **RESUELTO (Sesión 16).** Workers activos. **Fix Sesión 41:** sync reescrito con lista blanca + upsert + ocultamiento. Causa raíz de 160 duplicados identificada y corregida. |
| **Cleanup producción (Sesión 41)** | Jorge | Ejecutar `npx tsx scripts/cleanup-and-resync.ts` en contenedor app. Backup ya hecho. Deploy `451d55f` activo. |
| Postgres password pendiente | Sesión coordinada | Compartido con cerebro-web — no rotar solo en Cerebro SEO. |
| Validar calidad de insights (**en curso**) | Félix (1-2 semanas) | Insights reales generados y verificados visualmente en producción (Sesión 17). Félix debe revisar si son accionables. Si sí → expandir a 12 SEO (borrar `INSIGHTS_PILOT_CLIENT_IDS` de Easypanel). |

---

## 7. Riesgos vivos

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| Calidad datos DataForSEO insuficiente | Baja | Alto | Validación vs GSC pendiente (Molino Azteca parece correcto; RFN y Quicsa no rankean — validar en GSC) |
| Costos DataForSEO más altos de lo estimado | Media | Medio | Costo real depth:100 = $0.0155/query; para producción usar Standard Queue + depth menor |
| Sync con Cerebro más complejo de lo previsto | Media | Medio | REST simple ya decidido; `cerebro-bridge.ts` pendiente |
| Sitios bloquean al crawler | Media | Bajo | User agent custom, respeto robots.txt, fallback Playwright |
| Bug de autorización entre clientes | Baja | Crítico | Toda query Prisma filtra por `clientId` de sesión |
| Félix no puede entrar como ADMIN | Media | Medio | JWT firmado con secret viejo o cache. Probar incógnito. Si persiste: revisar ADMIN_EMAILS en Easypanel. |
| Postgres password sin rotar | Baja | Medio | Compartido con cerebro-web; aplazado para sesión coordinada. No es urgente (no expuesto externamente). |

---

## 8. Bitácora de sesiones

### Sesión — 2026-12-03 ✅ Sync Notion unificado (plataforma, GSC/GA4, repo)
**Participantes:** Jorge + Claude
**Problema:** clientes Next.js en Notion veían "El chat de cambios solo está disponible para sitios Next.js" y la portada "Sin datos de dashboard" (ej. Click Society), aunque Notion estaba completo.
**Causa:** (1) el botón Sync (`sync-action.ts`) no tocaba `Site` y creaba clientes sin sitio; (2) el job `sync:cerebro` solo copiaba GSC/GA4 al crear el cliente; (3) solo se leía "Plataforma Blog" con mapeo exacto; (4) "Repo GitHub" de Notion no se leía.

**Implementado:**
- `src/lib/notion-client-sync.ts`: lógica única para botón y job. Crea Site si falta; plataforma desde "Plataforma web" (fallback "Plataforma Blog"), Notion manda; GSC, GA4, repo y Proyecto Vercel se llenan solo si están vacíos localmente; registra jobs de clientes nuevos/reactivados; encola `dashboard:snapshot` inmediato al obtener GSC.
- `notion-direct.ts`: `normalizeFramework` (tolerante a mayúsculas/espacios/puntos) y `parseGithubRepo`.
- Selección de sitio determinística (`orderBy id asc`) en agent-chat y dashboard-snapshot.
- Tests: `src/lib/__tests__/notion-client-sync.test.ts`.

**Decisiones:**
- 2026-12-03 — Notion es fuente de verdad para la plataforma cuando da un valor claro; GSC/GA4/repo locales configurados a mano no se sobrescriben.
- 2026-12-03 — El botón Sync no desactiva clientes ausentes de Notion; eso lo sigue haciendo solo el job cada 6 h.

**Pendiente:** tests preexistentes fallando (schedulers jobId `insights:` vs `-`, rank-tracking, branch-integrity) — no relacionados con este cambio.

### Sesión S3 — 2026-10-08 ✅ COMPLETA (Página Plan Mensual + flujo end-to-end)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Página `/clientes/[id]/plan-mensual` completa con flujo de ejecución conectado al worker.

**Implementado:**
- `plan-mensual/page.tsx`: SSR force-dynamic, header con breadcrumb
- `plan-mensual/actions.ts`: 8 server actions (getPlanData, executeTask, completeHumanStep, voidTask, retryFailedTask, activatePlan, runWatchdog)
- `plan-mensual/PlanMensualPanel.tsx`: UI completa con:
  - Progress bar total con gradiente Click Society
  - Selector de mes para historial
  - Tareas agrupadas por modo (IA/Hibrido/Manual) con contadores
  - Cada tarea expandible: objetivo, pasos con badges AI/HT, criterios de aceptacion
  - Progress bar por tarea (pasos completados/total)
  - Acciones: Ejecutar (READY+AI/HYBRID), Completar paso HUMAN, Reintentar (FAILED/PLANNING), Anular
  - Info del ultimo run (costo, build, rutas cambiadas)
  - Polling 15s cuando hay trabajo activo
  - Banner plan PLANNING con boton Activar y Watchdog
  - Empty state con link a Analisis Claude
  - Columna derecha: placeholder terminal para S4
- `ClientSidebar.tsx`: link "Plan Mensual" (ClipboardList) en grupo Estrategia
- Flujo verificado: actionExecuteTask encola correctamente en planTaskQueue, worker consume y actualiza status
- actionRetryFailedTask distingue fallo en decomposicion (re-enqueue) vs ejecucion (reset READY)
- actionRunWatchdog expone watchdog para tareas stuck >10min
- Decomposer auto-activa plan a ACTIVE cuando todas las tareas tienen pasos

**Archivos nuevos:** 3 (page.tsx, actions.ts, PlanMensualPanel.tsx)
**Archivos modificados:** 1 (ClientSidebar.tsx)
**Commits:** 2 (feat S3 + fix flujo)

---

### Sesión S2f — 2026-10-13 ✅ COMPLETA (Agregar al plan desde cualquier módulo)
**Participantes:** Jorge + Claude Code
**Resultado:** Infraestructura + botón colocado en 9 módulos, desplegado.

**Implementado:**
- Migración: PlanTask.sourceRef (Json?) — { module, itemId, snapshot }
- actionAddToPlan: crea/reutiliza plan, dedup por module+itemId, encola decomposición
- AddToPlanButton: modal prellenado, snapshot expandible, "En el plan" si ya existe
- Análisis recibe tareas activas del plan actual para no proponer duplicados
- Decomposer genera justificación+impacto cuando la tarea tiene sourceRef con snapshot
- Botón compacto en 9 módulos con defaults inteligentes:
  - keywords (tabla, por keyword), audit (card, por issue), competencia (tabla, por gap)
  - oportunidades (card header), ai-search (tabla, solo no mencionados), backlinks (card, solo perdidos)
  - terminos-busqueda (tabla, por query GSC), insights (row action, solo activos), contenido (card header)
- Documentación actualizada: architecture.md v7, project_spec.md v6

**Pendiente (próxima sesión):**
- Probar en Quicsa desde 3 módulos distintos y verificar tareas + pasos generados
- S4b: interactive tool approval
- S4d: límites + bitácora visible en plan page
- S4e: terminal read-only cuando tarea AI corriendo

---

### Sesión S3a — 2026-10-16 ✅ COMPLETA (Motor WordPress — ejecución por plugin)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ El worker ya no falla para tareas WordPress. Path de ejecución WP completo.

**Diagnóstico previo (trazado antes de cambiar nada):**
- `Site.platform=WORDPRESS` correcto en producción para Navalsa
- Claude generaba HUMAN para todas las candidatas WP (conservador) — enforceModeRules solo bajaba, nunca subía
- `task-processor.ts:71` mataba toda tarea WP con `"Site no tiene githubRepo"` — no existía path WP

**Cambios:**
- `analysis-candidates.ts`: `enforceModeRules` ahora SUBE HUMAN→AI cuando título/desc match WP_ALLOW_AI_PATTERNS y no hay WP_FORCE_HUMAN_PATTERNS (blog, meta, alt → AI)
- `site-platform.ts`: `ineligibilityReason` actualizado (WP sin bloqueo, agrega `isEligibleForWpExecution`)
- `plan-eligibility.ts`: `canSendCandidate` correcto — WP siempre permitido, NX bloquea solo si no hay repo
- `wp-proxy-client.ts`: agrega `publishWpPost`, `updateWpSeo`, `updateWpPost` (write API v1.5.0)
- `task-decomposer.ts`: steps AI en WP generan JSON estructurado `{action, endpoint, payload, content_brief}`
- `task-processor.ts`: motor WP mínimo completo:
  - Routing antes del guard `!githubRepo`: si platform=WP → `processWpTask()`
  - `processWpTask`: loop de pasos, HUMAN=pause, AI=ejecutar via proxy
  - `executeWpAiStep`: parsea JSON estructurado del step.prompt
  - `executeWpPublish`: Claude genera HTML 1500-2500w → `POST /publish` borrador → guarda draft_url
  - `executeWpSeo`: Claude genera meta → `POST /seo/{id}` (si page_id>0) o STAGED (si page_id=0)
  - update/media: STAGED (motor mínimo)

**Bloqueadores activos:**
- Proxy M2M (WP_PROXY_SECRET) no desplegado en Cerebro web → `GET /capabilities` retorna 401 → decomposer usa catálogo estático v1.5.0 → steps AI sin page_ids reales
- Cuando se despliegue el proxy en cerebro-web, los steps de meta usarán page_id real y se aplicarán via `POST /seo/{id}`

**Env vars necesarias en worker (Easypanel):**
- `CEREBRO_API_URL`: ya existe (cerebro.clicksociety.com.mx o equivalente)
- `WP_PROXY_SECRET`: pendiente de agregar cuando cerebro-web despliegue el auth M2M

**Commit:** `f15167c`

---

### Sesión IMG — 2026-10-17 ✅ COMPLETA (Imágenes AI con Higgsfield + correcciones flujo WP)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Motor de imágenes AI integrado al plan mensual + 3 correcciones de flujo WP. 30 tests.

**Imágenes AI (Higgsfield):**
- `image-executor.ts`: Higgsfield API (submit → poll con backoff → terminal state), sharp WebP optimization (max 1600px, <200KB), Claude Vision QA con 1 reintento
- Solo blogs (guard blog-only validado en worker, no solo en prompt del decomposer)
- Portada → featured_media automático via PUT /update/{id} con featured_image_id
- Brand colors: WP vía GET /kit (Elementor system_colors), Next.js vía DESIGN.md
- Max 2 imágenes/tarea. Costos registrados en ApiUsage (provider="higgsfield")
- Fallos (generación, QA, upload) → WAITING_HUMAN con motivo (no DONE silencioso)
- Next.js: escribe en public/images/blog/, actualiza frontmatter MDX automáticamente
- WP: upload via POST /media proxy, asigna featured image si attach_to_post_id

**Corrección 1 — publishWpPlanAction NO publica blogs:**
- Reescrito: blogs se skipean (quedan como borrador en WP Admin)
- Decomposer agrega paso HUMAN final "Revisar y publicar borrador en WordPress"
- Solo aplica: SEO metas (POST /seo) y Elementor borradores (POST /elementor/apply)

**Corrección 2 — featured_media automático:**
- Tras upload a WP, si usage=featured_image y post_id existe → PUT /update con featured_image_id

**Corrección 3 — enforceModeRules por capacidad (no regex):**
- Nuevo campo `actionType` en candidatas (create_blog, update_meta, edit_page_widgets, etc.)
- `enforceModeRules` cruza actionType con /capabilities del plugin (cached 24h)
- Regex solo como fallback cuando proxy no responde (modeReason lo indica)
- Al actualizar plugin → tareas migran a AI automáticamente sin cambiar código
- `claude-analysis.ts`: gatherUnifiedContext ahora fetcha wpCapabilities para WP sites

**Archivos nuevos:**
- `src/worker/image-executor.ts` — core de generación de imágenes
- `src/worker/__tests__/image-executor.test.ts` — 10 tests

**Archivos modificados:**
- `wp-executor.ts`: routing action=image + brand colors de /kit
- `task-processor.ts`: image step detection Next.js, WAITING_HUMAN en fallos, imageCount tracking
- `task-decomposer.ts`: reglas de imagen en SYSTEM_PROMPT (blog-only, subject_type, max 2, paso HUMAN final en blogs)
- `wp-proxy-client.ts`: uploadWpMedia()
- `analysis-candidates.ts`: WpActionType + ACTION_TYPE_CAPABILITIES + enforceModeRules refactorizado
- `claude-analysis.ts`: actionType en prompt + wpCapabilities en gatherUnifiedContext
- `publish-wp-plan-action.ts`: eliminó publicación de blogs, solo metas + Elementor
- `catalogo-tareas.md`: documentación de imagen AI en WP y Next.js

**Deps:** sharp 0.35.5
**Env:** HIGGSFIELD_KEY_ID + HIGGSFIELD_KEY_SECRET en worker (Easypanel configurado)
**Tests:** 30/30 (10 image-executor + 7 analysis-candidates + 13 publish-wp-plan)
**Commit:** `a36750a`

**Pendiente:**
- Test end-to-end: crear tarea de blog con imagen en Quicsa (Next.js) y Navalsa (WordPress)
- Deploy plugin v1.6.0 en Navalsa (prerequisito para test Elementor)

---

### Sesión WP3 — 2026-10-17 ✅ COMPLETA (Plugin WP v1.6.0 — Elementor Pro escritura)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Plugin v1.6.0 con 7 endpoints Elementor Pro de escritura + TS integration completa. Tag `wp-plugin-v1.6.0`.

**Plugin PHP (`plugin/class-cerebro-wp-v160.php`):**
- `POST /elementor/duplicate` — crea borrador duplicando elementos Elementor (Document API, no `_elementor_data` directo)
- `PATCH /elementor/{draftId}/widgets` — actualiza widgets en borrador (texto, imagen, botón, heading, icon-box)
- `POST /elementor/{draftId}/apply` — aplica borrador a página original (crea revisión pre-apply con `wp_save_post_revision`)
- `POST /elementor/{draftId}/revert` — revierte a revisión pre-apply
- `POST /elementor/from-template/{templateId}` — crea página desde plantilla local (`elementor_library`)
- `POST /elementor/import` — importa página desde JSON externo
- `GET /kit` — colores y tipografías del kit activo de Elementor
- `GET /forms/submissions` — resumen de envíos de formularios Elementor Pro (solo nombres de campo, sin PII)
- Regla crítica: NUNCA `update_post_meta($id, '_elementor_data', ...)` — siempre `$document->save(['elements' => ...])` via Document API

**TypeScript:**
- `wp-proxy-client.ts`: 8 nuevas funciones (`duplicateWpElementorPage`, `updateWpElementorWidgets`, `applyWpElementorDraft`, `revertWpElementorPage`, `createWpDraftFromTemplate`, `importWpElementorPage`, `getWpKit`, `getWpFormsSubmissions`)
- `wp-staged-change.ts`: nuevo tipo `WpStagedElementorChange` + `isElementorChange` type guard
- `analysis-candidates.ts`: patrones v1.6.0 en `WP_PLUGIN_ACTION_PATTERNS` (landing/Elementor/heading/hero)
- `wp-executor.ts`: `executeWpElementor` — genera `WpWidgetUpdate[]` vía Claude, stagea sin aplicar directamente
- `publish-wp-plan-action.ts` reescrito: blogs se SKIPEAN (se publican manualmente desde WP Admin); SEO y Elementor se aplican. Removes `published` counter, adds `elementorApplied`. Fix: `tryResolvePageId` ignora slugs vacíos. Fix: doble-conteo de `skipped` en steps SEO no resueltos.

**Tests:** 13/13 en `publish-wp-plan-action.test.ts`. Mock TDZ fix: `vi.hoisted()` en lugar de `const` antes de `vi.mock`.

**Pendiente:**
- Deploy del plugin en Navalsa (subir `class-cerebro-wp-v160.php` al servidor)
- Test end-to-end: duplicate página servicios → cambiar H2 → preview → apply → revert
- Test creación landing desde plantilla (verificar si hay plantillas disponibles)

**Commit:** `c29fc1a` — tag `wp-plugin-v1.6.0`

---

### Sesión WP1 — 2026-10-13 ✅ COMPLETA (Plugin WP v1.5.0 — lectura Elementor)
**Participantes:** Jorge + Claude Code
**Resultado:** Plugin v1.5.0 con 4 endpoints nuevos de lectura. Tag wp-plugin-v1.5.0.

**Endpoints nuevos (solo lectura):**
- GET /capabilities: manifiesto versionado de todas las capacidades del plugin
- GET /pages: páginas con info Elementor y plantilla
- GET /elementor/{id}: árbol simplificado del documento Elementor con posición legible, textos, imágenes, enlaces. Detecta global widgets y plantillas insertadas.
- GET /templates: plantillas guardadas (elementor_library)

**Ajustes:**
- Proxy allowlist en cerebro-web actualizado con los 4 endpoints. 21 tests.
- Global widgets marcados con template_source (id, título, nota "editar en la plantilla original")
- Textos > 200 chars truncados con indicador de longitud total
- GET /seo/{id} funciona con páginas — fix del mensaje de error

**Pendiente:** Deploy de cerebro-web (keys rotadas 2026-10-13 ✅ — listo para deploy)

---

### Sesión S4a+S4c — 2026-10-11/12 ✅ COMPLETA (Terminal web)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Terminal web funcional en producción.

**Implementado:**
- TerminalSession model + migración
- Cola "terminal-sessions" separada de plan-task-execution (concurrency 1)
- terminal-handler.ts: handleTurn (Agent SDK con resume), handleSave (build+commit+push), handleClose (WIP commit)
- API endpoints: open, close, stream (SSE), send, save, preview
- TerminalPanel.tsx: mensajes en vivo, tool_use/tool_result visibles, diff preview antes de save
- Candado por plan: se adquiere en open, se mantiene toda la sesión con heartbeat, se libera en close
- Candado por repo: se mantiene toda la sesión (previene reset --hard entre turnos)
- Semáforo global de builds: un build a la vez en el VPS, BUILD_BUSY retriable
- Cierre por inactividad (60 min) y tiempo máximo (120 min) con WIP commit automático
- getRepoPlanDir: preserva working tree entre turnos (no reset --hard)
- Pasos HUMAN con prompt copiable para la terminal
- Resultado del paso AI como acordeón expandible en la card

**Prueba E2E verificada:**
- Turn 1: Edit → tool_use visible en stream
- Turn 2: Read → confirma edit preservado entre turnos
- Preview: diff_preview con stat + patches por archivo
- Save: commit pushed a plan branch, PR actualizado
- Costo acumulado en header

**Tests:** 242 pasando. Build limpio.

---

### Sesión S2e — 2026-10-10/11 ✅ COMPLETA (Worker rama por plan + ejecución por pasos)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Motor de ejecución reescrito. Prueba real en Quicsa.

**Implementado:**
- Rama por plan (plan/{slug}-{YYYY-MM}), reutilizada, nunca --force
- Merge default branch antes de cada tarea. Conflicto → WAITING_HUMAN
- Ejecución por pasos: AI (agente→build→guard→commit [task:id]→push), HUMAN (pausa)
- TaskRun por paso con costo y changedRoutes
- PR único por plan (createOrUpdatePlanPR)
- Anular tarea con git revert de commits [task:id]
- Guard a nivel plan: [COMPLETAR en rama → bloquea revisión
- Guard de integridad: cada commit [task:id] debe ser de tarea DONE
- ensureRepoPlanBranch: borra local stale si remote fue borrado
- Watchdog por TaskRun (no por tarea) + watchdog para jobs perdidos (RUNNING sin run)
- Graceful shutdown del worker
- Build retry ante errores de red (Google Fonts, ENOTFOUND)
- maxTurns por complejidad del decomposer (low=20, medium=40, high=60)
- Placeholder guard solo en tareas AI (no HYBRID)
- Anti-canibalización + servicios verificados en Análisis y decomposer
- Gate de memoria granular: CODE requiere spec/map/state, CONTENT además requiere catalog-schemas con sección
- Sync de Notion lee "Sitio web" para Site.url + normalización
- 8 sitios NEXTJS detectados (antes 3). Preflight v2 con install+build forzados.

**Prueba Quicsa (PR #6):**
- Interlinking: DONE, 4 commits, $1.05
- Floculantes: DONE, 1 commit, $0.32
- Landing análisis agua: VOIDED (servicio no ofrecido — regla servicios verificados aplicada)
- Costo total: $2.01 USD

---

### Sesión S3 — 2026-10-10/11 ✅ COMPLETA (Página Plan Mensual)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Página Plan Mensual con acciones completas.

**Implementado:**
- Ruta /clientes/[id]/plan-mensual con encabezado, barra de ejecución, costo, links PR+preview
- Acciones por tarea: Ejecutar, Marcar paso hecho, Anular (con git revert), Reintentar
- Acciones de plan: Pasar a revisión (guard [COMPLETAR + integridad), Merge (GitHub API)
- Estado IN_REVIEW con links PR+preview, botón Merge
- Estado PUBLISHED con fecha de merge
- Polling 15s cuando hay tareas RUNNING
- actionMergePlan: merge commit via GitHub API, verifica URLs producción, resultUrls
- Título sin truncar (wrap natural), paso HUMAN con instrucciones "Qué hacer:"
- Resultado del paso AI como acordeón expandible

---

### Sesión S2c — 2026-10-10 ✅ COMPLETA (Retiro del SeoAdvisor)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ SeoAdvisor retirado limpiamente. -1,551 líneas.

**Eliminado:**
- `src/lib/seo-advisor/` completo (advisor-processor.ts, validation.ts, tests) — 1,300+ líneas
- `seo-advisor-worker.ts` — worker de cola ai-analysis
- `NextStepsPanel.tsx` + `next-steps-actions.ts` — UI "Próximos pasos sugeridos"
- API `/api/internal/advisor/` (regenerate, regenerate-all, jobs)
- Scheduler `advisor:generate` (diario 7 AM)
- `SeoAdvisorJobData`, `"advisor:generate"` de types
- Modelo `NextStepPlan` + migración DROP TABLE

**Conservado (movido a `src/lib/seo-signals/`):**
- `signals.ts`, `preconditions.ts`, `types.ts` — usados por `claude-analysis.ts` para el Análisis unificado

**Compatibilidad:**
- `/api/internal/recommendations/` sigue respondiendo pero con `nextSteps: []` (Cerebro web compatible)
- `task:decompose` corre en `decompose-worker.ts` (cola propia `task-decompose`) — no depende del Advisor

**Tests:** 190 tests pasan (26 archivos). Build limpio.

---

### Sesión S2d-cierre — 2026-10-10 ✅ COMPLETA (Guard, watchdog auto, decompose-worker, preflight)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ S2d cerrada con todos los fixes solicitados.

**Implementado:**
- **placeholder-guard.ts:** guard `[COMPLETAR` — si el diff de una tarea contiene marcadores, la tarea no pasa a DONE. Muestra archivo:línea. 6 tests.
- **decompose-worker.ts:** worker dedicado para task:decompose (cola propia `task-decompose`). Ya no depende de insights-worker ni seo-advisor-worker. Evento `failed` marca tarea FAILED directamente.
- **watchdog-scheduler.ts:** job BullMQ repetible cada 5 min. Detecta PLANNING >10min (1 retry) y RUNNING >15min (FAILED + cierra TaskRuns).
- **task-decomposer.ts:** regla anti-invención en SYSTEM_PROMPT (prohibido inventar datos del cliente), max_tokens 8000.
- **site-platform.ts:** githubRepo como señal de MIGRACION (producción WP + repo = MIGRACION). Continental FS ahora MIGRACION.
- **import-site-repos.ts:** match por nombre (exact only, partial matches revertidos). 22 repos exact-match importados.
- **detect-site-platforms.ts:** 19 sitios SEO detectados. 3 NEXTJS, 2 MIGRACION, 8 WORDPRESS, 7 OTRO.
- **Preflight:** 8 tareas encoladas (Quicsa, Molino Azteca, Pon tu marca + 5 OTRO con framework=nextjs).
- **Quicsa tareas:** AEO retrigger (5 pasos HUMAN), PAC policloruro de aluminio (1 paso AI), Landing Chillers (2 AI + 2 HUMAN). Todas en READY.

**Candidatas Quicsa descompuestas:**
- AEO Auditoría: 5 pasos HUMAN (auditar FAQPage, E-E-A-T, consolidar)
- PAC (policloruro de aluminio): 1 paso AI (artículo MDX 2000-3000 palabras, sin datos inventados)
- Landing Chillers: 2 AI (MDX + page.tsx/componente) + 2 HUMAN (datos reales + fotos)
- Costo total descomposición: $0.113 USD

**Partial matches revertidos a null (4):** JAC Forklift→JAC, Hernan Vazquez→Hernan Vazquez Reumatólogo, Frio Aislantes Landing→Frio Aislantes, Yackie Travel→Yackie Travels.

**Ourense:** status=PAUSED, excluido por filtro de activos. Tiene repo pero no aparece en eligibles.

---

### Sesión S2d — 2026-10-07 ✅ COMPLETA ("Mandar al plan" + descomposición)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ UI de candidatas con selección + "Mandar al plan" + descomposición en pasos.

**Implementado:**
- Schema: TaskKind SETUP, fuente "ciclo-anterior" (migración add_setup_kind)
- plan-actions.ts: checkEligibility, actionSendToPlan (crea MonthlyPlan + PlanTasks + encola)
- Gate: activo+SEO+NEXTJS+repo (SETUP/HUMAN exentos)
- task-decomposer.ts: lee docs del repo via GitHub API, Claude genera PlanSteps (AI/HUMAN), Zod validation
- CandidatasPanel.tsx: checkboxes, mode badge, gate visible, "Mandar al plan", vista post-envío
- plan-eligibility.ts: canSendCandidate() compartido
- insights-worker.ts: procesa task:decompose en cola ai-analysis

**Prueba Quicsa:**
- 3 candidatas enviadas (GSC verificación, AEO auditoría, backlinks auditoría)
- 2/3 descompuestas: 4 pasos HUMAN cada una, con criterios de aceptación
- 1/3 (AEO) quedó en PLANNING — job posiblemente perdido, retriggear en próxima sesión
- Costo descomposición: $0.04 USD total

**Fixes durante la sesión:**
- useEffect para load inicial (SSR crash con startTransition)
- canSendCandidate movido a plan-eligibility.ts (no puede ser sync en "use server")
- Google Fonts error en build (transitorio, reintento exitoso)

**Pendientes:**
- Retriggear tarea AEO en PLANNING
- Limpiar tareas de prueba de Sesión 1b (8 tareas viejas en el plan de Quicsa)
- S2c: retiro del Advisor (NextStepPlan, seo-advisor/)
- S3: página Plan Mensual completa
- GSC de Quicsa: propiedad configurada como http://quicsa.com pero necesita https://www.quicsa.com

---

### Sesión S2b — 2026-10-07 ✅ COMPLETA (Análisis unificado con candidatas)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Análisis unificado genera diagnóstico + candidatas. Probado con Quicsa: 5 candidatas (4 CONTENT + 1 CODE), $0.10 USD.

**Implementado:**
- gatherUnifiedContext: collectSignals() + ContentPlan (auto-genera si falta) + VOIDED/FAILED del plan anterior + precondiciones + elegibilidad
- AnalysisCandidate: id UUID, kind, mode, modeReason, priority, effort, fuente, justificacion
- Validación Zod por item (una inválida no tumba el array)
- enforceModeRules: performance/bundle/CWV → HYBRID (nunca AI)
- Fecha inyectada en prompt; ciclo vencido marcado como antecedente
- Setup candidates para datos sospechosos (0 rankings, GSC N/D)
- Backward compatible: análisis viejos sin candidatas siguen funcionando

**Hallazgo:** sync de MonthlyCycle detenido desde julio/agosto 2026. Todos los ciclos ACTIVE, nunca cerrados. Cerebro web no expone endpoints de estrategia.

**Prueba Quicsa ($0.10, 1800in/6008out):**
- 5 candidatas: GSC verificación (CODE/HUMAN/setup), artículo PAC (CONTENT/AI), landing chillers (CONTENT/HYBRID), landing calderas (CONTENT/HYBRID), artículo PAC clúster (CONTENT/AI)
- Diagnóstico coherente con fecha octubre, ciclo julio como antecedente

---

### Sesión S2a — 2026-10-06 ✅ COMPLETA (Schema plan mensual + platform detection)
**Participantes:** Jorge + Claude Code

**Schema (migración `20261006050000_s2a_plan_mensual_platform`):**
- MonthlyPlan: estados PLANNING→ACTIVE→IN_REVIEW→PUBLISHED, cycleId?, analysisId?, branchName/prNumber/prUrl/previewUrl (plan-level), mergedAt/mergedById, completedAt
- PlanTask: lane→mode (AI|HYBRID|HUMAN), kind (CONTENT|CODE), priority, effort, sourceCandidateId, commitShas[], resultUrls[], voidReason, completedById/At. Estados PLANNING→READY→RUNNING→WAITING_HUMAN→DONE|FAILED|VOIDED
- PlanStep (nuevo): pasos por tarea con tipo AI|HUMAN, prompt, status, acceptanceCriteria
- TaskRun: stepId?, changedRoutes[]
- Site: platform (NEXTJS|WORDPRESS|MIGRACION|OTRO), platformDetectedAt

**Platform detection (`src/lib/site-platform.ts`):**
- Señales técnicas: __NEXT_DATA__, /_next/, /wp-content/, meta generator, /wp-json
- Combina con framework (Notion) para detectar MIGRACION
- Script `detect-site-platforms.ts` con --dry-run
- 12 tests: Next.js, WordPress, MIGRACION, texto que menciona WordPress sin ser WP, OTRO, fetch errors
- Gate de elegibilidad: isEligibleForExecution(), ineligibilityReason()

**Fix SKIP_ENV_VALIDATION:**
- `src/lib/redis-connection.ts`: lee REDIS_URL de process.env directo, sin importar env.ts
- Worker y queues.ts usan redis-connection.ts en vez de redis.ts
- base-worker.ts también migrado a redis-connection.ts
- Worker ya no necesita SKIP_ENV_VALIDATION

---

### Sesión 1b — 2026-10-05/06 ✅ COMPLETA (Prueba end-to-end del motor Plan Mensual)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Motor probado de punta a punta. Tarea real generó PR #4 con cambios de meta tags en 5 páginas de Quicsa.

**Prueba real (PR #4):**
- Tarea: "Auditoría meta tags: title y description"
- Resultado: 6 campos corregidos en 5 archivos (descriptions > 155 chars, titles > 60 chars)
- Costo: $0.79 USD | Tokens: 1,253 in / 23,392 out | Duración: 345s
- Build: ✅ pasó | PR: https://github.com/jorgeruiz/quicsa-web/pull/4

**Timing por fase (preflight Quicsa):**
- Clone: 668ms | Memory: 12ms | npm ci: 41.7s | Build: 40.5s | Total: 83s

**Fixes aplicados durante la prueba:**
1. `npm ci --include=dev`: NODE_ENV=production omitía devDeps (tailwindcss). Fix: `--include=dev`
2. LOCKFILE_OUT_OF_SYNC: detección explícita, sin fallback silencioso a npm install
3. canUseTool firma correcta: era `(input: {tool_name, input})`, real: `(toolName, input, options)`.
   El agente no podía escribir archivos con la firma vieja.
4. lockDuration 600s: BullMQ perdía lock default (30s) con tareas de 83s+
5. AGENT_TIMEOUT_MIN: subido de 10 a 15 en Easypanel (auditoría tardó 10:50 la primera vez)
6. .lockfile-hash movido a WORKSPACES_DIR/.meta/ (fuera del repo del cliente)
7. Resultado estructurado: JSON con summary/changedRoutes/noChangeReason
8. Git author configurable: GIT_AUTHOR_NAME/EMAIL via env (Vercel bloquea autores desconocidos)
9. Node 24: imagen actualizada de node:20-alpine a node:24-alpine (match Vercel)
10. PRs en quicsa-web: #1 lockfile sync (mergeado), #2 ssr client wrapper (mergeado)

**Servicio cerebro-seo-worker en Easypanel:**
- Imagen: node:24-alpine + git + Agent SDK musl
- Dockerfile: Dockerfile.worker
- Volumen: /workspaces (persistente)
- Env vars: GITHUB_PAT, DATABASE_URL, REDIS_URL, ANTHROPIC_API_KEY, WORKSPACES_DIR, AGENT_*, SKIP_ENV_VALIDATION, GIT_AUTHOR_*

**🟡 Deuda técnica:**
- SKIP_ENV_VALIDATION=1 en worker: el worker importa redis.ts que importa env.ts (web) con vars obligatorias (NEXTAUTH_SECRET, etc.) que el worker no tiene. Fix correcto: que redis.ts lea REDIS_URL de process.env directo, sin pasar por env.ts. O crear un redis-worker.ts separado.
- Token propio del worker: actualmente usa el PAT personal de jorgeruiz. Ideal: crear un GitHub App o un PAT dedicado con scope mínimo (solo repos de clientes, solo PRs y contenido).
- tsx instalado on-the-fly: `npx tsx` descarga tsx cada vez que el contenedor arranca. Fix: agregar tsx como dependencia en package.json o pre-instalar en Dockerfile.
- Preflight solo tiene 1 sitio (Quicsa): falta importar repos de los demás clientes SEO desde Constructor.

---

### Sesión E — 2026-10-03 ✅ COMPLETA (Motor Plan Mensual con Agent SDK)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Motor de ejecución completo. Schema, worker, scripts, tests, Dockerfile. Sin UI.

**Trabajo realizado:**

1. **Schema** (migración `20261003231100_plan_mensual_agent_sdk`):
   - Eliminado: PlanExecution, StepExecution, PlanExecutionStatus, StepExecutionStatus
   - Agregado a Site: githubRepo, vercelProjectId, defaultBranch
   - Nuevos modelos: MonthlyPlan, PlanTask (con lane AUTO/ASSISTED/MANUAL), TaskRun
   - 5 enums nuevos: MonthlyPlanStatus, TaskLane, PlanTaskStatus, TaskRunStatus, TaskRunKind

2. **Worker como servicio separado**:
   - `src/worker/plan-runner.ts` — entrypoint BullMQ, concurrency 1
   - `src/worker/task-processor.ts` — flujo completo: repo → memoria → agent → build → PR
   - `src/worker/repo-manager.ts` — clone/fetch, branch, commit, push, PR via GitHub API
   - `src/worker/memory-classifier.ts` — clasifica FULL/TEMPLATE/ABSENT
   - `src/worker/env.ts` — validación Zod separada para vars del worker
   - Cola `plan-task-execution` en queues.ts (NO consumida por init.ts)
   - Dockerfile.worker con git + Agent SDK binario musl

3. **Agent SDK** (`@anthropic-ai/claude-agent-sdk`):
   - `query()` con preset `claude_code`, append de system prompt
   - `settingSources: ["project"]` para cargar CLAUDE.md del repo del cliente
   - `permissionMode: "bypassPermissions"` para ejecución no interactiva
   - maxTurns, maxBudgetUsd, abortController (timeout configurable)
   - session_id y total_cost_usd del SDKResultSuccess

4. **Scripts**:
   - `scripts/import-site-repos.ts` — importa githubRepo desde JSON de Constructor (--dry-run)
   - `scripts/run-task.ts` — crea tarea, encola, polling hasta resultado

5. **Tests** (15 nuevos, todos pasando):
   - memory-classifier: isTemplatePlaceholder (real vs plantilla)
   - repo-manager: branchName, sanitizePat
   - task-processor: composePrompt, reglas de seguridad

**Archivos nuevos:** 10
**Dockerfile.worker:** imagen Alpine con git + Agent SDK musl binary

**Env vars nuevas para el servicio worker en Easypanel:**
- `GITHUB_PAT_CLIENT_REPOS` (requerido)
- `WORKSPACES_DIR` (requerido, volumen persistente)
- `AGENT_MAX_TURNS` (default: 30)
- `AGENT_TIMEOUT_MIN` (default: 10)
- `AGENT_MAX_BUDGET_USD` (default: 2.0)
- `ANTHROPIC_API_KEY` (requerido)
- `DATABASE_URL`, `REDIS_URL` (compartidos con web)

**Pasos para crear el servicio worker en Easypanel:**
1. Crear servicio "cerebro-seo-worker" en el mismo proyecto
2. Dockerfile: `Dockerfile.worker`
3. Crear volumen persistente → montar en `/workspaces`
4. Env vars: las listadas arriba
5. Comando de inicio: ya definido en Dockerfile (`npx tsx src/worker/plan-runner.ts`)

---

### Sesión D — 2026-10-03 ✅ COMPLETA (Limpieza: portapapeles + orquestador + constructor)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ 3 iniciativas eliminadas (portapapeles, orquestador, constructor directo). Codebase limpio para nuevo módulo Plan Mensual con Agent SDK.

**Trabajo realizado (3 commits):**

1. **Fase 1** (commit `8b6c928`) — Orquestador dead code:
   - Borrado: `orchestrator-actions.ts`, `CONTRACT_SEO_ORQUESTADOR.md`, `SPEC-orquestador-plan-mensual.md`, `/api/internal/debug-plans`
   - Limpiado: `decomposeAction()` + `Subtarea` de `claude-analysis.ts`, `ORQUESTADOR_URL` de `env.ts`

2. **Fase 2** (commit `3aef718`) — Portapapeles completo:
   - Borrado: `ClipboardContext.tsx`, `portapapeles/` (panel + page), 7 `*ClipboardButton.tsx`
   - Limpiado: imports clipboard de `ContentPlanPanel`, `AeoResearchPanel`, `ClientSidebar` (badge + link), `layout.tsx` (provider wrapper)
   - 10 borrados + 11 modificados = 999 líneas eliminadas

3. **Fase 3** (commit `952fc45`) — Constructor directo:
   - Borrado: `src/server/constructor/` (3 archivos), `claude-plan-mensual.ts`, `plan-execution-worker.ts`, `plan-mensual/` (3 archivos)
   - Limpiado: `queues.ts` (planExecutionQueue), `init.ts` (import worker), `next-steps-actions.ts` (actionApprovePlan, getLatestPlanExecution), `NextStepsPanel.tsx` (ExecutionStatusBar, botón Ejecutar), `page.tsx` (prop initialExecution), `analisis/actions.ts` (actionGeneratePlanMensual, actionSendTasksToPlan), `AnalysisPanel.tsx` (PlanMensualView, PlanTaskCard, tab), `CONSTRUCTOR_URL` + `CONSTRUCTOR_INTERNAL_SECRET` de `env.ts`
   - 8 borrados + 8 modificados = 2917 líneas eliminadas

**Archivos eliminados totales:** 26
**Líneas eliminadas totales:** ~4676

**NO tocado (pendiente decisión de Jorge):**
- `/api/internal/recommendations/[clientId]` — endpoint pull para consumidores externos
- `/api/internal/constructor/metrics` — Constructor lo consume para métricas GA4
- `/api/internal/constructor/clients/[notionId]/reports` — Constructor lo consume para reportes
- `PlanExecution`, `StepExecution` en schema.prisma — tablas vivas en BD, sin migración destructiva

**Env vars a retirar de Easypanel DESPUÉS del deploy:**
- `CONSTRUCTOR_URL`
- `CONSTRUCTOR_INTERNAL_SECRET`
- `ORQUESTADOR_URL` (si estaba configurada)

---

### Sesión C — 2026-09-30 ✅ COMPLETA (Ejecución directa a Constructor + Plan Mensual)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Orquestador eliminado, ejecución directa a Constructor, página Plan Mensual con progreso. 4 commits pushed.

**Trabajo realizado:**

1. **Ejecución directa a Constructor** (commit `9559f91`):
   - Modelo `PlanExecution` + `StepExecution` en schema.prisma con status por step
   - `constructor-client.ts` — cliente HTTP SSE con parser de eventos
   - Cola `plan-execution` + worker secuencial (concurrency 1, delay 10s)
   - Server action `actionApprovePlan` crea ejecución desde NextStepPlan válido
   - Botón "Ejecutar Plan" en NextStepsPanel con barra de estado
   - Eliminados TODOS los botones "Enviar al Orquestador" de 5 componentes
   - 19 tests para constructor-client mappers

2. **Ruteo inteligente a endpoints directos** (commit `00b0212`):
   - Blog/landing → endpoints directos ($0, 3-8s)
   - Schema/técnico/interlinking → agente SSE (~$0.05, 30-90s)
   - Setup/otro → HUMAN_TASK (skip Constructor)
   - Manejo de 409 needs_bootstrap
   - Delay escalonado: 5s directos, 10s agente
   - 36 tests

3. **Rename env var** (commit `3f703b9`):
   - `CONSTRUCTOR_BASE_URL` → `CONSTRUCTOR_URL` para alinear con Easypanel

4. **Página Plan Mensual** (commit `fd1ad06`):
   - `/clientes/[id]/plan-mensual` con progress bar (gradiente Click Society)
   - Filtro por mes para historial de ejecuciones
   - Detalle expandible por tarea: badges IA/HT, pasos, prompt, URLs
   - Botones "Completar" (HT) e "Ignorar" (failed) recalculan progreso
   - Polling cada 15s para ejecuciones activas
   - Worker genera pasos detallados + prompt para HT con Claude
   - Worker guarda resultUrl de Constructor
   - Schema: IGNORED status, resultUrl, detailedSteps, yearMonth, framework
   - Link "Plan Mensual" en sidebar grupo Estrategia

**Archivos nuevos:**
- `src/server/constructor/constructor-client.ts` (+ test)
- `src/server/jobs/workers/plan-execution-worker.ts`
- `src/app/(admin)/clientes/[id]/plan-mensual/` (page, panel, actions)
- `prisma/migrations/20260930000730_add_plan_execution/`
- `prisma/migrations/20260930064000_step_details_framework_ignored/`

**Archivos dead code (no borrados):**
- `src/app/(admin)/clientes/[id]/orchestrator-actions.ts` — ya no se importa en ningún lado

5. **Sync framework desde Notion** (commit `6bec0e2`):
   - Lee "Plataforma Blog" (select) de Notion → Site.framework
   - Mapeo: Next.js→nextjs, WordPress→wordpress, otro→custom, vacío→null
   - Se aplica en create y update del sync worker

6. **Guard framework + generación de contenido** (commit `39a73ad`):
   - actionApprovePlan verifica Site.framework=nextjs
   - content-generator.ts: Claude Sonnet genera blog (800-1500 palabras) y landing (400-800 palabras)
   - Contenido completo se envía a Constructor endpoints directos

7. **Clasificación IA/Híbrido/HT + filtros** (commit `ed95f6d`):
   - 3 tipos: IA (azul), Híbrido (púrpura), HT (naranja)
   - Filtros por tipo en Plan Mensual con conteo
   - Botón "Anular" en PENDING/FAILED/HUMAN_TASK
   - Recordatorio no bloqueante para híbridos
   - Botón "Capturar estrategia mensual" al 100% (placeholder)

8. **Análisis Plan Mensual** (commit `1fef012`):
   - Segundo modo en /analisis: "Plan Mensual" vs "Análisis General"
   - Claude genera 5-12 tareas clasificadas IA/Híbrido/HT
   - Selección individual o por tipo (Todas/IA/Híbrido/HT)
   - "Enviar N al Plan Mensual" → crea PlanExecution + redirige
   - claude-plan-mensual.ts con prompt especializado

**Pendientes para próxima sesión:**
- Integración "Capturar estrategia mensual" con Notion vía Cerebro (botón al 100%)
- Pruebas end-to-end con cliente Next.js real en producción
- Verificar que CONSTRUCTOR_URL y CONSTRUCTOR_INTERNAL_SECRET están correctos en Easypanel

---

### Sesión B — 2026-09-26 ✅ COMPLETA (Advisor v3 + plan mensual estable)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Advisor reescrito, plan mensual, 2 kinds nuevos, origin tag. Build limpio, tests verdes.

**Trabajo realizado:**

1. **System prompt reescrito** (`advisor-processor.ts`):
   - Árbol de decisión explícito para kinds (no defaultear a "meta")
   - Anti-patrones con ejemplos ✓/✗ (acción vs objetivo vs tarea interna)
   - Regla de descomposición: "3 blogs" → 3 items separados
   - Prohibición de steps internos (benchmark, tracking, configuración)
   - Max 7 steps (antes 5), max_tokens 2500 (antes 1500)

2. **Señales enriquecidas** (`signals.ts`):
   - Score breakdown completo: técnico + performance + contenido + AEO
   - Área más débil identificada automáticamente (< 70)
   - Páginas rotas y redirects del audit
   - Top 20 páginas del sitio por impresiones (referencia para targetUrl de gaps)

3. **Post-procesado mejorado** (`advisor-processor.ts`):
   - Regex patterns para filtrar steps internos (activar benchmark, configurar tracking, etc.)
   - Filtro de objetivos vagos sin targetUrl (escalar score, mejorar E-E-A-T)
   - kind "otro" siempre descartado (orquestador no lo ejecuta)
   - "tecnico" ya no requiere keywords

4. **2 kinds nuevos** (types, validation, processor, claude-analysis, contrato):
   - `contenido-optimizar` → reescribir body text, agregar FAQ, mejorar E-E-A-T
   - `interlinking` → enlaces internos entre páginas existentes

5. **Campo `origin`** (types, validation, prompt):
   - `"data"` = métrica lo dicta directamente
   - `"ai-insight"` = recomendación estratégica de Claude

6. **Plan mensual estable** (`advisor-processor.ts` + `recommendations/route.ts`):
   - `getOrCreateMonthlyPlan()` — lazy, genera 1 vez por mes
   - Max 6 steps accionables, sin setup, sin kind:"otro"
   - `triggeredBy: "monthly-plan"` como discriminador (sin migración)
   - `GET /recommendations/{id}?type=monthly` — idempotente dentro del mes

7. **Contrato v2** (`CONTRACT_SEO_ORQUESTADOR.md`):
   - Tabla kind → actionType completa
   - Documentación de `origin`
   - Tabla de responsabilidades Cerebro SEO vs Orquestador

8. **Spec para Orquestador** (`SPEC-orquestador-plan-mensual.md`):
   - 6 cambios necesarios en cerebro-web
   - Tabla de archivos a tocar
   - Flujo final esperado

**Archivos modificados:** 8 + 2 docs nuevos
**Costo de APIs:** $0 (sin ejecución de advisor en esta sesión)

---

### Sesión 35 — 2026-09-03 ✅ COMPLETA (AEO Readiness + Análisis Claude → Orquestador)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Módulo AEO Readiness + desglose de acciones para Orquestador. Build limpio, 26 tests AEO + tests existentes verdes.

**Trabajo realizado:**

1. **AEO Readiness en Site Audit** (commit `4877e92`, 10 archivos, 1199 líneas):
   - Schema: `aeoScore Int?` en `Audit` + migración `20260902120000_add_aeo_readiness`
   - `src/lib/aeo-readiness.ts`: tipos + scoring puro (`buildAeoReport`), pesos por check
   - `src/server/crawler/aeo-prober.ts`: 10 checks vía fetch al dominio del cliente ($0 costo)
   - `audit-processor.ts`: integra AEO en modo "complete", persiste score + issues con category "aeo"
   - UI: sección "Legibilidad para IA (AEO)" en audit page con score card y checks
   - `scripts/trigger-aeo-probe.ts`: CLI para debug sin escribir a BD
   - Tests: 3 archivos, 26 tests (scoring, prober con fetch mock, audit-processor integration)

2. **Análisis Claude → Orquestador con desglose** (commit `27cdb45` + fix `bba2ea2`, 3 archivos, 309 líneas):
   - `decomposeAction()` en `claude-analysis.ts`: Claude Sonnet descompone `accion` en sub-tareas con schema cerrado (kind enum 6 valores, targetUrl solo explícita, keywords solo explícitas)
   - `actionDecomposeAndSendToOrchestrator` en `orchestrator-actions.ts`: un POST por oportunidad con sub-tareas en payload, sourceId estable (`analysis:{id}:opp:{index}`)
   - Botón Orquestador en `OpportunityCard` de `AnalysisPanel.tsx` con feedback "N sub-tareas enviadas"
   - Fix: sourceId/oppType movidos dentro de payload, sourceUrl nunca null

**Diagnóstico read-only realizado:**
- Contrato real de `actionSendToOrchestrator` vs lo documentado
- Verificación de que `AnalysisOpportunity` no tiene id estable (generado como `analysis:{analysisId}:opp:{index}`)
- Audit completo de los 5 callers del Orquestador (campos, valores, inconsistencias)
- Verificación de que envíos al Orquestador son fire-and-forget sin persistencia
- Audit de `decomposeAction()`: prompt, schema, validación, límites

**Costo de APIs:** $0 (AEO Readiness sin APIs externas; decomposeAction no ejecutado aún).

---

### Sesión 42 — 2026-07-07 ✅ COMPLETA (Doble sidebar + colapso del main nav)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Navegación reorganizada. Build limpio.

**Cambios realizados:**
1. **Main Sidebar colapsable** (`Sidebar.tsx`): botón toggle collapse/expand. Colapsado muestra solo íconos con tooltips. Estado persistido en localStorage vía `useSidebarCollapse` hook. Transición suave con CSS transitions.
2. **ClientSidebar contextual** (`ClientSidebar.tsx`): sidebar secundario dentro de `clientes/[id]/layout.tsx`. Análisis Claude como item destacado. 4 grupos colapsables (Diagnóstico, Oportunidades, Estrategia, Config). Lock icon + tooltip para módulos sin servicio SEO. Footer con accesos rápidos a Configuración y Portapapeles (con badge de count).
3. **Mobile**: ClientSidebar colapsa a Sheet/drawer (breakpoint `lg`). FAB flotante abre el drawer.
4. **Portada limpia**: eliminado el grid de tarjetas de módulos de `clientes/[id]/page.tsx`. La portada queda: header + NextStepsPanel + GSC snapshot + gráfica + GA4 + Insights + operativa del mes.
5. **Infra**: instalados componentes shadcn `tooltip` y `sheet`. TooltipProvider agregado al root layout.

**Archivos creados:**
- `src/hooks/useSidebarCollapse.ts`
- `src/components/layout/ClientSidebar.tsx`
- `src/components/ui/tooltip.tsx` (shadcn)
- `src/components/ui/sheet.tsx` (shadcn)

**Archivos modificados:**
- `src/components/layout/Sidebar.tsx` — reescrito con collapse support
- `src/app/(admin)/clientes/[id]/layout.tsx` — monta ClientSidebar + pasa servicios
- `src/app/(admin)/clientes/[id]/page.tsx` — eliminado MODULES grid y imports no usados
- `src/app/layout.tsx` — agregado TooltipProvider

### Sesión 41 — 2026-06-22 ✅ COMPLETA (Fix sync clientes + limpieza duplicados)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Sync corregido. Commit `451d55f` desplegado. Pendiente: ejecutar cleanup-and-resync en producción.

**Problema:** La tabla Client tenía 160 registros basura (42 del seed original + 118 del sync). Duplicados por nombre con IDs distintos. Los clientes duplicados vacíos aparecían en la lista, causando confusión (parecía que se habían perdido insights/datos).

**Causa raíz:** El worker de sync (`cerebro-sync-worker.ts`) tenía 3 defectos:
1. Insert ciego sin upsert → duplicaba en cada corrida
2. No filtraba por estado de Notion → traía TODO (Cancelado, Proyecto, etc.)
3. No ocultaba clientes que salían del filtro

**Fix aplicado:**
1. `notion-direct.ts`: filtro lista blanca `Estado ∈ {Activo, En Pausa}` — Cancelado/Proyecto/Consultoría no pasan. Lista blanca, no negra (estados nuevos en Notion no se cuelan).
2. `cerebro-sync-worker.ts`: lee Notion directamente (no bridge Cerebro web). Upsert por `cerebroClientId`. Clientes que salen del filtro → `status: PAUSED` (ocultos, no borrados).
3. `seed-clients.ts`: actualizado con nuevo `getClientsFromNotion()` y mapeo de estado.
4. `scripts/cleanup-and-resync.ts`: script para vaciar duplicados y repoblar limpio (20+ tablas hijas borradas en orden de FK).
5. Tests: 4/4 pasan (nuevo test para "En Pausa").

**Regla de negocio documentada:** Campo "Estado" en Notion → solo lista blanca {Activo, En Pausa}. El resync actualiza name/domain/status/services pero NUNCA toca gscProperty, ga4Property, keywords ni competidores (configuración local de Cerebro SEO).

**Verificación pendiente en producción:**
- Ejecutar `npx tsx scripts/cleanup-and-resync.ts` en contenedor de la app
- Confirmar: `SELECT COUNT(*), COUNT(DISTINCT "cerebroClientId") FROM "Client"` → iguales, ~42
- Correr sync una segunda vez → count no cambia (upsert funciona)

**Diagnóstico adicional realizado esta sesión:**
- Endpoint `/api/internal/constructor/metrics` existe pero estaba sin commitear (untracked). No se commiteó en esta sesión — es trabajo separado para Constructor.
- Provider GA4 de Cerebro SEO es autónomo (conexión directa a Google APIs, OAuth propio, property IDs propios). No depende de Cerebro madre para métricas.
- Insights SÍ existen en la BD (1,566 registros). El "sin insights pendientes" era porque el usuario estaba viendo clientes duplicados vacíos, no los originales con datos.

**Costo de APIs:** $0 (sin llamadas a DataForSEO ni Claude).

---

### Sesión 40 — 2026-06-15 ✅ COMPLETA (Fix DATABASE_URL → BD real con 42 clientes)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ App en producción con los 42 clientes reales. Jorge y Felix con acceso verificado.

**Trabajo realizado:**

1. **Diagnóstico:** Jorge reportó que no veía clientes al entrar. Las tablas `Client` y `User` de `cerebro-seo-db` (la BD nueva de Sesión 39) estaban vacías.

2. **Root cause identificado:** El postgres `cerebro-db` tenía una database `cerebro_seo` con 42 clientes y 2 usuarios (Jorge ADMIN, Felix EDITOR) — era la BD real que la app usó antes. En Sesión 39 se apuntó erróneamente a un postgres nuevo vacío.

3. **Fix aplicado:** `DATABASE_URL` corregido de `apps_cerebro-seo-db:5432` → `apps_cerebro-db:5432/cerebro_seo`. Guardado y redeploy en Easypanel.

4. **Limpieza:** Servicio `cerebro-seo-db` (postgres vacío) eliminado de Easypanel. Documentación corregida.

5. **Verificado:** Jorge entra con Google OAuth y ve todos sus clientes con métricas.

**Arquitectura correcta de producción:**
- Postgres: servicio `cerebro-db` → database `cerebro_seo` (Cerebro SEO) + `cerebro_db` (Cerebro web)
- Redis: servicio `cerebro-seo-redis` (exclusivo Cerebro SEO)
- Host interno DB: `apps_cerebro-db:5432`

---

### Sesión 39 — 2026-06-15 ✅ COMPLETA (Primer deploy completo de producción)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ App en producción. Login page visible en `https://apps-cerebro-seo.6lk5jx.easypanel.host/`.

**Trabajo realizado:**

1. **Root cause del 502:** Variables de entorno vacías en Easypanel — el servicio `cerebro-seo` nunca tuvo env vars configuradas. `startup.mjs` lanzaba `Error: DATABASE_URL no definido` en un crash loop.

2. **Postgres elegido (error corregido en Sesión 40):** Se creó erróneamente un nuevo `cerebro-seo-db`, cuando la BD real siempre estuvo en `cerebro-db` (database `cerebro_seo`). Error corregido en Sesión 40.

3. **13 env vars configuradas en Easypanel** (panel Environment de `cerebro-seo`): DATABASE_URL (inicialmente mal apuntada a cerebro-seo-db), REDIS_URL, NEXTAUTH_URL (`https://seo.clicksociety.com.mx`), NEXTAUTH_SECRET, GOOGLE_CLIENT_ID/SECRET, DATAFORSEO_LOGIN/PASSWORD, ANTHROPIC_API_KEY, NOTION_API_KEY, CEREBRO_API_URL, SEO_INTERNAL_SECRET, GOOGLE_PAGESPEED_API_KEY.

4. **Deploy disparado:** Build exitoso del commit `6ef3d69` (portapapeles). `startup.mjs` corre `prisma migrate deploy` al arrancar.

5. **App respondiendo:** Login page de Cerebro SEO visible. Google OAuth visible. `NEXTAUTH_URL` corregido a `seo.clicksociety.com.mx`.

---

### Sesión 38 — 2026-06-14 ✅ COMPLETA (Portapapeles de estrategia por cliente)
**Participantes:** Jorge + Claude Code
**Commit:** `6ef3d69` — `feat: portapapeles de estrategia por cliente (selección de outputs para copiar a Cerebro)`
**Resultado:** ✅ Lint limpio. Build exitoso (319s). `/clientes/[id]/portapapeles` en artefacto. Push. Deploy en curso.

**Trabajo realizado:**

1. **`ClipboardContext.tsx`** (nuevo): React context `ClipboardProvider` / `useClipboard`. Estado: `ClipboardItem[]` con campos `id`, `type`, `label`, `payload`. Métodos: `toggleItem`, `removeItem`, `clear`, `hasItem`, `count`. `useEffect` para `beforeunload` cuando `items.length > 0`. Reset de items cuando cambia `clientId`.

2. **`clientes/[id]/layout.tsx`** (nuevo, server component): Monta `<ClipboardProvider key={params.id} clientId={params.id}>`. El `key` fuerza remount al cambiar de cliente → items se resetean. Persiste al navegar entre módulos del mismo cliente.

3. **`keyword-ideas/KeywordClipboardButton.tsx`** (nuevo, client component): Botón Plus/Check que llama `toggleItem` con payload `- {keyword} (vol: {vol}/mes, KD: {kd}, intención: {intent})`.

4. **`keyword-ideas/page.tsx`**: Nueva columna "Copiar" con `KeywordClipboardButton` en cada fila (visible para todos, no solo ADMIN).

5. **`aeo-research/AeoResearchPanel.tsx`**: Botón Plus/Check en header de `ClusterCard`. `stopPropagation` para no interferir con el toggle del acordeón. Payload: markdown con tema, preguntas y recomendación.

6. **`contenido/ContentPlanPanel.tsx`**: Botón Plus/Check en header de `IdeaCard`. Payload: título [tipo] — Prioridad + keywords + ángulo + razón.

7. **`portapapeles/page.tsx`** + **`PortapapelesPanel.tsx`**: Server page (prisma client name) + client panel. Items agrupados por tipo (Keywords/Temas AEO/Ideas de contenido). "Copiar todo a portapapeles" → `navigator.clipboard.writeText` con markdown agrupado. Feedback visual "Copiado" 2.5s. "Vaciar". Warning card estilo DS (border-left amarillo). Empty state con links a módulos. Vista previa del markdown.

8. **`clientes/[id]/page.tsx`**: Módulo "Portapapeles" en MODULES grid (ícono `ClipboardList`, color `text-ds-orange`, `requiresSeo: false`).

**Limitación documentada — Guard 4b (navegación interna):**
Next.js 14 App Router no expone `router.events` (existía en Pages Router). No hay forma nativa de interceptar navegación interna sin soluciones frágiles. Mitigación implementada: warning visible en página de portapapeles + beforeunload (4a). El usuario ve el conteo en el MODULES grid al estar en portada; el warning en la página recuerda el riesgo de pérdida.

**Costo de APIs:** $0.

---

### Sesión 37 — 2026-06-14 ✅ COMPLETA (Sección global /research — Análisis sin cliente)
**Participantes:** Jorge + Claude Code
**Commit:** `acec61e` — `feat: sección global /research — análisis de keywords y dominio sin cliente`
**Resultado:** ✅ Lint limpio (solo warning preexistente en ServiceToggle). Push. Deploy en curso.

**Trabajo realizado:**

1. **`src/lib/aeo-classify.ts`**: Agregada función `classifyAeoResearchEphemeral(questions, clientInfo, seeds)`. Misma llamada Claude Sonnet 4.6 que `classifyAeoResearchForClient` pero SIN `prisma.aeoResearch.create`. Loggea a `ApiUsage` con `clientId: undefined` (se persiste como null). Retorna `{ result: AeoResearchResult, cost: number }`.

2. **`src/app/(admin)/research/actions.ts`**:
   - `actionResearchKeywords({ seeds, country, language })`: ADMIN-only. `getKeywordIdeas` (100 ideas) + `getQuestionKeywords` (80) + `getSerpQuestions` por seed en paralelo. Dedup questions. `classifyAeoResearchEphemeral`. Retorna `KeywordResearchResult` (efímero).
   - `actionResearchDomain({ domain })`: ADMIN-only. `getDomainRankOverview`. Retorna `DomainResearchResult`.

3. **`src/app/(admin)/research/ResearchPanel.tsx`**: Client component completo:
   - Tabs "Por keyword" / "Por dominio" (border-b-2 border-primary para activo)
   - Helpers inline: `kdBadge`, `intentBadge`, `fmtVol`, `fmtCpc`
   - `KeywordTable`: tabla de ideas con vol/KD/CPC/intent (sin columna "Agregar")
   - `ClusterCard`: expand/collapse, badges AEO (azul/Mic) y GEO (amarillo/Cpu)
   - `KeywordResults`: KPI bar + resumen + clusters + tabla
   - `DomainResults`: 3 KPI cards (Domain Rank, Keywords orgánicas, Tráfico estimado)
   - `ResearchPanel`: form con `useTransition`, selectors país/idioma, seed input multi

4. **`src/app/(admin)/research/page.tsx`**: Server component (sin force-dynamic — no hay queries Prisma). Renderiza `ResearchPanel`.

5. **`src/components/layout/Sidebar.tsx`**: Import `FlaskConical`. Item "Research" (`href: "/research"`, `adminOnly: false`) entre Dashboard y Configuración.

**Decisión arquitectónica clave:** Sección global vs "cliente sentinel". Se eligió sección propia `/research` para evitar contaminar dashboard, BullMQ workers y sync flows que iteran por clientes.

**Costo de APIs:** $0 (sin llamadas a DataForSEO ni Claude en esta sesión).

**Próximos pasos sugeridos:**
- Capa B AEO/GEO: integrar Perplexity API para validar qué preguntas ya están respondidas por LLMs.
- Export de resultados de `/research` a PDF o CSV.
- Guardar research en "historial de research" (modelo `GlobalResearch` — decision pendiente si se necesita).

---

### Sesión 36 — 2026-06-14 ✅ COMPLETA (Módulo AEO Research — Capa A pilar AEO/GEO)
**Participantes:** Jorge + Claude Code
**Commit:** `1294d7b` — `feat: módulo AEO Research (capa A pilar AEO/GEO) — Answer the Public + clasificación AEO/GEO con Claude`
**Resultado:** ✅ Lint limpio. Push. Deploy en curso. Migración `add_aeo_research` se aplica en startup.

**Trabajo realizado:**

1. **`prisma/schema.prisma`**: Modelo `AeoResearch` (seeds[], clusters Json, questionCount, cost Decimal, inputTokens, outputTokens, triggeredBy). Relación `aeoResearches AeoResearch[]` en `Client`.

2. **Migración `20260614120000_add_aeo_research/migration.sql`**: `CREATE TABLE "AeoResearch"` con PK, FK a Client, índice `clientId + createdAt`. Se aplica vía `prisma migrate deploy` en `startup.mjs`.

3. **`src/server/providers/dataforseo.ts`**:
   - Tipo `QuestionKeyword` (keyword, volume, kd, cpc, intent, source: 'labs'|'serp_paa').
   - `title?: string` en `DfsSerpItem` para PAA items.
   - `getQuestionKeywords(seeds, options?, clientId?)`: llama `getKeywordIdeas` con límite ×3 y filtra con regex de palabras-pregunta en español. Cache dedicado `aeo:questions:{seeds-hash}` 7d.
   - `getSerpQuestions(keyword, country, language, clientId?)`: SERP live regular, extrae items con `type === "people_also_ask"`. Cache `aeo:paa:{keyword}:{country}` 7d.

4. **`src/lib/aeo-classify.ts`**: `classifyAeoResearchForClient(clientId, questions, seeds, triggeredBy?)`. Prompt que clasifica clusters como AEO (featured snippets/PAA/voz) o GEO (ChatGPT/Gemini/Perplexity). Guarda en `prisma.aeoResearch`. Logs a `ApiUsage`. Costo estimado $0.01–0.04.

5. **`src/app/(admin)/clientes/[id]/aeo-research/actions.ts`**: `actionGenerateAeoResearch` (ADMIN-only): obtiene priority keywords como seeds → `getQuestionKeywords` + `getSerpQuestions` en paralelo → dedup → `classifyAeoResearchForClient`. `getAeoResearchHistory` para historial.

6. **`src/app/(admin)/clientes/[id]/aeo-research/AeoResearchPanel.tsx`**: KPI bar (preguntas, clusters, AEO, GEO, AEO+GEO), cluster cards con expansión, badges AEO/GEO, generación via useTransition, historial, empty state.

7. **`src/app/(admin)/clientes/[id]/aeo-research/page.tsx`**: server, force-dynamic. Seeds desde priority keywords. Empty state si no hay seeds (link a `/keywords`).

8. **`src/app/(admin)/clientes/[id]/page.tsx`**: Módulo `AEO Research` en grid (ícono `Brain`, color `text-ds-yellow`, href `aeo-research`, requiresSeo true).

**Fix durante desarrollo:** Los métodos `getQuestionKeywords` y `getSerpQuestions` quedaron fuera del body de la clase `DataForSeoProvider` (el `}` de cierre estaba antes de los métodos). Detectado y corregido por `npm run lint` antes del commit.

**Costo de APIs:** $0 (lint + deploy — sin llamadas a DataForSEO ni Claude).

**Próximo push sugerido (Capa B):**
- Integrar Perplexity API para validar qué preguntas ya responde en respuestas generativas.
- o SearchGPT / Bing API para PAA real en tiempo real.
- Por ahora, AEO Research ya es funcional con datos de Google.

---

### Sesión 35 — 2026-06-14 ✅ COMPLETA (Headers Dark UI — Términos de búsqueda y Tráfico de páginas)
**Participantes:** Jorge + Claude Code
**Commit:** `f94bb80` — `fix: migrar headers de queries y traffic al design system Dark UI`
**Resultado:** ✅ Build limpio. Push. Deploy en curso.

**Trabajo realizado:**

1. **`terminos-busqueda/page.tsx`**:
   - Header viejo: `bg-white border-b border-gray-100 px-8 py-5`, título `text-gray-900`, breadcrumb `text-gray-400` con `ChevronLeft`.
   - Header nuevo: `p-8 space-y-8`, título `font-display font-extrabold`, ícono `Search` (`text-ds-blue`), breadcrumb `buttonVariants outline-mono + ArrowLeft`, subtítulo `font-mono text-muted-foreground`.
   - Empty state: `bg-white border-gray-100 shadow-sm` → `bg-card border-border`.

2. **`trafico-paginas/page.tsx`**:
   - Mismo patrón. Ícono `BarChart2` (`text-ds-green`).
   - Aplicado en **dos retornos**: early return (sin GSC/GA4) y main return.
   - Estado vacío con Google Analytics: `text-gray-300/500/400` → `text-muted-foreground/30` y `text-muted-foreground`.

**Deuda visual resuelta:** Headers blancos en módulos de Fase 2 eran los últimos remanentes del estilo pre-Dark UI.

**Costo de APIs:** $0.

---

### Sesión 34b — 2026-06-14 ✅ COMPLETA (Fix OOM build producción)
**Participantes:** Jorge + Claude Code
**Commits:** `4899278` (cpus:1 + heap 1800), `ff736e4` (heap → 4096)
**Resultado:** ✅ Build exitoso en producción. `✓ Compiled successfully`. Ruta `/clientes/[id]/contenido` confirmada en artefacto `.next`. Deploy completo: 308s sin SIGABRT.

**Diagnóstico:**
- El build de Sesión 34 (commit `c82b0d6`) falló con `FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory` → SIGABRT (heap 2046/2048MB).
- Root cause: la app creció a ~30 rutas dinámicas. Next.js lanza múltiples workers de compilación en paralelo, cada uno con su propio heap. Con `--max-old-space-size=2048` y 2GB ya usados por otros contenedores, el total supera los 3.8GB de RAM del servidor.
- El VPS tiene 4GB de swap en `/swapfile` (configurado Sesión 18) — disponible pero no explotado con el límite de 2048.

**Fixes aplicados:**
1. `next.config.mjs`: `experimental.cpus: 1` → un solo worker de compilación en vez de N paralelos.
2. `Dockerfile`: `--max-old-space-size=2048` → `4096` → con cpus:1 y swap disponible, el build completa sin OOM.

**Verificación:**
- Build local: `✓ Compiled successfully`, `/clientes/[id]/contenido 4.64 kB 114 kB`.
- Deploy Easypanel `ff736e4`: duración 8 min (histórico), `### Success ###`, ruta en artefacto confirmada.
- Migración `add_content_plan` aplicada vía `startup.mjs` → tabla `ContentPlan` disponible.

**Lección (3ª ocurrencia de OOM en build):**
- 1ª vez: Sesión 12 — swap no existía, heap 4096 OOMeaba. Fix: bajar a 2048.
- 2ª vez (silenciosa): errores TypeScript en `settings/page.tsx` causaban build fallido antes del OOM. Fix: TypeScript corregido.
- 3ª vez: Sesión 34b — la app creció suficiente para que 2048 ya no alcance incluso con cpus:1 sin swap. Fix: subir a 4096 + swap. **Regla**: si el build vuelve a OOMear con la app creciendo, primero verificar swap en VPS, luego considerar aumentar instancia.

**Costo de APIs:** $0.

---

### Sesión 34 — 2026-06-13 ✅ COMPLETA (Módulo Plan de Contenido)
**Participantes:** Jorge + Claude Code
**Commit:** `c82b0d6` — `feat: módulo plan de contenido on-demand con Claude Sonnet 4.6`
**Resultado:** ✅ Build limpio. Push a main. Deploy en Easypanel vía auto-deploy. Migración `add_content_plan` lista para aplicarse en producción vía `startup.mjs`.

**Trabajo realizado:**

1. **`src/lib/claude-content-plan.ts`** (nuevo):
   - Función `generateContentPlan(clientId)` — Claude Sonnet 4.6 con prompt caching.
   - Recopila contexto: keywords actuales (rankings + gaps), oportunidades GSC 28d, competidores, ciclo activo (foco + objetivos).
   - System prompt: estratega de contenido SEO senior de Click Society. Retorna JSON estructurado validado con Zod.
   - `ContentPlanResult`: `resumen` (string), `ideas[]` (5–10, tipo ContentIdea), `notaEstrategica`.
   - `ContentIdea`: `titulo`, `tipo` (blog/landing/pilar/soporte), `keywords[]`, `angulo`, `prioridad` (alta/media/baja), `razon`, `urlSugerida?`.
   - Costo estimado: ~$0.01–0.03 USD por plan. Loguea en `ApiUsage`.

2. **`prisma/migrations/20260606060849_add_content_plan/migration.sql`** (nueva):
   - Tabla `ContentPlan`: `id`, `clientId` (FK → Client), `month` (YYYY-MM), `ideas` (JSONB), `model`, `inputTokens`, `outputTokens`, `cost`, `triggeredBy`, `createdAt`.
   - Índice en `(clientId, createdAt)`.

3. **`src/app/(admin)/clientes/[id]/contenido/`** (nueva carpeta):
   - `page.tsx`: server, `force-dynamic`. Fetch del cliente + historial de planes. Muestra `ContentPlanPanel`.
   - `actions.ts`: `actionGenerateContentPlan(clientId)` — server action ADMIN only, llama `generateContentPlan()`, guarda en BD. `getContentPlanHistory(clientId)` — fetcha últimos 10 planes.
   - `ContentPlanPanel.tsx`: client component. Botón "Generar plan" con `useTransition`. Vista expandible por idea (acordeón). Badges de tipo y prioridad con DS tokens. Historial de planes pasados seleccionable.

4. **`src/app/(admin)/clientes/[id]/page.tsx`** modificado:
   - Módulo "Plan de Contenido" activado en el grid de módulos. Ícono `Lightbulb`, href `contenido`, color `text-ds-orange`. Reemplaza placeholder anterior.

**Fixes de build detectados y corregidos (no regresiones — bugs latentes en archivos pre-existentes):**
- `settings/page.tsx`: `as unknown as QueueCounts` (TypeScript strict), `createdAt` → `date` en `ApiUsage.groupBy` (campo real es `date`), `Number(Decimal)` en suma de costos.
- `claude-content-plan.ts`: campo `clientPosition` inexistente en `CompetitorKeywordGap` schema → eliminado. Nullables en `impressions` y `ctr` de `PageMetric` → guards `?? 0`. Cast `Prisma.InputJsonValue` para campo `ideas Json`.
- `actions.ts`: protección elevada de auth-only → ADMIN-only (`session.user.role !== "ADMIN"`), igual que `reporte/actions.ts`.

**Costo de APIs:** ~$0.01–0.03 por ejecución de plan (Claude Sonnet 4.6). Sin costo en esta sesión hasta que se use en producción.

---

### Sesión 33 — 2026-06-05 ✅ Dark UI sweep completo
**Participantes:** Jorge + Claude Code
**Commit:** `82dbf48`
**Resultado:** ✅ Dark UI sweep de los 3 componentes client-side de tabla que faltaban. Build limpio. Push.

**Trabajo realizado:**

1. **`KeywordsTable.tsx`** (reescrito en Sesión 33 previa a compactación):
   - `PositionBadge`: top3=`bg-primary/10 text-ds-green border-ds-gd`, top10=`bg-ds-blue/10 text-ds-blue`, top30=`bg-primary/10 text-primary`, out=`bg-muted text-muted-foreground`
   - `DeltaBadge`: positivo=`text-ds-green`, negativo=`text-destructive`, cero=`text-muted-foreground/50`
   - Filtros: `bg-primary/15 text-primary` (activo) vs `bg-muted text-muted-foreground` (inactivo)
   - Tabla: `bg-card border-border`, filas `hover:bg-muted/30`
   - Sort icons: `text-primary` / `text-muted-foreground/30`

2. **`GscQueriesTable.tsx`** (reescrito):
   - Toggle rango: `bg-muted` → `bg-card text-foreground` (activo) vs `text-muted-foreground` (inactivo)
   - Selects: `border-border bg-card text-foreground focus:ring-primary`
   - Tabla: `bg-card border-border`, skeleton `bg-muted`, filas `hover:bg-muted/30`
   - Sort icons: `text-primary` / `text-muted-foreground/30`, contador `font-mono`

3. **`PagesTrafficTable.tsx`** (reescrito):
   - Mismo patrón que GscQueriesTable
   - Badge GA4: `bg-primary/10 text-primary border-primary/30`
   - Badge GSC: `bg-ds-blue/10 text-ds-blue border-ds-blue/40`
   - Valores null: `text-muted-foreground/30`

**Estado del Dark UI sweep:** COMPLETO. Todos los módulos usan tokens del design system.

**Costo de APIs:** $0.

---

### Sesión 32 — 2026-06-04 ✅ COMPLETA (Página /settings)
**Participantes:** Jorge + Claude Code
**Commit:** `983a15b`
**Resultado:** ✅ Página `/settings` operativa. Solo ADMIN (404 para EDITORs). Push + deploy.

**Trabajo realizado:**

`src/app/(admin)/settings/page.tsx` (nuevo) — servidor, `force-dynamic`, ADMIN-only:

1. **Estado del sistema** — ping a PostgreSQL (`prisma.$queryRaw\`SELECT 1\``) y Redis (`redis.ping()`). Contadores: total clientes activos + clientes con SEO.

2. **Colas BullMQ** — `getJobCounts()` en las 3 colas (dataCollectionQueue, aiAnalysisQueue, syncQueue). Muestra: en cola (waiting+delayed), activos, fallidos, completados. Resaltado rojo si hay fallidos. Todo en try/catch — si BullMQ no responde, las tarjetas muestran "Sin datos" sin romper el render.

3. **Workers — últimas ejecuciones** — Consulta los últimos 300 JobLog, agrupa client-side por `jobName` (primer resultado = más reciente). Tabla con los 12 tipos de worker: label legible, schedule, estado (OK/Error/Sin datos), tiempo relativo del último run, error truncado si falló, número de intentos.

4. **Costos del mes** — `prisma.apiUsage.groupBy` por provider desde el 1ro del mes actual. Tabla con proveedor, requests, costo USD. Barra de proporción visual. Total al header de sección.

5. **Acceso ADMIN** — muestra los emails en `ADMIN_EMAILS` como badges. Nota de dónde configurarlo en Easypanel.

**Deuda identificada:** `/settings` está en el sidebar pero el sidebar no tiene link activo hacia ella (solo muestra el ícono). Funciona al navegar directamente. No se corrigió en esta sesión.

**Costo de APIs:** $0.

---

### Sesión 31 — 2026-06-03 ✅ COMPLETA (Mejoras UX transversales)
**Participantes:** Jorge + Claude Code
**Commits:** `84598f9`, `e661330`, `4158d60`, `5fac3d1`
**Resultado:** ✅ 4 módulos mejorados. Build limpio. Push + deploy en todos los commits.

**Trabajo realizado:**

1. **Sparkline de tendencia en keywords** (`KeywordsTable.tsx`):
   - Componente `MiniSparkline` — SVG inline 60×24px, sin Recharts (demasiado pesado para celda de tabla).
   - Y-axis invertido: posición 1 = arriba, posición 100 = abajo.
   - Color dinámico: verde si mejoró, rojo si empeoró, gris si sin cambio.
   - Columna "Tendencia" entre Posición y 7d en la tabla. No afecta sort ni filtros.

2. **Export CSV de keywords** (`KeywordsTable.tsx`):
   - Botón "CSV" en toolbar, junto al contador.
   - Exporta los datos ya filtrados y ordenados (respeta el estado actual de filtros).
   - Columnas: Keyword, Tipo, País, Posición, 7d, 30d, URL rankeando, Actualizado.
   - BOM UTF-8 para Excel en español. Nombre: `keywords-YYYY-MM-DD.csv`.

3. **Mejoras módulo Insights**:
   - `InsightCards.tsx`: sort por severidad (critical > high > medium > low) antes de renderizar. Link "Ver historial completo" al pie.
   - `insights/[insightId]/page.tsx`: Dark UI completo — `bg-card`, `border-border`, DS tokens de color. Breadcrumb con link al listado. URLs afectadas como links externos. Botones con `buttonVariants`.
   - `insights/page.tsx` (nuevo): página de historial con 3 tabs — Activos / Resueltos / Ignorados. Contadores por tab. Lista densa con ícono por tipo, badge de severidad, descripción truncada, acción sugerida, fecha.

4. **Historial de audits** (`audit/page.tsx`, `audit/AuditScoreChart.tsx`):
   - Fetcha los últimos 24 audits (no solo el más reciente).
   - `AuditScoreChart.tsx` (nuevo): Recharts LineChart con Overall, Técnico, Performance, Contenido. Aparece cuando hay 2+ audits completados.
   - Selector de audits: fila de botones con fecha, tipo, score overall. Navegación via `?auditId=xxx`.
   - Issues se cargan solo para el audit seleccionado (query separada — no penaliza historial grande).
   - Dark UI completo: `bg-card`, `border-border`, severity usa `text-destructive/text-ds-orange/text-ds-yellow/text-ds-blue`.

**Fixes previos (también esta sesión, sesiones previas resumidas):**
- Fix Félix: `session` callback en `auth.ts` re-evalúa `ADMIN_EMAILS` en cada `getServerSession()` — sin requerir re-login. Root cause: `jwt` callback solo corre en sign-in/refresh.
- Búsqueda de clientes: `ClientGrid.tsx` con input en tiempo real, sort inteligente, zero state.
- Dashboard global `/dashboard`: 9 queries paralelas, KPIs, alertas críticas agrupadas por cliente, actividad 7d, estado de ciclos.

**Costo de APIs:** $0 (todo client-side o BD local, sin llamadas a DataForSEO/Claude/GSC).

---

### Sesión 30 — 2026-06-02 ✅ COMPLETA (Reporte PDF exportable)
**Participantes:** Jorge + Claude Code
**Commit:** `3106e9e` — `feat: Reporte PDF exportable — @react-pdf/renderer, ruta /reporte/pdf, botón descarga (Sesión 30)`
**Resultado:** ✅ PDF generado server-side. Botón "PDF" en ReportPanel. Build limpio. Push + deploy.

**Trabajo realizado:**
- `npm install @react-pdf/renderer` (v4.5.1) — librería de PDF puro en JS, sin Puppeteer/Chrome.
- `reporte/ReportPdf.tsx` (nuevo): documento PDF con react-pdf primitives (Document, Page, Text, View, StyleSheet). Layout A4 con:
  - Header: nombre cliente, dominio, período en box gris.
  - Sección "Rankings": KPI cards (total, mejoraron [verde], cayeron [rojo], sin cambio) + tablas top mejoras/caídas en 2 columnas.
  - Sección "Otras métricas": backlinks totales/dominios, mención Claude, tareas completadas (condicionales).
  - Sección "Balance del mes": 2 columnas (Logros verde / Desafíos amarillo) con bullets.
  - Sección "Oportunidades": cards con badge de impacto coloreado.
  - Sección "Plan del próximo mes": lista numerada con badges azules.
  - Sección "Conclusión estratégica".
  - Footer fijo con "Click Society · Cerebro SEO · fecha" + numeración de páginas.
- `reporte/pdf/route.ts` (nuevo): `GET /clientes/[id]/reporte/pdf?mes=YYYY-MM`. Auth check. Fetch del MonthlyReport de BD. `renderToBuffer(element as ReactElement<DocumentProps>)`. Convierte `Buffer → Uint8Array`. Response con headers `application/pdf` + `Content-Disposition: attachment`.
- `ReportPanel.tsx`: importado `Download` de lucide-react. `pdfUrl` calculado en el componente. Botón `<a href={pdfUrl} download>` visible cuando hay `record`, junto al botón de generar.

**Fixes de build:**
- `Font` importado sin usar → removido de imports.
- `renderToBuffer` requiere `ReactElement<DocumentProps>` → cast explícito.
- `Buffer` no asignable a `BodyInit` de `NextResponse` → convertido a `new Uint8Array(buffer)`.

**Decisiones técnicas:**
- `@react-pdf/renderer` sobre Puppeteer: sin dependencias pesadas, sin Chrome, funciona en Vercel/Easypanel sin config extra.
- PDF se genera on-demand (cada click en "PDF") — no se almacena en disco. Si el reporte es pesado en el futuro, considerar caché con `reportPdfUrl` en BD.
- La ruta es pública para cualquier usuario autenticado (ADMIN y EDITOR) — PDFs no contienen información que no puedan ver en la UI.

**Costo de APIs:** $0.

---

### Sesión 29 — 2026-06-02 ✅ COMPLETA (CycleCloseAgent)
**Participantes:** Jorge + Claude Code
**Commit:** `9c559b4` — `feat: CycleCloseAgent — cierre de ciclo con validación de hipótesis (Sesión 29)`
**Resultado:** ✅ Cierre de ciclo operativo. Botón ADMIN en portada. Build limpio. Push + deploy.

**Trabajo realizado:**
- `src/lib/cycle-close.ts` (nuevo): función `closeCycle(clientId)`. Transacción atómica Prisma:
  1. Busca ciclo más reciente en estado ACTIVE o CLOSING.
  2. Tareas PENDING/IN_PROGRESS → BLOCKED.
  3. Hipótesis PENDING: si su tarea asociada quedó DONE → VALIDATED (con nota automática). Si no → PARTIAL (requiere revisión manual).
  4. Ciclo → CLOSED + closedAt = now.
  - Retorna: `CycleCloseResult` (cycleId, yearMonth, tasksBlocked, hypothesesValidated, hypothesesPartial, closedAt).
- `src/app/(admin)/clientes/[id]/cycle-close-actions.ts` (nuevo): `actionCloseCycle(clientId)` — server action ADMIN only. Devuelve `{ ok: true, result }` o `{ ok: false, error }`. `revalidatePath` al terminar.
- `src/app/(admin)/clientes/[id]/CycleCloseButton.tsx` (nuevo): client component con 3 estados:
  1. Botón "Cerrar ciclo" (outline-mono discreto).
  2. Confirm inline: "¿Cerrar ciclo YYYY-MM? No se puede deshacer." + botones Confirmar/Cancelar.
  3. Toast resultado (verde ✓ con stats / rojo × con error). `useTransition` + `router.refresh()`.
- `clientes/[id]/page.tsx`: `CycleCloseButton` importado. Inline header de la sección Operativa (reemplaza `<SectionHeader>` por `<div>` equivalente para alojar el botón a la derecha). Visible solo para ADMIN cuando cycle.status = ACTIVE o CLOSING.

**Decisiones técnicas:**
- Validación de hipótesis algorítmica simple: tarea completada → VALIDATED, resto → PARTIAL. No requiere llamada a Claude ni a APIs externas.
- Sin nueva migración: todos los campos necesarios ya existían (Hypothesis.validation, validatedAt, validationNotes; MonthlyCycle.status, closedAt; Task.status).
- El botón es discreto (outline-mono, tamaño pequeño) — no interfiere visualmente con el header. Solo visible para ADMIN con ciclo activo → 0 surface área para usuarios EDITOR.

**Costo de APIs:** $0.

---

### Sesión 28 — 2026-06-02 ✅ COMPLETA (Módulo Eventos/Timeline)
**Participantes:** Jorge + Claude Code
**Commit:** `64389f5` — `feat: módulo Eventos/Timeline — timeline unificada 7 fuentes, agrupada por mes (Sesión 28)`
**Resultado:** ✅ Timeline operativa. 7 fuentes de datos en una vista cronológica. Build limpio. Push + deploy.

**Trabajo realizado:**
- `src/app/(admin)/clientes/[id]/timeline/page.tsx` (nuevo): server page `force-dynamic`. Fetch paralelo últimos 90 días de 7 fuentes: KeywordRanking (|delta|≥3), Task (status DONE + completedAt), Audit (date), BacklinkSnapshot (capturedAt), Insight (generatedAt), MonthlyReport (createdAt), ClientAnalysis (createdAt).
  - Tipos: `TimelineEvent` (id, kind, date, title, detail, badge?, badgeColor?).
  - `KIND_META`: mapea cada kind a icon + color + bg + border del DS.
  - `EventCard`: icono circular, línea vertical (oculta en último), fecha relativa + fecha absoluta, badge opcional.
  - `groupByMonth`: agrupa eventos en `Map<string, TimelineEvent[]>` por clave "mes año" en español.
  - Leyenda de tipos de evento. Zero state si 0 eventos en 90 días.
- `clientes/[id]/page.tsx`: módulo Eventos activado (`active: true`, href: `"timeline"`, icon `Clock`, color `text-ds-orange`). Reemplazó entrada anterior inactiva (href: `"eventos"`).

**Fixes de build:**
- `prisma.task` (no `prisma.monthlyCycleTask` — el modelo se llama `Task`).
- Campo `date` en Audit (no `createdAt`).
- Campos `scoreOverall` y `pagesCrawled` en Audit (no `score` e `issueCount`).
- `completedAt` en Task (no `updatedAt`), con guard `if (!t.completedAt) continue`.

**Decisiones técnicas:**
- Ventana de 90 días: cubre ciclo actual + parte del anterior. Configurable en futuro.
- Delta negativo en ranking = subió posiciones (pos 5 → pos 2 = delta -3 = mejora).
- No se requieren nuevas APIs ni modelos de BD — todo viene de tablas existentes.

**Costo de APIs:** $0.

---

### Sesión 27 — 2026-06-02 ✅ COMPLETA (Módulo Keyword Ideas)
**Participantes:** Jorge + Claude Code
**Commit:** (parte del mismo push post-sesión 26 con sesión 27+28)
**Resultado:** ✅ Módulo Keyword Ideas operativo. DataForSEO Labs + AddKeywordButton. Build limpio.

**Trabajo realizado:**
- `src/server/providers/dataforseo.ts`: interfaz `KeywordIdea` exportada + método `getKeywordIdeas(seeds, options?, clientId?)`. Endpoint `/dataforseo_labs/google/keyword_suggestions/live`. Hasta 5 seeds en tasks paralelas. Caché Redis 7 días. Deduplica por keyword, ordena por volumen desc.
- `src/app/(admin)/clientes/[id]/keyword-ideas/page.tsx` (nuevo): server page. Seeds = keywords prioritarias (máx 5). Empty state si no hay seeds. KPI cards (total, con volumen, KD≤30, alto volumen). Tabla: keyword, vol/mes, KD badge (verde/amarillo/rojo), CPC, intención, botón agregar. Marca "ya existe" (opacity-50) vs términos ya en BD. Máximo 200 resultados visibles.
- `src/app/(admin)/clientes/[id]/keyword-ideas/AddKeywordButton.tsx` (nuevo): client component. `useTransition` + estado `added`. Llama `actionCreateKeyword({clientId, term, isPriority: false, country: "MX", language: "es"})`. Estados: Plus → Loader2 (pending) → Check (added).
- `clientes/[id]/page.tsx`: módulo Keyword Ideas activado (`active: true`, icon `Lightbulb`, color `text-ds-yellow`).

**Fix:** `actionCreateKeyword` recibe objeto único, no argumentos separados — corregida la llamada en AddKeywordButton.

**Costo de APIs:** ~$0.025/req DataForSEO, cacheable 7 días → costo real ≈$0 en sesiones subsiguientes.

---

### Sesión 26 — 2026-06-02 ✅ COMPLETA (Módulo Reporte Mensual)
**Participantes:** Jorge + Claude Code
**Commit:** `275c8c8` — `feat: módulo Reporte Mensual — generación automática con Claude Sonnet 4.6 (Sesión 26)`
**Resultado:** ✅ Módulo Reporte Mensual operativo. Schema + migración. Librería de contexto + Claude. Vista completa. Build limpio. Push + deploy.

**Trabajo realizado:**
- `prisma/schema.prisma`: modelo `MonthlyReport` (id, clientId, yearMonth, content Text, model, tokens, cost, triggeredBy, createdAt). Índice `[clientId, yearMonth]`. Relación inversa `monthlyReports` en `Client`.
- `prisma/migrations/20260602120000_add_monthly_report/migration.sql`: migración manual creada y registrada con `prisma migrate resolve --applied`.
- `src/lib/monthly-report.ts` (nuevo):
  - `gatherReportContext(clientId, yearMonth)`: agrega datos del período desde BD — ciclo+tareas+hipótesis, keywords+rankings (mes actual vs anterior), backlinks snapshots (actual + anterior para comparar), AI search del mes, insights activos, rankings con mayor movimiento.
  - Calcula métricas de código: keywords que mejoraron/cayeron/sin cambio, top mejoras y caídas, delta backlinks vs mes anterior, tasa AI search.
  - `generateMonthlyReport(clientId, yearMonth, triggeredBy?)`: llama Claude Sonnet 4.6, max_tokens 2500. Persiste a `MonthlyReport`. Log a `ApiUsage`.
  - Tipos: `MonthlyReportResult` (periodo, resumenEjecutivo, logros[], desafios[], metricas, oportunidades[], planProximoMes[], conclusionEjecutiva), `ReportMetricas`.
- `reporte/actions.ts`: `actionGenerateMonthlyReport` (ADMIN only), `getReportHistory`, `getLatestReport`.
- `reporte/ReportPanel.tsx`: client component. Botón trigger + spinner. Loading skeleton. Secciones: resumen ejecutivo, logros/desafíos (grid 2col), métricas keywords (KPI + top mejoras/caídas), otras métricas (backlinks/AI search/ciclo), oportunidades, plan próximo mes, conclusión. Zero state. Historial de reportes.
- `reporte/page.tsx`: server page. Selector de mes por query param `?mes=YYYY-MM`. Default = mes actual. Pasa initialRecord hidratado al panel.
- `clientes/[id]/page.tsx`: módulo Reporte Mensual activado (`active: true`, icon `FileText`, color `text-ds-blue`).

**Fixes de build:**
- `"Generar reporte"` con comillas regulares dentro de JSX string → removidas las comillas (SWC las interpretaba como cierre del string).
- `"` en JSX text content (alrededor de `{m.term}`) → wrapped en template literal `{`"${m.term}"`}`.
- Import `Minus` no utilizado → removido.

**Decisiones técnicas:**
- El reporte agrega datos ya en BD — costo = solo Claude (~$0.02-0.04). Sin llamadas externas en tiempo de render.
- Un reporte por mes por cliente (se puede regenerar — no hay `@@unique`, solo `@@index`).
- El selector de mes usa URL searchParam → SSR correcto, no estado cliente.
- Diferencia clara con Análisis Claude: reporte cubre un período específico, tiene comparativas vs mes anterior, está orientado a compartir. Análisis Claude es snapshot del estado actual sin período fijo.

**Costo de APIs:** $0 en esta sesión. Primer reporte real al hacer click en Generar en producción (~$0.02-0.04 por ejecución).

---

### Sesión 25 — 2026-06-02 ✅ COMPLETA (Módulo SEO Opportunities)
**Participantes:** Jorge + Claude Code
**Commit:** `7bc4272` — `feat: módulo SEO Opportunities — detección algorítmica + 5 tipos de oportunidades (Sesión 25)`
**Resultado:** ✅ Módulo SEO Opportunities operativo. Sin nuevas APIs — usa solo datos GSC ya disponibles. Build limpio. Push + deploy.

**Trabajo realizado:**
- `src/lib/seo-opportunities.ts` (nuevo): librería de detección algorítmica. 5 funciones `detect*` + `buildOpportunitiesReport`. Tipos `SeoOpportunity`, `OpportunityType`, `OpportunityPriority`, `OpportunitiesReport`. Sin llamadas externas — procesa `GscQueryRow[]` y `GscPageRow[]`.
  - `detectQuickWins`: pos 4-10, ≥50 impresiones, score=(10-pos)*2+1)*impressions, top 15.
  - `detectLowCtrQueries`: pos ≤3, CTR < 60% benchmark (28.5%/15.7%/11.0%), top 10.
  - `detectNoCoverage`: keywords prioritarias sin presencia en GSC o pos>50, siempre prioridad "alta".
  - `detectPoorPosition`: pos ≥21, ≥200 impresiones, score=impressions/position, top 10.
  - `detectLowCtrPages`: ≥100 impresiones, CTR < 2%, score=impressions*(2-ctr), top 10.
- `src/app/(admin)/clientes/[id]/oportunidades/page.tsx` (nuevo): server page `force-dynamic`. Empty state si no hay GSC o OAuth. Fetch GSC queries (28d, 1000 rows) + pages (500 rows) + keywords prioritarias de BD. KPI cards (total, alta prioridad, quick wins, sin cobertura). 5 `OpportunitySection` (una por tipo). `OpportunityCard` con icono DS, badge de prioridad, métricas y acción concreta. Footer con rango fechas + count queries.
- `clientes/[id]/page.tsx`: módulo SEO Opportunities activado (`active: true`).

**Fix de build:** Ternarios de prioridad inferidos como `string` por TypeScript strict — añadido `as OpportunityPriority` en las 4 funciones `detect*` con prioridad variable.

**Decisiones técnicas:**
- Módulo 100% server-side — no requiere workers ni jobs. Datos GSC ya están en caché Redis 24h. Costo = $0.
- Detección algorítmica vs Claude: preferida para oportunidades estructuradas (deterministas, instantáneas). Claude Análisis es para insight ejecutivo narrativo.
- `priorityKeywords` viene de `isPriority: true` en la BD local, no de GSC.

**Costo de APIs:** $0.

---

### Sesión 22 — 2026-06-01 ✅ COMPLETA (Módulo Competencia)
**Participantes:** Jorge + Claude Code
**Commit:** `bfce7aa` — `feat: módulo Análisis de Competencia — CompetitorAgent + vista + SoV + keyword gaps (Sesión 22)`
**Resultado:** ✅ CompetitorAgent operativo. Vista `/clientes/[id]/competencia` completa. Build limpio. Push + deploy.

**Trabajo realizado:**
- `prisma/schema.prisma`: modelos `CompetitorSnapshot` y `CompetitorKeywordGap`. Relaciones inversas en `Client` y `Competitor`. Migración `add_competitor_analysis`.
- `dataforseo.ts`: nuevos métodos `getDomainRankOverview(domain, clientId?)` — labs domain_rank_overview, cache 7d. `getKeywordGaps(clientDomain, competitorDomain, options?, clientId?)` — labs domain_intersection, cache 7d. Tipos exportados `DomainRankOverview` y `KeywordGapResult`.
- `competitor-worker.ts` (nuevo): worker BullMQ `createWorker` pattern. Job `analysis:competitors`. Por cada competidor: domain rank overview + keyword gaps, persiste `CompetitorSnapshot` + reemplaza `CompetitorKeywordGap`, actualiza `competitor.lastAnalyzed`. Insights algorítmicos: brecha creciente, SoV del competidor cayendo, gaps de alto volumen (≥500 búsquedas). Concurrencia 1.
- `init.ts`: `await import("./workers/competitor-worker")` activado.
- `competencia/actions.ts` (nuevo): `actionTriggerCompetitorAnalysis` — solo ADMIN, encola job inmediato.
- `competencia/SovChart.tsx` (nuevo): Recharts BarChart horizontal. SoV % por competidor. Colores DS. Labels con %. Altura dinámica.
- `competencia/TriggerCompetitorButton.tsx` (nuevo): `useTransition` + spinner loading state.
- `competencia/page.tsx` (nuevo): server page `force-dynamic`. 3 empty states (sin competidores / con competidores sin datos / con datos). KPI cards (4), SoV chart, cards por competidor con métricas, tabla top 30 keyword gaps con KD badge + intent + posición.
- `clientes/[id]/page.tsx`: módulo Competencia activado (`active: true`).
- `scripts/trigger-competitor-analysis.ts` (nuevo): CLI con soporte `all` para todos los SEO activos.

**Decisiones técnicas:**
- Métodos nuevos fuera de la interfaz `SeoDataProvider` (no rompen stubs existentes en `getCompetitorOverview`).
- SoV = % del pool total (competitorOnly + both + clientOnly) donde rankea el competidor.
- `CompetitorKeywordGap` se elimina y recrea en cada run (no acumulativo — mantiene solo la foto más reciente).

**Costo de APIs:** $0 en esta sesión. Primer análisis real al hacer trigger manual o esperar al día 1/15.

---

### Sesión 21 — 2026-06-01 ✅ COMPLETA (Módulo Backlinks)
**Participantes:** Jorge + Claude Code
**Commit:** `feat: módulo Backlinks — BacklinksAgent + vista + insights semanales (Sesión 21)`
**Resultado:** ✅ BacklinksAgent operativo. Vista `/clientes/[id]/backlinks` con KPIs, gráfica, top 20, cambios. Build limpio. Push + deploy pendiente.

**Trabajo realizado:**
- `prisma/schema.prisma`: relaciones inversas `backlinks Backlink[]` y `backlinkSnapshots BacklinkSnapshot[]` agregadas a `Client`. Migración `add_backlinks_module`.
- `dataforseo.ts`: implementación real de `getBacklinks()` vía `/v3/backlinks/backlinks/live`. Cache Redis 24h. Log a `ApiUsage`. Tipos `DfsBacklinkItem`, `DfsBacklinksLiveResult`.
- `backlinks-worker.ts` (nuevo): worker BullMQ `createWorker` pattern. Job `analysis:backlinks`. Reconciliación upsert/LOST, BacklinkSnapshot semanal, insights algorítmicos (`WIN`/`WARNING`/`HIGH`/`MEDIUM`). Concurrencia 2.
- `init.ts`: `await import("./workers/backlinks-worker")` activado.
- `backlinks/actions.ts` (nuevo): `actionTriggerBacklinksCrawl` — solo ADMIN, encola job inmediato, `revalidatePath`.
- `backlinks/BacklinksEvolutionChart.tsx` (nuevo): client component Recharts AreaChart. Colores DS (verde #7fc15e, azul #5ea8e0). Fallback si < 2 snapshots.
- `backlinks/page.tsx` (nuevo): server page `force-dynamic`. KPI cards (4), gráfica evolución, tabla top 20 con DA badge, sección cambios semana (ganados/perdidos), empty state con trigger. Botón "Disparar crawl" solo ADMIN.
- `clientes/[id]/page.tsx`: módulo Backlinks activado (`active: true`, color `text-ds-blue`).
- `scripts/trigger-backlinks.ts` (nuevo): script CLI manual.

**Decisiones técnicas:**
- Adaptar al schema real (`domainAuthority`/`followType`/`firstSeen`/`lastSeen`) en vez de los nombres del prompt (que usaba `domainRank`/`isDofollow`). Los tipos ya existían en `seo-data.ts`.
- `InsightType.WIN` para backlinks ganados (no `SUCCESS` que no existe en el enum).
- `avgDomainRank` calculado del top 200 fetched (no el DA del sitio destino del summary).
- `uniqueDomains` ← `summary.referringDomains` al crear el snapshot.

**Costo de APIs:** $0 (sin DataForSEO en esta sesión — primer crawl real al hacer trigger manual en producción).

---

### Sesión 20 — 2026-05-31 ✅ COMPLETA (Configuración editable del cliente)
**Participantes:** Jorge + Claude Code
**Commit:** `525e3d1`
**Resultado:** ✅ Página `/configuracion` operativa. CRUD keywords + competidores + GSC/GA4. Trigger manual de tracking para ADMIN. Build limpio. Push + deploy.

**Trabajo realizado:**
- `prisma/schema.prisma`: `Keyword.deletedAt DateTime?`, `Keyword.createdAt DateTime @default(now())`, 2 indexes `[clientId, isPriority]` y `[clientId, deletedAt]`. `Competitor.deletedAt DateTime?`, `Competitor.createdAt DateTime @default(now())`. Migración `add_keyword_softdelete_competitor_timestamps`.
- `configuracion/actions.ts` (nuevo): 8 server actions — `actionCreateKeyword`, `actionToggleKeywordPriority`, `actionDeleteKeyword`, `actionBulkCreateKeywords` (hasta 100, dedupe, cap priority), `actionAddCompetitor` (strip http/www/paths, cap 5), `actionDeleteCompetitor`, `actionUpdateGscProperty` (validación formato), `actionUpdateGa4Property` (validación formato).
- `configuracion/KeywordsManager.tsx` (nuevo): client component con estado local optimista. Star toggle priority (max 10, cursor-not-allowed si lleno). Soft delete con hover reveal. Formulario add individual (term/country/language/isPriority). Panel bulk paste colapsable (textarea, hasta 100, dedupe).
- `configuracion/CompetitorsManager.tsx` (nuevo): client component optimista. Add con auto-strip http/www. Delete hover reveal. Cap 5 con mensaje inline.
- `configuracion/page.tsx` (nuevo): server page `force-dynamic`. 4 secciones con `SectionHeader`: Datos generales (read-only grid), GSC/GA4 (forms con server actions void wrappers), Keywords (KeywordsManager), Competidores (CompetitorsManager). Link a Cerebro si `cerebroClientId` presente.
- `keywords/actions.ts` (nuevo): `actionTriggerRankTracking(clientId, mode)` — verifica ADMIN, encola job BullMQ `data-collection`.
- `keywords/TriggerTrackingButton.tsx` (nuevo): dos botones (priority/bulk) con feedback inline. Solo visible si `isAdmin`.
- `keywords/page.tsx`: migrado a Dark UI (DS tokens + SectionHeader × 3). Filtro `deletedAt: null` en query de keywords. Botón "Configurar keywords" → `/configuracion`. `TriggerTrackingButton` renderizado si `isAdmin`.
- `[id]/page.tsx`: botón "Configuración" en pills del header → `/configuracion`. Import `buttonVariants` + `Settings` icon.
- `rank-tracking-processor.ts`: filtro `deletedAt: null` agregado en query de keywords — bug fix crítico (keywords eliminadas ya no se trackean).

**Fix de build:** `[...new Set(...)]` → `Array.from(new Set(...))` en `actions.ts` (spread de iterables requiere target ES2015+). Form `action` en RSC debe retornar `void` — wrapped en funciones locales con `"use server"`.

**Decisiones técnicas:**
- Soft delete en vez de hard delete — preserva historial de rankings relacionados.
- Server actions para forms simples (GSC/GA4) — no necesitan estado cliente. CRUD interactivo usa server actions + `router.refresh()` para hidratación.
- Configuración separada del wizard — wizard solo maneja alta inicial, `/configuracion` es gestión continua.

**Costo de APIs:** $0 (sin DataForSEO ni Claude).

---

### Sesión 14 — 2026-05-29 ✅ COMPLETA (Design System parte 2 — UI completo)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Click Society Dark UI 100% aplicado. Build limpio. 10 archivos + 4 nuevos.

**Trabajo realizado:**
- `src/components/ui-darkui/KpiCard.tsx`: componente DS para KPIs (label/value/delta/icon/variant).
- `src/components/ui-darkui/SectionHeader.tsx`: separador `// label ————` con línea extendida.
- `src/components/ui-darkui/ConclusionCard.tsx`: alert card con borde izquierdo de color (success/warning/error/info).
- `src/components/ui-darkui/index.ts`: barrel export.
- `src/components/layout/Sidebar.tsx`: dot nav (sin íconos), font-display brand, footer con usuario/rol + dropdown.
- `src/app/(admin)/clientes/ServiceToggle.tsx`: pill toggle oscuro (bg-card border-border rounded-full).
- `src/app/(admin)/clientes/page.tsx`: page header DS (font-display extrabold clamp), sin avatar de iniciales.
- `src/app/(admin)/clientes/[id]/page.tsx`: sin hero section, header inline con font-display + pills de estado, SectionHeader en todas las secciones.
- `src/app/(admin)/clientes/[id]/GscSnapshotCards.tsx`: usa KpiCard + DeltaBadge con DS tokens.
- `src/app/(admin)/clientes/[id]/Ga4SnapshotCards.tsx`: usa KpiCard + DeltaBadge con DS tokens.
- `src/app/(admin)/clientes/[id]/InsightCards.tsx`: usa ConclusionCard, preserva acciones resolve/ignore.
- `src/app/(admin)/clientes/[id]/ClientPortadaChart.tsx`: colores DS dark (indigo-400, blue-400, pink-400, emerald-400), grid/ticks con rgba, tooltip dark, tabs como pills DS.
- `src/app/(admin)/clientes/[id]/GscConnectSection.tsx`: sin indigo/gray/white, DS tokens (primary, border, muted-foreground, destructive).
- `src/app/(admin)/clientes/nuevo/page.tsx`: header font-display, stepper con dots DS, contenedor bg-card, hints font-mono.
- `src/app/(auth)/login/page.tsx`: font-display extrabold, rounded-lg (no rounded-2xl).

**Bug fix:** `SectionHeader.tsx`: `//` texto causaba `react/jsx-no-comment-textnodes` → envuelto en `{"//"}`.

**Decisiones técnicas:**
- `client.brandColor` ya no se renderiza en JSX (campo permanece en schema). Avatares eliminados.
- Recharts no acepta CSS vars en SVG fill → colores hex específicos (dark-friendly palette).
- `// label ————` patrón implementado como componente reutilizable, `//` escapado como JSX expression.

### Sesión 13 — 2026-05-27 ✅ COMPLETA (Design System parte 1)
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Click Society Dark UI aplicado en base. Build limpio. Push a main.

**Trabajo realizado:**
- `src/app/layout.tsx`: tres fuentes via next/font (Syne `--font-display`, Inter `--font-body`, JetBrains Mono `--font-mono`). Clase `dark` permanente en `<html>`.
- `tailwind.config.ts`: `darkMode: "class"`, fontFamily (display/heading/sans/mono), tokens `ds-*` crudos del DS, borderRadius con `--radius: 0.75rem`.
- `src/app/globals.css`: tokens dark en `:root` en formato oklch. Sin bloque `.dark` — la app es permanentemente dark. `--font-heading: var(--font-display)` para Syne en headings de cards.
- `button.tsx`: default=verde lima (`bg-primary`), secondary=cream→verde (`bg-ds-cream`), nueva variante `outline-mono` (borde verde translúcido).
- `badge.tsx`: default=pill verde tenue (`bg-primary/10 border-ds-gd text-ds-green font-mono uppercase`), variantes warning/info añadidas.
- `card.tsx`: `border-border` en vez de `ring-1 ring-foreground/10`, `rounded-lg` (0.75rem), CardTitle usa `font-heading` (Syne bold).
- `input.tsx`: `bg-secondary` (s3 oscuro), `font-mono`, sin overrides `dark:bg-input`.
- `label.tsx`: `font-mono uppercase tracking-wider text-muted-foreground`.
- `select.tsx`: SelectTrigger `bg-secondary` consistente con input.

**Decisiones técnicas:**
- Format oklch para CSS variables (consistente con shadcn base-nova preexistente).
- Tokens raw `--ds-*` en `:root` + en tailwind como `ds-*` para uso directo en componentes de Sesión 14.
- Sin bloque `.dark` en globals.css — valores dark en `:root`, clase `dark` en html activa variantes `dark:` de shadcn.
- Las páginas se verán parcialmente rotas (esperado) — Sesión 14 reimplementa Sidebar + páginas.

**Pendiente Sesión 14:** Sidebar, login, listado de clientes, wizard, vista detalle, KpiCard, SectionHeader, ConclusionCard.

### Sesión 19 — 2026-05-27 ✅ COMPLETA
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ RankTrackingAgent activado. Módulo Keywords con tabla + gráfica. 59/59 tests. Build limpio. Push a main.

**Trabajo realizado:**
- `dataforseo.ts` + `seo-data.ts`: `bulkGetRankings` acepta `depth` configurable (default 30, Standard Queue ~$0.00195/query).
- `rank-tracking-processor.ts`: idempotencia diaria (saltar keywords ya trackeadas hoy), delta prev-curr (positivo = subió), insights algorítmicos (priority >5 posiciones, bulk >10). Caída masiva requiere mínimo 3 keywords (evita falsos positivos con clientes de 1 keyword).
- `rank-tracking-worker.ts`: concurrency 2, encolado en "data-collection". Routing por job.name (tracking:rankings-priority | tracking:rankings-bulk).
- `init.ts`: 3 workers nuevos registrados al startup (audit-quick, audit-complete, rank-tracking).
- `/clientes/[id]/keywords/page.tsx`: servidor dinámico. Calcula delta7d/delta30d/visibilityScore. Expone `KeywordRow` type.
- `KeywordsTable.tsx`: filtros (tipo all/priority/bulk + rango top3/10/30/fuera), columnas ordenables, badges de posición y delta, paginación >50 filas.
- `KeywordEvolutionChart.tsx`: multi-select hasta 5 keywords, Recharts LineChart con eje Y invertido [1,31], `connectNulls=false`, tooltip customizado.
- `/clientes/[id]/page.tsx`: módulo "Keywords objetivo" activado (active: true, icono TrendingUp).
- `scripts/trigger-rank-tracking.ts`: disparo manual con estimación de costo y tip SQL para ver resultados.
- Tests: dataforseo polling (4, con `vi.useFakeTimers` + `vi.runAllTimersAsync()`), rank-tracking-worker (5). Total sesión: 9 nuevos. Total proyecto: 59/59.

**Decisiones técnicas:**
- depth:30 Standard Queue — equilibrio costo/cobertura. $0.00195/query.
- 12 clientes SEO directos (sin piloto). Scheduler ya tenía los cron jobs en `schedulers.ts`.
- Insights algorítmicos (sin Claude). Umbral diferenciado: priority 5 pos, bulk 10 pos.
- Caída masiva: mínimo 3 keywords para activar (1 keyword nunca es "masiva").
- Tests de polling: `vi.useFakeTimers()` solo no basta — hay que arrancar la promise, luego `await vi.runAllTimersAsync()`, luego `await promise`.

**Costo de APIs:** Por sesión: $0 (tests solo, sin llamadas reales a DataForSEO). En producción: ~$0.00195/keyword/día (priority diario) + ~$0.00195/keyword/semana (bulk).
### Sesión 18 — 2026-05-24 ✅ COMPLETA
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Site Audit técnico implementado. 50/50 tests. Build limpio. Push a main.

**Trabajo realizado:**
- `prisma/schema.prisma`: extiende `Audit` (clientId, type, status, accessibilityScore, seoScore, pagesIndexable/brokenPages/redirectPages, completedAt, error) + nuevo `AuditIssue` (category, severity, type, title, description, affectedUrl, count, data). Migración `extend_audit_model`.
- `src/server/providers/pagespeed.ts`: PSI API v5 — scores 0-100 (performance/a11y/best-practices/seo), CWV (LCP/FCP/CLS/TBT/INP con field data > lighthouse), top-10 oportunidades.
- `src/server/crawler/site-crawler.ts`: Cheerio BFS 50 págs, respeta robots.txt. 12 tipos de issues: missing_title, missing_meta_description, missing_h1, multiple_h1, thin_content, noindex, missing_canonical, images_missing_alt, slow_ttfb, not_found, server_error, fetch_error.
- `src/server/jobs/processors/audit-processor.ts`: modo quick (PSI only, ~15s) + complete (crawl + PSI mobile+desktop). Score ponderado (technical 30% + performance 30% + content 20% + seo 10% + a11y 10%). Issues agrupados y deduplicados. Marca audit running → completed/failed.
- `audit-quick-worker.ts` + `audit-complete-worker.ts`: workers BullMQ, registrados en `init.ts`.
- Schedulers ya tenían `crawler:audit-quick` (miércoles 2AM) y `crawler:audit` (1ro mes 1AM).
- `src/app/(admin)/clientes/[id]/audit/page.tsx`: score cards, CWV con colores good/needs-improvement/poor, stats de crawl, issues por severidad.
- `src/app/(admin)/clientes/[id]/page.tsx`: módulo Site Audit activado (active: true).
- `scripts/trigger-audit.ts`: `tsx scripts/trigger-audit.ts <clientId> [quick|complete]`.
- Tests: pagespeed (7), site-crawler (6), audit-processor (5). Total: 50/50 verdes.

**Decisiones técnicas:**
- Sin Playwright (RAM insuficiente en VPS). Solo Cheerio. SPAs tendrán datos incompletos — aceptable v1.
- PSI falla → audit completa con scores 0, no falla el job. Crawler data sigue siendo útil.
- `Prisma.JsonNull` para `cwvData` nullable JSON (Prisma v5).

**Costo de APIs:** $0/audit. PageSpeed API gratuita (25k req/día). Sin DataForSEO.

**Commit:** `53c0268` (feat: site audit técnico — crawler + PageSpeed + UI)

---

### Sesión 17 — 2026-05-23 ✅ COMPLETA
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ InsightsAgent activado en piloto. UI de insights operativa. 31/31 tests. Build limpio. Push a main.

**Trabajo realizado:**
- `src/env.ts`: `INSIGHTS_PILOT_CLIENT_IDS` opcional — lista de IDs para piloto.
- `.env.example`: documentación de la nueva variable.
- `schedulers.ts`: filtro piloto en `registerClientJobs` — si `INSIGHTS_PILOT_CLIENT_IDS` definido, solo registra insights job para esos clientes.
- `insights-processor.ts`: guard de datos vacíos — si 0 keywords Y sin audit, crea insight INFO `"Análisis disponible cuando el tracking esté activo"` sin llamar a Claude (costo $0). Evita gastar tokens cuando no hay datos de posicionamiento.
- `InsightCards.tsx`: reescrito — badges de severidad (CRITICAL/HIGH=rojo, MEDIUM=ámbar, LOW=azul), tipo (Alerta/Oportunidad/Logro/Info), timestamps relativos, botones "Resuelto" / "Ignorar" / "Ver detalle →".
- `[id]/page.tsx`: insights section siempre visible para clientes SEO (no condicional a `insights.length > 0`), query filtra `acknowledgedAt: null`, `isPilotClient` derivado de `INSIGHTS_PILOT_CLIENT_IDS`.
- `actions.ts`: `resolveInsight` (setea `acknowledgedAt`) e `ignoreInsight` (setea `dismissed: true`) con validación de sesión y `revalidatePath`.
- `insights/[insightId]/page.tsx`: página de detalle — título, análisis completo, acción sugerida, keywords/URLs afectadas, evidencia `dataPoints` en JSON, acciones con `<form>`.
- `scripts/trigger-insights.ts`: disparo manual de InsightsAgent vía BullMQ — para activar piloto sin esperar al cron de 6 AM.
- Tests: `insights-worker.test.ts` (3 casos: happy path, JSON inválido, sin datos), `schedulers.test.ts` (4 casos: piloto, todos, vacío, idempotencia). Total: 31/31 verdes.

**Decisiones técnicas:**
- Schema usa `acknowledgedAt` (resuelto) y `dismissed` (ignorado) — sin nueva migración.
- Costo piloto: ~$0.066/día (3 clientes × $0.022). Si no hay keywords/audit: $0 (guard activado).
- Criterio de expansión: Félix valida insights accionables → borrar `INSIGHTS_PILOT_CLIENT_IDS` de Easypanel.

**Costo de APIs:** ~$2/mes proyectado (3 clientes × $0.022/día × 30 días). Insights reales verificados visualmente en producción post-deploy.

**Commits:** `48f1049` (feat: InsightsAgent piloto + UI cards + detalle), `3ce92b4` (docs: bitácora sesión 17)

---

### Sesión 16 — 2026-05-21 ✅ COMPLETA
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Bridge completamente operativo. Workers BullMQ inicializados. Primer sync pendiente de primer ciclo (programado).

**Trabajo realizado:**
- `schedulers.ts`: `syncQueue` restaurado, `registerGlobalJobs(seoClients)` — `sync:cerebro` (cada 6h) y `sync:cerebro-tasks` (cada 15min × cliente SEO) activos.
- `page.tsx`: "(Sync pendiente)" → mensajes neutros.
- `middleware.ts`: excluir `/api/jobs` y `/api/internal` del NextAuth middleware.
- `src/instrumentation.ts`: Next.js instrumentation hook — llama `initJobs()` al startup del servidor.
- `next.config.mjs`: `experimental.instrumentationHook: true`.
- `Dockerfile`: `NODE_OPTIONS=--max-old-space-size=2048` (bajado de 4096 → VPS solo tiene 3.8GB RAM sin swap, 4GB causaba OOM Kill silencioso del proceso de build).

**Diagnóstico de OOM (causa raíz de builds fallidos):**
- VPS: 3.8GB RAM total, 0 swap. Con heap de 4GB, el OOM Killer del kernel mataba el build en ~4-8 min.
- Confirmado con `free -h` en el contenedor: `MemTotal: 4009208 kB`, `Swap: 0`.
- Fix: `NODE_OPTIONS=--max-old-space-size=2048` (2GB). Build exitoso en 7 min.
- Commits fallidos: `bf6e551` (docs), `73fdd91` (middleware fix) — todos eran OOM, no errores de código.

**Estado post-deploy (contenedor `eayhrpkwsqa8jb84co0c3dsmk`):**
- `GET /api/jobs/init` → **401** ✅ (ya no es 307 — middleware correcto)
- Workers BullMQ: múltiples `bull:data-collection:repeat:*`, `bull:ai-analysis:repeat:*`, `bull:sync:repeat:*` en Redis ✅
- `JobLog` en BD: 0 entradas (el servidor lleva ~20 min, primer ciclo de 15min aún pendiente)
- 5 clientes ACTIVE: Lavado Real, DPS Gestion Documental, HJ Exhibi Muebles, SSEPO, RML Diseño

**Commits:** `5f7cd35` (workers), `73fdd91` (middleware + instrumentation), `c2a5a18` (fix OOM heap 2GB)

**Costo de APIs:** $0 (REST interno gratuito).

---

### Sesión 15 — 2026-05-21 ✅ COMPLETA
**Participantes:** Claude Code (sesión autónoma con dirección de Jorge)
**Resultado:** ✅ Bridge Cerebro construido completo. 24/24 tests. Build limpio. Workers desactivados pendiente endpoints en Cerebro web.

**Trabajo realizado:**
- `cerebro-bridge.ts`: cliente HTTP tipado con timeout 10s, retry 1x en 5xx, graceful 404 (`console.warn` y array vacío — no crashea cuando los endpoints no existen aún).
- `cerebro-sync-worker.ts`: upsert clientes, guarda contra false negative (array vacío → no marcar nadie PAUSED), no sobrescribe `gscProperty`/`ga4Property`.
- `cerebro-tasks-sync-worker.ts`: upsert tareas + hipótesis, upsert `MonthlyCycle` con `focus`/`goals` (campos nuevos).
- `schedulers.ts`: bloque TODO comentado con instrucciones claras de activación.
- `init.ts`: workers importados y registrados (escuchan la queue pero no hay jobs activos).
- `monthly-summary/route.ts`: GET auth Bearer, hipótesis/tareas/insights del mes. Métricas de tráfico con placeholder "Disponible en Fase 3".
- Panel portada: sección "Operativa del mes" expandida con 3 bloques (Estrategia, Tareas, Hipótesis), estados vacíos limpios con "(Sync pendiente)".
- Migración `add_strategy_fields_to_monthly_cycle`: `focus String?` + `goals String[]` en `MonthlyCycle`.

**Decisiones técnicas:**
- `ClientStatus.PAUSED` como estado "ya no en Cerebro" (el enum no tiene `INACTIVE`)
- Métricas de tráfico GSC/GA4 en `monthly-summary` placeholder hasta Fase 3 (CycleCloseAgent)
- SSO descartado: login separado prevalece sobre 1-click de fricción para equipo de 3

**Commits:** `feat: bridge REST con Cerebro web…` (5711fbb)

**Costo de APIs:** $0 (REST interno gratuito, sin DataForSEO ni Claude).

**Bloqueador para activar workers:** Cerebro web debe implementar 3 endpoints. Cuando existan, descomentar bloque TODO en `schedulers.ts`.

---

### Sesión 14 — 2026-05-20
**Participantes:** Claude Code (sesión autónoma)
**Resultado:** ✅ Módulo Tráfico de páginas implementado. 12/12 tests. Build limpio. Push a main.

**Trabajo realizado:**
- `GoogleSearchConsoleProvider.getPages()`: `dimensions:["page"]`, cache Redis 24h.
- `GoogleAnalytics4Provider.getPagesMetrics()`: `pagePath` + sesiones/usuarios/conversiones/rebote/avgDuration, filtro Organic Search, cache Redis 4h.
- `getPagesTraffic()` server action: `Promise.all` para GSC y GA4 en paralelo, `normalizePagePath()` para convertir URL absoluta GSC → pagePath relativa GA4, outer join en Map, sort con nulls al final, top 200.
- `trafico-paginas/page.tsx`: SSR con datos default, header + breadcrumb, 3 estados (sin propiedades, solo GSC, solo GA4, ambas).
- `PagesTrafficTable.tsx`: columnas condicionales según `hasGsc`/`hasGa4`, toggle range, badges de fuentes, skeleton, null → "—" en gris, tooltip URL completa.
- Portada: "Tráfico de páginas" activado como Link real a `trafico-paginas`.
- 5 nuevos tests (2 GSC pages + 3 GA4 pages). Total: 12/12 verdes.

**Decisión técnica clave:** Normalización URL entre fuentes — GSC entrega URL absoluta (`https://dominio.com/ruta`), GA4 entrega `pagePath` relativa (`/ruta`). Función `normalizePagePath()` usa `new URL(url).pathname` para hacer el match del outer join. Sin esto, cada página aparecería duplicada.

**Commits:** `feat: módulo tráfico de páginas con fusión GA4+GSC por URL` (863867f)

**Costo de APIs:** $0 (GSC free tier, GA4 free tier, sin DataForSEO ni Claude).

---

### Sesión 13 — 2026-05-20
**Participantes:** Claude Code (sesión autónoma)
**Resultado:** ✅ Módulo Términos de búsqueda implementado. 7/7 tests. Build limpio. Push a main.

**Trabajo realizado:**
- `GoogleSearchConsoleProvider.getQueries()`: nuevo método con `dimensionFilterGroups` para filtros device/country, `rowLimit: 1000`, cache Redis 24h por combinación de filtros.
- `getGscQueries()` server action en `actions.ts`: verifica sesión/site/oauth, calcula fechas por range (28d/90d/12m), ordena en memoria, top 200, log ApiUsage.
- `src/app/(admin)/clientes/[id]/terminos-busqueda/page.tsx`: server component con SSR de datos default, breadcrumb, reusar `GscConnectSection`.
- `GscQueriesTable.tsx`: client component con toggle range, selects device/country, tabla shadcn ordenable (ChevronUp/Down por columna), skeleton loading, empty state.
- Portada: módulos ahora tienen `active: boolean`. "Términos de búsqueda" es `<Link>` real, resto sigue `<button disabled>`. href corregido a `terminos-busqueda`.
- shadcn `table` instalado.
- 3 nuevos tests: happy path, filtro device → dimensionFilterGroups, caché hit.

**Commits:** `feat: módulo términos de búsqueda con filtros device/country/range (GSC)` (c9de28b)

**Costo de APIs:** $0 (GSC free tier, sin llamadas DataForSEO ni Claude).

**Pendiente para Sesión 14:**
- Validar en producción con Molino Azteca (Jorge navega a `/clientes/[id]/terminos-busqueda`)
- Siguiente módulo Fase 2 (Tráfico de páginas o Términos de búsqueda mejorado con comparativa)

---

### Sesión 12 — 2026-05-20
**Participantes:** Jorge + Claude (Project, modo diseño y operación)
**Resultado:** ✅ Estrategia de roles C+A desplegada. 3 credenciales rotadas. Documentación corregida. Bloqueador Félix pendiente (incógnito).

**Trabajo realizado:**
- **Diseño de roles**: decidida estrategia C (EDITOR ve todos los clientes) + A (rol por `ADMIN_EMAILS` env var). Descartadas opción B (poblar `ClientUser` por seed) y D (UI de promoción) — sobre-ingeniería para equipo de 3 personas en herramienta interna.
- **Implementación**: callback `jwt` lee `ADMIN_EMAILS` normalizado (lowercase+trim), `clientes/page.tsx` y `[id]/page.tsx` eliminan filtro `ClientUser` para EDITOR, `ClientUser` dormido en schema.
- **Easypanel**: `ADMIN_EMAILS=jorge@clicksociety.com.mx,felix@clicksociety.com.mx` configurado vía API tRPC (`services.app.updateEnv`). Redeploy disparado.
- **Validación Jorge**: login fresco en incógnito → ADMIN → 42 clientes visibles → toggle SEO/Todos funciona.
- **Bloqueador Félix**: entra como EDITOR sin ver clientes. Pendiente prueba en incógnito (Félix no disponible al cierre).
- **Rotación de credenciales**:
  - ✅ `NEXTAUTH_SECRET`: `openssl rand -base64 32`, aplicado, validado (logout+login fresco invalidó sesión vieja)
  - ✅ `SEO_INTERNAL_SECRET`: generado y aplicado (preventivo para bridge Fase 2)
  - ✅ Redis password: `openssl rand -hex 32`, aplicado en `cerebro-seo-redis` Y en `REDIS_URL` de `cerebro-seo`, restart coordinado Redis→app, validado con GSC/GA4 cargando
  - ⏸ Postgres password: aplazado (`cerebro-db` compartido con `cerebro-web`)
  - N/A Meta Token: no existe en Cerebro SEO
- **Corrección documental**: hostname Redis real es `apps_cerebro-seo-redis` (verificado en UI Easypanel). Decisión 2026-05-15 tenía el hostname mal escrito.

**Costo de APIs:** $0 (solo configuración y rotación de secretos).

**Pendiente para Sesión 13:**
- Validación de Félix con incógnito (Jorge coordina).
- Arranque planificación Fase 2.

---

### Sesión 11 — 2026-05-18 (autónoma)
**Participantes:** Claude Code (Jorge no disponible en tiempo real)
**Resultado:** ✅ GA4 en portada implementado. tRPC base creada en paralelo. Build limpio.

**Diagnóstico inicial (antes de codear):**
- Scope `analytics.readonly`: ✅ ya estaba en `auth.ts` desde Sesión 5
- Provider `google-analytics-4.ts`: ✅ completo y resiliente (try/catch Redis, TTL 4h)
- `ga4Property` en BD: ✅ poblado por seed desde Notion
- Gap real: código de portada tenía fetch de 90d sin deltas, sin CTA, sin snapshot 28d comparativo

**TAREA 1 — GA4 en portada:**
- `actions.ts`: nuevo tipo `Ga4Snapshot` + `getGa4Snapshot()` server action (28d actual vs 28d anterior, filtro Organic Search, análogo exacto a `getGscSnapshot()`)
- `Ga4SnapshotCards.tsx`: 4 KPI cards con `DeltaBadge` (sesiones, usuarios, tasa de rebote, conversiones)
- `page.tsx`: reemplaza bloque 90d sin deltas por `Ga4SnapshotCards`; muestra CTA cuando `ga4Property` vacío; mensaje de error cuando property existe pero sin datos; desacopla GA4 del `oauth` directo del page (usa server action que maneja auth internamente)

**TAREA 2 — Infraestructura tRPC:**
- Instaló `@trpc/server v11`
- `src/server/trpc/index.ts`: contexto con sesión, `publicProcedure`, `protectedProcedure`, `adminProcedure`
- `src/server/trpc/routers/clientes.ts`: `clientes.crear` (adminProcedure, equivale a POST /api/clientes) + `clientes.listar` (protectedProcedure, ADMIN/EDITOR con lógica de ClientUser)
- `src/server/trpc/router.ts`: `appRouter` raíz
- `src/app/api/trpc/[trpc]/route.ts`: handler App Router
- `/api/clientes` REST sigue activo en paralelo (NO eliminado)

**Commits realizados:**
- `feat: GA4 snapshot 28d con deltas en portada del cliente` (0bffaab)
- `feat: infraestructura tRPC + clientesRouter en paralelo a /api/clientes` (a9d1e9c)

**⚠ Acción REQUERIDA de Jorge:**
GA4 puede no mostrar datos si los tokens OAuth de Jorge fueron generados ANTES de que `analytics.readonly` estuviera en el scope (Session 5, 2026-05-11). Para verificar: ir a `https://seo.clicksociety.com.mx`, abrir cualquier cliente con `ga4Property` configurado. Si aparece "Sin datos de Analytics disponibles" → hacer **logout + login** para regenerar tokens con todos los scopes. Si aparece `Ga4SnapshotCards` con números → funciona.

**Costo de APIs:** $0 (no se llamó a DataForSEO ni Claude).

**Bloqueadores restantes:**
- Validación GSC + GA4 con datos reales (Jorge, manual en producción)
- Estrategia de roles (Jorge debe decidir antes de onboarding de equipo)
- Credenciales pendientes de rotación (Jorge)

---

### SAGA 2026-05-12/16 — Resumen consolidado de bugs y decisiones
**Participantes:** Jorge + Claude Code (sesiones 6 a 10 + cierre 11)
**Resultado final:** ✅ App en producción con datos GSC reales. 42 clientes importados. Infraestructura estable. Fase 1 cerrada salvo GA4.

**Cadena completa de bugs resueltos (en orden cronológico):**

| # | Síntoma | Causa raíz | Fix |
|---|---|---|---|
| 1 | ESLint falla: tipo `Function` en route handler | `as Function` rechazado por `@typescript-eslint/no-unsafe-function-type` | Revertir al patrón `export { handler as GET, handler as POST }` |
| 2 | `npm run build` falla en "Collecting page data" | Páginas con Prisma/Redis se pre-renderizan en build sin BD disponible | `export const dynamic = "force-dynamic"` + `lazyConnect: true` en Redis + ARG→ENV placeholders en Dockerfile |
| 3 | `OAuthCallbackError: State cookie was missing` | `session.strategy: "database"` (default con PrismaAdapter) — middleware llama `getToken()` que solo entiende JWTs, no el UUID opaco de las cookies de database strategy | `session.strategy: "jwt"` en authOptions |
| 4 | Docker cache: contenedor usaba código viejo tras push | `COPY . .` invalidaba capas incluyendo `prisma generate` en cada cambio de código | Reestructurar Dockerfile: `COPY prisma ./prisma` + `RUN prisma generate` ANTES del `COPY . .` |
| 5 | `NEXTAUTH_URL_INTERNAL` causaba loops de redirect | Estaba en `http://localhost:3000` — Next.js usaba esa URL para llamadas internas del middleware en el contenedor | Cambiar a `https://seo.clicksociety.com.mx` (dominio público) |
| 6 | Seed fallaba: `SEO_INTERNAL_SECRET` y `META_ACCESS_TOKEN` no definidas en env vars del build | Variables opcionales en schema Zod pero Easypanel las requería definidas | Agregar ambas a Easypanel con valores placeholder o vacíos |
| 7 | `/clientes` mostraba lista vacía para Jorge | Jorge tenía `role: EDITOR` (default) y `ClientUser` vacío → query filtraba por asignaciones (0 resultados) | Promover Jorge a ADMIN vía UPDATE en BD de producción |
| 8 | BD de producción vacía (0 clientes tras deploy) | `seed-clients.ts` nunca se había corrido en producción | Correr seed desde Easypanel Console via `npx tsx scripts/seed-clients.ts` |
| 9 | Migración `add_client_services` no en `_prisma_migrations` | SQL raw aplicado directamente sin pasar por Prisma migrate | Escribir `migration.sql` real y `prisma migrate resolve --applied` para registrar con checksum correcto |
| 10 | Portada mostraba "Google Search Console no configurado" cuando `gscData = null` | Fallback residual en `ClientPortadaChart` pre-`GscConnectSection`; `gscProperty` estaba en DB pero tokens OAuth faltaban → `gscData = null` | Actualizar fallback a "Sin datos de tráfico orgánico · vuelve a cargar la página" |
| 11 | Redis sin password: `ENOTFOUND cerebro-seo-redis` | `REDIS_URL` apuntaba a `redis://cerebro-seo-redis:6379` (sin `apps-` prefix, sin password) — hostname antiguo inválido en DNS | Corregir `REDIS_URL` en Easypanel a `redis://default:[pwd]@apps-cerebro-seo-redis:6379` |
| 12 | Redis: "Unhandled error event" crasheaba la app | Ningún listener `.on('error', ...)` en el cliente ioredis — error de reconexión lanzado como excepción no manejada | Agregar error listener + split en dos clientes: `redis` (cache, fail-fast) y `redisBullMQ` (BullMQ) |
| 13 | Build falla con OOM a los ~270s en Easypanel | `next build` supera el heap default de Node (~1.5GB) con las dependencias actuales | `NODE_OPTIONS="--max-old-space-size=4096"` en el paso `RUN` del Dockerfile |
| 14 | Redis hardcodeado: `redis.get()` colgaba indefinidamente si Redis caído | `maxRetriesPerRequest: null` (requerido por BullMQ) hacía que comandos de cache esperaran forever | Dos clientes: cache con `maxRetriesPerRequest: 0` + `try/catch` en providers |
| 15 | Bug raíz lista vacía: rol EDITOR en lugar de ADMIN | `role @default(EDITOR)` — todo login nuevo queda como EDITOR; no había mecanismo de promoción automática | UPDATE manual en BD + documentar como deuda de arquitectura de roles |

---

### Sesión 10 — 2026-05-15/16
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Build de producción operativo. Redis desacoplado de providers. App resiliente a fallos de Redis.

**Bugs resueltos:**

1. **OOM durante `next build` en Easypanel** — `next build` agota el heap default de Node (~1.5GB) después de ~270s. Fix: `NODE_OPTIONS="--max-old-space-size=4096"` en el paso `RUN` del Dockerfile. Build completado exitosamente tras el fix.

2. **Fallback incorrecto en `ClientPortadaChart`** — cuando `gscData` era `null` (OAuth sin tokens), el componente mostraba "Google Search Console no configurado. Agrega el campo gscProperty..." — mensaje residual de antes de que existiera `GscConnectSection`. Fix: actualizado al mensaje correcto "Sin datos de tráfico orgánico · vuelve a cargar la página."

3. **REDIS_URL con hostname inválido** — hostname `apps_cerebro_seo_redis` (con underscores) no es válido en DNS. Fix: cambiado a `apps-cerebro-seo-redis` (guiones) en Easypanel. `ioredis` no puede resolver hostnames con underscores.

4. **"Unhandled error event" de ioredis crasheaba la app** — el cliente Redis no tenía listener `.on('error', ...)`. Cuando Redis tenía un error de conexión en background, Node.js lo trataba como excepción no manejada y crasheaba el proceso. Fix: error listener en ambos clientes Redis.

5. **Un solo cliente Redis para BullMQ y cache** — `maxRetriesPerRequest: null` (requerido por BullMQ) hacía que `redis.get()` en los providers colgara indefinidamente si Redis estaba caído. Fix: dos clientes separados — `redis` (cache, `maxRetriesPerRequest: 0`, fail-fast) y `redisBullMQ` (BullMQ, `maxRetriesPerRequest: null`).

6. **Providers sin manejo de fallos de Redis** — si Redis estaba caído, los providers lanzaban el error al caller (page.tsx) y `gscData` quedaba `null` (sin datos de GSC en lugar de solo sin caché). Fix: `try/catch` alrededor de `redis.get()` y `redis.set()` en los tres providers — si Redis falla, van directo a la API externa.

**Commits realizados:**
- `fix: fallback correcto en ClientPortadaChart cuando gscData es null`
- `fix: aumentar heap de Node a 4GB durante build para evitar OOM`
- `docs: cierre sesión 2026-05-15 — OOM resuelto, Redis configurado, credenciales rotadas`
- `fix: eliminar fallback hardcodeado de Redis y desacoplar providers de Redis`

**Costo de APIs:** $0 (solo infraestructura).

**Pendiente para próxima sesión:**
- Rotar credenciales pendientes: Meta Access Token, NEXTAUTH_SECRET, Postgres password, Redis password, SEO_INTERNAL_SECRET
- Jorge validar portada de Molino Azteca con datos GSC reales (logout + re-login si CTA aparece)
- Conectar GA4 snapshot en portada (Sesión 11)

---

### Sesión 9 — 2026-05-13/14
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Campo `services`, filtrado SEO/Todos, Docker reestructurado, 42 clientes sembrados en producción con servicios correctos. Fase 1 cerrada (salvo GA4 en portada).

**Commits realizados:**
- `feat: campo services en Client — migración, seed desde Notion, toggle SEO/Todos en /clientes`
- `feat: lock icons para módulos SEO en portada del cliente`
- `fix: reestructurar Dockerfile para invalidar caché de Docker correctamente`
- `fix: registrar migración add_client_services en _prisma_migrations vía resolve --applied`

**Trabajo realizado:**
- `prisma/schema.prisma`: campo `services String[] @default([])` en `Client` con slugs normalizados.
- `prisma/migrations/20260514021440_add_client_services/migration.sql`: `ALTER TABLE "Client" ADD COLUMN "services" TEXT[] DEFAULT ARRAY[]::TEXT[]`.
- `src/lib/notion-direct.ts`: mapeo `SERVICE_SLUG_MAP` de valores Notion (`"SEO"`, `"Google Ads"`, etc.) a slugs internos. Lee campo `"Servicio"` (multi_select) de la página de Notion.
- `scripts/seed-clients.ts`: upsert actualizado para incluir `services` en create y update.
- `src/app/(admin)/clientes/page.tsx`: filtro por `services.has("seo")`, toggle SEO/Todos, badges de servicios en tarjetas, `CycleStatusBadge` inlined.
- `src/app/(admin)/clientes/ServiceToggle.tsx`: componente "use client" con persistencia en localStorage (`cerebroseo:clientFilter`) y sincronización con URL searchParam `?filter=seo|all`.
- `src/app/(admin)/clientes/[id]/page.tsx`: constante `hasSeo = client.services.includes("seo")`, lock icon en módulos SEO para clientes sin ese servicio, guard EDITOR via `ClientUser`.
- `src/server/jobs/schedulers.ts`: `initSchedulers` pasa `services` a `registerClientJobs`. Jobs de costo variable (tracking, insights, backlinks, competitors, ai-search) solo se encolan para clientes con `"seo"` en services.
- `Dockerfile`: reestructurado — `COPY prisma ./prisma` + `RUN npx prisma generate` ANTES de `COPY . .` para que la capa Prisma sea independiente del código fuente.

**Trabajo de producción (emergencia):**
- BD de producción estaba vacía (seed no se había corrido). Seed ejecutado desde Easypanel Console (Service Console → Sh) via `npx tsx scripts/seed-clients.ts`. 42 clientes + 42 sites sembrados.
- Migration `add_client_services` fue aplicada con SQL raw antes de que existiera el archivo `migration.sql`. Registrada correctamente via `prisma migrate resolve --applied 20260514021440_add_client_services` (con el archivo SQL real para checksum correcto).
- Services actualizados en los 42 clientes: 12 con `seo`, distribución real desde Notion.

**Hallazgos técnicos:**
- `prisma migrate resolve --applied` requiere que `migration.sql` exista en `prisma/migrations/<nombre>/` — Prisma calcula el checksum del archivo para registrarlo correctamente. Un INSERT manual a `_prisma_migrations` falla por checksum incorrecto.
- Parches manuales en contenedor (sed, SQL raw, prisma generate en vivo) son ephemeros — cualquier restart del servicio los pierde. El flujo correcto es siempre: local → commit → push → `startup.mjs` corre `prisma migrate deploy`.
- Alpine Linux usa `sh` (no bash). Single quotes no pueden contener single quotes. Para commands complejos en Easypanel Console, usar variables temporales o heredocs.
- El campo `services String[]` de Prisma usa `has` para filtros: `{ services: { has: "seo" } }`.

**Costo de APIs en esta sesión:** $0 (sin llamadas DataForSEO ni Claude — trabajo de infraestructura y datos).

**Próximo paso recomendado (Sesión 10):**
1. Jorge entra a producción → navega a Molino Azteca → confirma snapshot GSC 28d y gráfica 365d con datos reales
2. Si la portada muestra CTA en lugar de datos: logout + re-login para regenerar tokens OAuth con scope `webmasters.readonly`
3. Claude Code: conectar GA4 snapshot + KPIs en portada (análogo a GSC — `getGscSnapshot` ya existe como referencia)

---

### Sesión 8 — 2026-05-13
**Participantes:** Claude Code (sesión nocturna autónoma)
**Resultado:** ✅ Portada GSC implementada. Validación con datos reales pendiente (sin tokens OAuth locales).

**Commits realizados:**
- `87d36bf` chore: agregar vitest como test runner con alias @/
- `41e22ef` feat: server actions para gestión de propiedad GSC del cliente
- `da55751` feat: componentes GscConnectSection y GscSnapshotCards
- `c3fa170` feat: portada del cliente con GSC real — snapshot 28d + gráfica 365d + CTA conectar
- `c22bd51` test: 4 casos para GoogleSearchConsoleProvider con vitest

**Trabajo realizado:**
- `actions.ts`: server actions `listGscSites()`, `setClientGscProperty()`, `getGscSnapshot()`. El snapshot calcula deltas 28d vs 28d anterior usando dos llamadas a `getOverview` con claves de caché independientes.
- `GscConnectSection.tsx`: componente client que carga propiedades GSC disponibles del usuario y persiste la selección. Usa `router.refresh()` para recargar el server component con datos reales tras conectar.
- `GscSnapshotCards.tsx`: 4 KPI cards (clics, impresiones, posición, CTR) con deltas vs período anterior. Indicadores verde/rojo con `TrendingUp`/`TrendingDown`.
- `page.tsx`: fetch de 365 días de datos diarios (para soportar 12m en el chart sin llamadas adicionales). Fetch paralelo de snapshot 28d. CTA de conexión cuando `site.gscProperty` está vacío.
- `ClientPortadaChart.tsx`: rangos 28d/90d/12m (removido 7d). Default 90d.
- Tests vitest: 4 casos (happy path getDailyMetrics, happy path getOverview, ceros sin datos, caché hit).
- `npm run build`: pasa limpio. `npm test`: 4/4 pasan.

**Hallazgos técnicos:**
- `gscProperty` ya estaba en la BD local (Molino Azteca: `http://www.molinoazteca.com`). El seed de Sesión 5 funcionó correctamente.
- Sin `Account` en BD local → sin tokens OAuth → la validación con datos reales no fue posible en este entorno.
- La validación debe hacerse en producción donde Jorge tiene sesión activa.

**Validación con Molino Azteca:** BLOQUEADA. Sin Account/tokens OAuth en BD local. El código es correcto y los tests lo verifican. Pendiente validación en producción por Jorge.

**Costo de APIs en esta sesión:** $0 (sin llamadas reales a GSC — BD local sin tokens).

**Próximo paso recomendado (Sesión 9):**
1. Jorge entra a producción → navega a un cliente con `gscProperty` → confirma datos vs GSC directo
2. Si el CTA aparece en lugar de datos: logout + re-login para regenerar tokens con scope webmasters
3. Claude Code: conectar GA4 en la misma portada (snapshot + KPIs análogos a GSC)

### Sesión 7 — 2026-05-12
**Participantes:** Jorge + Claude Code
**Resultado:** ✅ Login en producción operativo. Fase 1 completa.

**Cronología de bugs resueltos:**

1. **ESLint: tipo `Function` en route handler** — El debug wrapper temporal `wrappedHandler` usaba `as Function`, rechazado por `@typescript-eslint/no-unsafe-function-type`. Revertido al patrón estándar `export { handler as GET, handler as POST }`.

2. **Build falla en "Collecting page data"** — `clientes/page.tsx` y `clientes/[id]/page.tsx` llaman Prisma en Server Components. Next.js las pre-renderiza en build time cuando BD no está accesible. Fix: `export const dynamic = "force-dynamic"`. Adicionalmente, `redis.ts` se importa transitivamente desde los providers de GSC/GA4, causando ECONNREFUSED en build. Fix: `lazyConnect: true` en ioredis. Dockerfile actualizado con ARG → ENV placeholders antes del `npm run build`.

3. **OAuthCallbackError: "State cookie was missing"** — Diagnóstico inicial apuntaba a SameSite/cookies, pero el bug real era diferente. Con `session.strategy: "database"` (default con PrismaAdapter), la cookie `session-token` contiene un UUID opaco, no un JWT. `next-auth/middleware` llama internamente a `getToken()` que solo sabe decodificar JWTs — al recibir un UUID falla silenciosamente y redirige a `/login` aunque la sesión esté válida en la tabla Session de Postgres. Fix definitivo: `session.strategy: "jwt"` en authOptions. El callback `jwt` persiste `id` y `role` en el token; el callback `session` los lee desde el token (no desde BD). PrismaAdapter se mantiene para persistir User y Account.

**Aprendizajes para futuras sesiones:**
- `next-auth/middleware` en Next.js App Router requiere siempre `strategy: "jwt"` aunque se use PrismaAdapter
- Páginas server que tocan Prisma o Redis siempre necesitan `export const dynamic = "force-dynamic"` para builds Docker
- El dominio es `clicksociety.com.mx`, no `clicksociety.mx`
- Easypanel: `updateBuild` payload correcto es `{ build: { type: "dockerfile" } }` (no `{ type: "... "}` al nivel raíz)

### Sesión 6 — 2026-05-12
**Participantes:** Jorge + Claude Code
**Duración:** ~3h
**Trabajo realizado:**
- Reporte de estado post-saturación del VPS (Playwright consumía demasiada RAM)
- Setup Easypanel completado 100% vía API tRPC (sin Playwright):
  - Servicios `cerebro-seo-redis` y `cerebro-seo` (App) creados
  - Variables de entorno aplicadas (DATABASE_URL con password real CerebroClick2026#)
  - Dominio `apps-cerebro-seo.6lk5jx.easypanel.host` puerto corregido 80→3000 vía `domains.updateDomain`
  - Dominio `seo.clicksociety.mx` agregado vía `domains.createDomain`
  - Build type `dockerfile` configurado vía `services.app.updateBuild` con payload `{build:{type:"dockerfile"}}`
  - Source GitHub configurado vía `services.app.updateSourceGithub` con campo `path:"/"`
- Fix build Docker: `src/env.ts` agrega guard `SKIP_ENV_VALIDATION=1` — `envSchema.parse` fallaba en build time sin env vars
- Fix Dockerfile: `RUN SKIP_ENV_VALIDATION=1 npm run build` (var solo en ese RUN, no en imagen)
- Fix `startup.mjs`: `node_modules/.bin/prisma` en vez de `npx prisma` (más robusto en producción)
- Deploy exitoso: HTTP 200 en `https://apps-cerebro-seo.6lk5jx.easypanel.host`
- BD `cerebro_seo` creada automáticamente por `startup.mjs`, migraciones aplicadas

**Verificación final:**
- `curl -I https://apps-cerebro-seo.6lk5jx.easypanel.host` → `HTTP/2 307` (NextAuth redirect a /signin — correcto)
- `curl /api/auth/providers` → `{"google":{"id":"google",...,"callbackUrl":"https://seo.clicksociety.mx/api/auth/callback/google"}}`

**Hallazgos técnicos (nuevos):**
- `domains.updateDomain` y `domains.createDomain` requieren `composeService: ""` (no `null`) en el payload
- `services.app.updateBuild` requiere payload `{build:{type:"dockerfile"}}` (objeto anidado), NO `{type:"dockerfile"}` al nivel raíz
- `services.app.updateSourceGithub` requiere campo `path:"/"` obligatorio
- `services.app.updateBuild` requiere que la fuente ya esté configurada (`updateSourceGithub` primero)
- `inspectProject` (no `inspectService`) es el endpoint correcto para verificar `build` y `source`
- Node.js fetch en procesos background del sandbox no tiene acceso de red al VPS — usar curl o scripts en foreground

**Pendiente al cerrar:**
- DNS `seo.clicksociety.mx` → `76.13.121.6` (acción de Jorge)
- Google OAuth redirect URI en Google Console (acción de Jorge)
- Logout+login en producción para scopes GSC/GA4 (acción de Jorge)
- Seed de clientes desde Notion (compartir BD primero)

### Sesión 5 — 2026-05-11
**Participantes:** Jorge + Claude Code
**Duración:** ~2h
**Trabajo realizado:**
- BLOQUE A: `notion-direct.ts` + `scripts/seed-clients.ts` listos; bloqueado por permisos de Notion
- BLOQUE B: Conexión GSC completa — `auth.ts`, `google-oauth.ts`, `google-search-console.ts`; portada muestra datos reales o fallback
- BLOQUE C: Conexión GA4 completa — `google-analytics-4.ts`; portada muestra KPI cards de Analytics orgánico
- Login simplificado: eliminado magic link y EmailProvider
- Build de producción corregido: `tailwind.config.ts` con colores shadcn, `globals.css` sin `outline-ring/50`
- Commit y push: 17 archivos, 1200 inserciones → `jorgeruiz/cerebro-seo` main
- BLOQUE D parcial: confirmado que no hay servicio cerebro-seo en Easypanel; servicio no puede crearse vía API — requiere UI de Easypanel

**Hallazgos técnicos:**
- Easypanel tRPC: rutas correctas son `services.app.xxx`, no `app.xxx`
- Easypanel no tiene API para crear servicios — solo el wizard de la UI web
- `@notionhq/client` v5: `databases.query` → `dataSources.query` (migración de API)
- Cerebro-web en Easypanel usa `autoDeploy: false` — los deploys se hacen manual o vía token
- Easypanel no permite crear proyectos nuevos en el plan actual — cerebro-seo irá en el proyecto `apps`

**Pendiente al cerrar:**
- 4 acciones manuales de Jorge (ver §10)

### Sesión 4 — 2026-05-10
**Participantes:** Jorge + Claude Code
**Duración:** ~1h
**Trabajo realizado:**
- OrbStack instalado y corriendo — reemplaza Docker Desktop (que no abre en MacBook Air M4 / macOS Tahoe 26.2)
- `docker compose up -d` ejecutado — postgres:16-alpine y redis:7-alpine corriendo (healthy, puertos 5432 y 6379)
- `prisma migrate dev --name init` ejecutado con DATABASE_URL en el entorno — migración `20260510075453_init` aplicada exitosamente
- 21 tablas creadas (Client, Site, MonthlyCycle, Task, Hypothesis, Keyword, KeywordRanking, Competitor, Audit, Backlink, PageMetric, Insight, TimelineEvent, AiSearchVisibility, ClientUser, ApiUsage, JobLog, User, Account, Session, VerificationToken + _KeywordToTask join table)
- `prisma generate` ejecutado — Prisma Client v5.22 generado
- Prisma Studio arranca sin error en localhost:5555
- `npm run dev` arranca sin errores — 307 redirect a `/api/auth/signin` (middleware NextAuth funcionando correctamente)
- Script `validate-dataforseo.ts` re-ejecutado con BD disponible — 15 queries, $0.225 USD, 15 rows en ApiUsage

**Hallazgo técnico:**
- `npx prisma migrate dev` requiere DATABASE_URL en el entorno del proceso, no solo en `.env.local` (que Next.js carga automáticamente pero Prisma CLI no). Workaround: `DATABASE_URL="..." npx prisma ...` o equivalente.

**Resultados validación DataForSEO (segunda ejecución):**
- Molino Azteca: posiciones similares (#9, not_in_top_100, #25, #31, #6) — variación normal de ~5 posiciones vs Sesión 3
- RFN y Quicsa: siguen en not_in_top_100 — confirma que genuinamente no rankean para esas keywords

**Pendiente para próxima sesión:**
- Comparar `validation-report.md` contra GSC de los 3 clientes
- Implementar conexión GSC y GA4 con datos reales en portada del cliente
- Deploy inicial Easypanel + DNS `seo.clicksociety.mx`

### Sesión 3 — 2026-05-07/08
**Participantes:** Jorge + Claude Code (autónoma nocturna) + Claude (Project, planeación)
**Duración:** ~6h en chat de Project + sesión nocturna de Code parcial
**Trabajo realizado:**
- Cuenta DataForSEO creada, $50 depositados, credenciales generadas, llamada SERP de prueba exitosa
- Google OAuth Client ID nuevo creado dedicado a Cerebro SEO
- `.env.local` completo creado con todas las credenciales
- Decisión de scope mayor: Cerebro SEO 100% interno, sin vista cliente/magic link/Fase 5
- Tesis del producto reformulada: contexto > métricas
- Repo `cerebro-seo` creado en GitHub bajo cuenta personal `jorgeruiz`
- Sesión nocturna de Code: git init + primer commit + push (58 archivos), `docker-compose.yml` creado, provider layer implementado, script de validación creado y ejecutado (15 queries, $0.228 USD sin BD)

**Bloqueador encontrado:**
- Docker Desktop no abre en MacBook Air M4 con macOS Tahoe 26.2. Resuelto en Sesión 4 con OrbStack.

### Sesión 2 — 2026-05-07
**Participantes:** Jorge + Claude Code
**Duración:** ~3h
**Trabajo realizado:**
- Diseño del sistema de multiagentes (blueprint aprobado): 9 agentes, 3 queues BullMQ, prompt caching 3 bloques, estimación costos Claude ~$9-11 USD/mes para 10 clientes
- Implementación infraestructura de jobs: `queues.ts`, `base-worker.ts`, `insights-processor.ts`, `insights-worker.ts`, `schedulers.ts`, `init.ts`
- Fase 1 Foundation: Next.js 14, Prisma schema completo, auth Google OAuth, layout sidebar, login, listado clientes, wizard 3-pasos, vista detalle con gráfica mock y módulos placeholder
- Decisiones técnicas: Prisma 7→5, shadcn base-nova (asChild no disponible), tRPC vs REST clarificado

### Sesión 1 — 2026-05-07
**Participantes:** Jorge + Cerebro (Project)
**Duración:** ~1h
**Decisiones:**
- Concepto general aprobado. DataForSEO como provider primario. Ubersuggest descartado.
- 9 módulos del panel, ciclo mensual como entidad, hipótesis verificables, AI Search Visibility
- Documentación base creada: todos los markdowns de planning

---

## 9. Información operativa

- **Easypanel VPS:** http://76.13.121.6:3000 — `jorge.arm@gmail.com` / `ClickSociety12#`
- **GitHub repo:** https://github.com/jorgeruiz/cerebro-seo (privado)
- **URL producción:** `https://seo.clicksociety.com.mx` (activo, login verificado)

### Credenciales disponibles (en `.env.local`)
- ✅ DataForSEO: cuenta activa, $50 depositados, ~$49.55 restantes (−$0.228 Sesión 3 −$0.225 Sesión 4)
- ✅ Google OAuth Client ID dedicado a Cerebro SEO
- ✅ Anthropic API key (copiada de Cerebro)
- ✅ Notion API key (copiada de Cerebro)
- ✅ NEXTAUTH_SECRET generado
- ✅ CEREBRO_INTERNAL_SECRET generado
- ❌ PageSpeed Insights API key: pendiente generar en Fase 2

### Comandos para desarrollo local (con OrbStack corriendo)

```bash
# Levantar servicios
docker compose up -d

# Migración (requiere DATABASE_URL explícito en CLI)
DATABASE_URL="postgresql://cerebro:cerebro@localhost:5432/cerebro_seo" npx prisma migrate dev --name nombre

# Generar cliente Prisma
DATABASE_URL="postgresql://cerebro:cerebro@localhost:5432/cerebro_seo" npx prisma generate

# Prisma Studio
DATABASE_URL="postgresql://cerebro:cerebro@localhost:5432/cerebro_seo" npx prisma studio

# App
npm run dev
```

---

## 10. Próximos pasos — Sesión 8

### Para Jorge (antes de la próxima sesión de Code)
1. **Tokens GSC/GA4:** Hacer logout y volver a entrar en `https://seo.clicksociety.com.mx` para que la app guarde los access/refresh tokens de `jorge@clicksociety.com.mx`. Sin esto, la portada de cada cliente mostrará fallback en lugar de datos reales.
2. **Validar DataForSEO:** Revisar `validation-report.md` en la raíz del proyecto. Comparar posiciones de Molino Azteca, RFN y Quicsa vs lo que muestra Google Search Console para esas mismas keywords. Confirmar si los datos son confiables antes de Fase 2.
3. **Notion:** Compartir BD "Clientes Actuales" con la integración (ID: `32b0a146-5e52-81f9-8509-0027c0a09cd7`) para poder correr el seed.

### Para Claude Code (Sesión 9)
1. Validación GSC con datos reales de Molino Azteca (una vez Jorge confirme que la portada muestra datos)
2. GA4 snapshot en la misma portada (28d con delta vs período anterior, análogo a GscSnapshotCards)
3. Refinar UX de la portada según feedback de Jorge con datos reales
4. Decidir si Sesión 9 incluye Módulo Términos de búsqueda (GSC) o foco en validación

---

## 10.1 Notion — Compartir BD con integración (referencia)
1. Abrir Notion → BD "Clientes Actuales"
2. Click en "..." → Share → Add connections → buscar integración "Claude" o "Cerebro"
3. ID integración: `32b0a146-5e52-81f9-8509-0027c0a09cd7`
4. Una vez compartida, ejecutar el seed:
   ```bash
   DATABASE_URL="postgresql://cerebro:cerebro@localhost:5432/cerebro_seo" \
   npx tsx scripts/seed-clients.ts
   ```
5. Verificar que los campos GSC/GA4 se mapearon correctamente (la BD puede tener nombres de columna distintos).

### 10.2 Easypanel — Setup de cerebro-seo

**Entrar a:** http://76.13.121.6:3000 → proyecto `apps`

**Paso 1: Crear servicio Redis** (click en + → Redis)
- Nombre: `cerebro-seo-redis`
- Una vez creado, anota la URL interna: `redis://cerebro-seo-redis:6379`

**Paso 2: Crear base de datos** para cerebro-seo
- Opción A: Usar el servicio `cerebro-db` existente
  - Acceder a pgWeb: https://apps-cerebro-db-pgweb.6lk5jx.easypanel.host
  - Crear database `cerebro_seo` (SQL: `CREATE DATABASE cerebro_seo;`)
  - DATABASE_URL producción: `postgresql://cerebro:{PASS}@cerebro-db:5432/cerebro_seo`
- Opción B: Crear un servicio Postgres nuevo → nombre `cerebro-seo-db`
  - DATABASE_URL: `postgresql://{user}:{pass}@cerebro-seo-db:5432/cerebro_seo`

**Paso 3: Crear servicio App** (click en + → App)
- Nombre: `cerebro-seo`
- Fuente: GitHub → `jorgeruiz/cerebro-seo` → branch: `main`
- Build: Dockerfile
- Puerto: 3000

**Paso 4: Variables de entorno** del servicio `cerebro-seo`:
```env
DATABASE_URL=postgresql://cerebro:{PASS}@cerebro-db:5432/cerebro_seo
REDIS_URL=redis://cerebro-seo-redis:6379
NEXTAUTH_URL=https://seo.clicksociety.mx
NEXTAUTH_SECRET={mismo que local o generar nuevo}
GOOGLE_CLIENT_ID={de .env.local}
GOOGLE_CLIENT_SECRET={de .env.local}
DATAFORSEO_LOGIN={de .env.local}
DATAFORSEO_PASSWORD={de .env.local}
ANTHROPIC_API_KEY={de .env.local}
NOTION_API_KEY={de .env.local}
```

**Paso 5: Dominio**
- En el servicio `cerebro-seo`: Domains → Add → `seo.clicksociety.mx`
- HTTPS se configura automáticamente via Let's Encrypt

**Paso 6: Primer deploy**
- Click "Deploy" en el servicio
- Observar logs hasta que diga "Ready on port 3000"
- Después del primer deploy exitoso, ejecutar la migración de Prisma en producción:
  - En la terminal del servicio (o via SSH al VPS): `npx prisma migrate deploy`

### 10.3 DNS
Agregar en tu registrador de dominios:
```
Tipo: A
Nombre: seo (o seo.clicksociety.mx)
Valor: 76.13.121.6
TTL: 300
```

### 10.4 Google OAuth Console
URL: https://console.developers.google.com → credenciales → tu OAuth Client ID de Cerebro SEO

Agregar en "Authorized redirect URIs":
```
https://seo.clicksociety.mx/api/auth/callback/google
```

### 10.5 Primera sesión en producción
1. Abrir `https://seo.clicksociety.mx`
2. Hacer login con Google (`jorge.arm@gmail.com`)
3. **¡Importante!** Google pedirá autorización a GSC y GA4 — aceptar TODOS los permisos
4. Si ya tenías sesión anterior sin esos scopes, cerrar sesión primero y volver a entrar
5. Después del login con nuevos scopes, los datos reales de GSC/GA4 deberían aparecer en la portada de cada cliente

---

## 11. Métricas de éxito

**Internas (Click Society):**
- Reducción de horas/mes de reporting manual: meta -50%
- Hipótesis validadas por mes: meta ≥ 60%
- Costo de stack SEO: meta < $50 USD/mes con 10 clientes

**Producto:**
- Tiempo de generación de reporte mensual: meta < 5 minutos
- Uptime: meta > 99%
- Costo DataForSEO por cliente/mes: meta < $5 USD
