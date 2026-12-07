# CLAUDE.md — Instrucciones para Claude Code en Cerebro SEO

> Este documento le dice a Claude Code cómo trabajar en este proyecto. Léelo al inicio de cada sesión.

---

## Contexto del proyecto

Cerebro SEO es una aplicación SEO **100% interna** para Click Society, agencia de marketing digital en Monterrey. Es **hermana** de Cerebro (también de Click Society): comparte branding, stack, y se integra fuerte con ella, pero es un repo, BD y deploy separados.

**Tesis del producto:** Cerebro SEO no compite en métricas SEO crudas — compite en CONTEXTO. Cruza datos SEO (DataForSEO, GSC, GA4) con Notion (clientes, tareas, estrategia, bitácora) y Cerebro web (análisis, conversaciones, hipótesis) en una sola pantalla por cliente.

**Antes de tocar código, lee siempre:**
1. `project_state.md` — estado vivo del proyecto, qué se ha hecho, qué sigue
2. `project_spec.md` — visión y módulos
3. `architecture.md` — stack, modelo de datos, decisiones técnicas
4. `integration_cerebro.md` — cómo se conecta con Cerebro
5. `api_providers.md` — referencia de APIs externas

---

## Stack y convenciones

- **Next.js 14 App Router + TypeScript estricto.** No usar pages router.
- **Prisma v5 + PostgreSQL.** Migraciones siempre con `prisma migrate dev --name descriptive_name`. Nunca `prisma db push` en producción. No actualizar a Prisma 7 — tiene breaking changes incompatibles.
- **tRPC para APIs internas.** REST exclusivamente para: (a) webhooks de proveedores externos, (b) endpoints públicos de NextAuth (`/api/auth/*`), (c) bridge interno con Cerebro vía shared secret. El endpoint `POST /api/clientes` es temporal — migrar a `clientesRouter` tRPC en Fase 2.
- **TailwindCSS + shadcn/ui (estilo `base-nova`).** No agregar otros sistemas de UI. La versión instalada usa `@base-ui/react` (no Radix UI) — el patrón `asChild` **no existe**. Para links con apariencia de botón, usar `buttonVariants({ variant })` directamente en un `<Link>` de Next.js.
- **Recharts para gráficas.** Mismo que Cerebro.
- **NextAuth v4 con Google OAuth.** Solo equipo interno (ADMIN/EDITOR). Sin magic link, sin acceso de usuarios externos.
- **BullMQ + Redis para jobs en background.** Crawls y trackings van por aquí, nunca en el request HTTP.
- **Worker de Plan Mensual es un servicio separado.** El proceso web SOLO encola jobs en `plan-task-execution`. El worker (`src/worker/plan-runner.ts`) corre como otro servicio en Easypanel (Dockerfile.worker). Ningún código del proceso web importa ni ejecuta agentes de Claude Agent SDK.

### Convenciones de código
- Componentes React: PascalCase, un componente por archivo.
- Hooks: `useNombreCamelCase` en `/src/hooks/`.
- Server actions: prefijo `action` (ej: `actionCreateClient`).
- Routers tRPC: agrupados por dominio en `/src/server/trpc/routers/`.
- Variables de entorno: validadas con Zod en `/src/env.ts` al inicio de la app.
- Jamás hardcodear claves o secrets. Todo en `.env.local`.

### Branding visual
- Gradiente principal: `from-[#6366f1] via-[#3b82f6] to-[#ec4899]`
- Componentes shadcn instalados según se necesiten: `npx shadcn@latest add [componente]` (el paquete correcto es `shadcn`, no `shadcn-ui`)
- Light mode primario, dark mode futuro (no v1)

---

## Setup local con Docker

El entorno de desarrollo usa Docker para PostgreSQL y Redis. Easypanel es **solo para producción**.

### docker-compose.yml (ya existe en la raíz del proyecto)

```yaml
version: '3.8'
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: cerebro
      POSTGRES_PASSWORD: cerebro
      POSTGRES_DB: cerebro_seo
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"

volumes:
  postgres_data:
```

### Variables de entorno para desarrollo local (en `.env.local`)

```bash
DATABASE_URL="postgresql://cerebro:cerebro@localhost:5432/cerebro_seo"
REDIS_URL="redis://localhost:6379"
```

### Secuencia de setup inicial (primera vez)

```bash
# 1. Levantar servicios
docker compose up -d

# 2. Verificar que están corriendo
docker compose ps

# 3. Primera migración — Prisma CLI necesita DATABASE_URL explícito (no lee .env.local)
DATABASE_URL="postgresql://cerebro:cerebro@localhost:5432/cerebro_seo" npx prisma migrate dev --name init

# 4. Generar cliente Prisma
DATABASE_URL="postgresql://cerebro:cerebro@localhost:5432/cerebro_seo" npx prisma generate

# 5. Arrancar app (Next.js sí carga .env.local automáticamente)
npm run dev
```

> **Nota:** `npx prisma migrate dev`, `npx prisma generate` y `npx prisma studio` requieren que `DATABASE_URL` esté en el entorno del proceso. Next.js carga `.env.local` automáticamente, pero la CLI de Prisma no. Siempre pasar la variable inline o exportarla antes.

### Troubleshooting — Si Docker Desktop no arranca

En algunos Macs (especialmente MacBook Air M4 con macOS Tahoe 26+ y Apple Silicon reciente), Docker Desktop puede no abrir correctamente. Síntomas comunes:
- Dar click a Docker.app y no se genera ningún proceso visible.
- La ballena nunca aparece en la barra de menú.
- No hay mensaje de error visible.

#### Alternativa recomendada: OrbStack

OrbStack es un reemplazo nativo de Mac para Docker Desktop. Compatible 100% con `docker-compose.yml` y todos los comandos de Docker.

Instalación:
1. Descargar de https://orbstack.dev
2. Mover a Aplicaciones, abrir, dar permisos de admin.
3. En el setup inicial, seleccionar solo **Docker** (no Linux Machines ni Kubernetes).
4. Verificar:
   ```bash
   docker --version
   docker ps
   ```

Una vez OrbStack está corriendo, el `docker-compose.yml` del proyecto funciona idéntico — los servicios postgres y redis levantan con `docker compose up -d` sin ningún cambio.

#### Alternativa secundaria: Postgres y Redis nativos con Homebrew

Si OrbStack también falla, instalar directamente con Homebrew:

```bash
brew install postgresql@16
brew install redis
brew services start postgresql@16
brew services start redis

# Crear el usuario y la base de datos
psql postgres -c "CREATE USER cerebro WITH PASSWORD 'cerebro';"
psql postgres -c "CREATE DATABASE cerebro_seo OWNER cerebro;"

# Verificar conexión
psql postgresql://cerebro:cerebro@localhost:5432/cerebro_seo -c "SELECT 1"
```

En este caso, el `docker-compose.yml` no se usa en local (solo serviría para referencia). `DATABASE_URL` y `REDIS_URL` en `.env.local` siguen apuntando a `localhost` con los puertos default (5432 y 6379) — no hay que cambiarlos.

---

## Cómo trabajar con este proyecto

### Al iniciar sesión:
1. Lee `project_state.md` para saber dónde se quedó el trabajo.
2. Confirma qué fase y qué tareas del backlog se van a abordar.
3. Si hay decisiones pendientes que bloquean, pregunta antes de codear.

### Al hacer cambios:
1. **Migraciones de BD:** siempre con nombre descriptivo. Nunca `prisma db push` en producción.
2. **Tests:** escribir tests para lógica de auth, autorización, y provider layer. UI puede ir sin tests inicialmente.
3. **Commits:** mensaje en español, conciso. Formato: `tipo: descripción` (ej: `feat: vista detalle de cliente con grafica principal`).
4. **No tocar código de otra fase sin avisar.** Si estás en Fase 1 y necesitas algo de Fase 3, pregunta.

### Al cerrar sesión:
1. Actualiza `project_state.md`:
   - Marca tareas completadas
   - Anota decisiones tomadas con fecha
   - Documenta bloqueadores nuevos
   - Agrega entrada en bitácora de sesiones
2. Si se tomaron decisiones técnicas relevantes, actualiza también `architecture.md`.
3. Si se cambió algo del producto, actualiza `project_spec.md`.

---

## Plugin de WordPress

El código fuente del plugin (`clicksociety-cerebro-connector`) **vive únicamente en cerebro-web**:
```
cerebro-web/wordpress-plugin/clicksociety-cerebro-connector/
  clicksociety-cerebro-connector.php   ← plugin principal (v1.6.1+)
  includes/class-cerebro-wp-v160.php   ← endpoints Elementor Pro write
  CHANGELOG.md
  README.md
```

**No editar ni crear código PHP del plugin en este repo.** La carpeta `plugin/` fue eliminada en octubre 2026.
- El ZIP se genera on-the-fly en `/api/wp-plugin/download` (no se commitea nunca).
- El auto-updater en el plugin consulta `CSCC_UPDATE_URL` (apps-cerebro-web.easypanel.host).
- Para cambios al plugin: editar en cerebro-web, deployar, y WP detecta la nueva versión automáticamente.

---

## Patrones de Cerebro a reutilizar

Cerebro ya resolvió varios problemas. Antes de inventar, revisar cómo se hizo allá:

- **Auth con Google OAuth + roles ADMIN/EDITOR:** ya implementado en Cerebro SEO (copiar de ahí, no de Cerebro).
- **Conexión con Search Console y GA4:** ya hay clientes implementados en Cerebro, exportar como librería compartida o copiar. Google OAuth Client ID ya está creado y configurado en `.env.local`.
- **Conexión con Notion:** patrones documentados (UUID sin dashes en filtros, filtrar por "Estado", etc.).
- **Sistema de tareas y estrategias mensuales:** Cerebro ya tiene `crear_estrategia`, `guardar_estrategia`, `cerrar_mes`. Cerebro SEO consume estos a través del bridge REST.

---

## Reglas críticas

### Build antes de cada push — regla permanente
**Antes de cada push a main, los dos comandos deben pasar sin errores:**
1. `SKIP_ENV_VALIDATION=1 npm run build` — es lo que corre Docker en producción. Valida tipos en código de producción (no tests).
2. `npx next lint` — ya lo corre el pre-push hook.

**Vitest NO valida tipos.** Un test puede pasar con `any` o con propiedades faltantes. El build de producción sí valida tipos estrictos. Si lint y tests pasan pero el build falla, el deploy se rompe.

Errores comunes que solo el build atrapa:
- `Map.entries()` spread sin `Array.from()` (target ES5)
- Campos requeridos faltantes en `prisma.*.create()` (`order`, `prompt`)
- Filtros JSON de Prisma (`{ not: null }` → `{ NOT: { field: { equals: Prisma.DbNull } } }`)
- `select` con campos que no existen en el modelo
- Imports de funciones inexistentes (`getAiQueue` vs `decomposeQueue`)
- Componentes creados pero no importados en ninguna página (huérfanos)

### Verificación en producción — regla permanente
**Un punto no está "hecho" hasta verificarlo en la UI de producción.** Al reportar cada feature o fix:
- Confirmar que el deploy pasó (Easypanel muestra el build exitoso).
- Verificar que la página renderiza sin errores del servidor.
- Si un componente nuevo (panel, editor, sección) se creó, confirmar que aparece en la ruta correcta.
- Si es un cambio en el prompt del análisis, correr un análisis nuevo y verificar que el output refleja los cambios.

### Secretos — regla permanente e incondicional
**NUNCA imprimir en chat, reportes, tablas, comandos de ejemplo ni ninguna salida de texto:**
- Valores de API keys, tokens de acceso o autenticación
- Contraseñas, secrets, valores de variables de entorno sensibles
- URLs de webhooks (contienen tokens embebidos)
- Cualquier credencial de cualquier servicio

Siempre referirse a ellos por **nombre de variable** (ej: `EASYPANEL_DEPLOY_WEB`, `ANTHROPIC_API_KEY`).
Esta regla aplica incluso si el valor ya fue expuesto antes en la sesión, incluso en bloques de código,
incluso en tablas de configuración, incluso si el usuario lo solicita explícitamente.
Si necesitas mostrar una URL de webhook de ejemplo, usa `<EASYPANEL_DEPLOY_WEB>` como placeholder.

### Seguridad
- **Cliente A nunca debe ver datos de Cliente B.** Toda query de Prisma filtra por `clientId` derivado de la sesión. Nunca confiar en `clientId` que venga del request.
- **Secrets nunca en commits.** Usar `.env.local`, verificar que está en `.gitignore` (excluido como `.env*.local`).

### Costos
- **Cada llamada a DataForSEO se loggea en `ApiUsage`** con costo y `clientId`.
- **Cache agresivo:** antes de llamar a DataForSEO, verificar Redis. TTLs en `architecture.md`.
- **Standard Queue por default**, Live solo si el usuario lo pidió explícitamente.
- **Nota de costos DataForSEO:** el precio base $0.002/query es para depth:10 (10 resultados). depth:100 cuesta $0.0155/query. Usar la profundidad adecuada al caso de uso.

### Roles y acceso
- **El schema tiene `role UserRole @default(EDITOR)`.** Todo usuario nuevo que haga login via Google OAuth queda como `EDITOR` automáticamente. Si ves que un usuario con acceso legítimo ve la lista de clientes vacía, probablemente su rol es `EDITOR` y `ClientUser` no tiene entradas para ese email. Para promover a ADMIN: `UPDATE "User" SET role='ADMIN' WHERE email='...'` directamente en BD de producción (via Easypanel Console → Sh → node con PrismaClient). No hay UI de gestión de roles en v1.
- **`ClientUser` vacío = EDITOR ve lista vacía.** La tabla `ClientUser` asocia EDITORs con clientes por email. Si está vacía y el usuario es EDITOR, verá cero clientes. Resolver antes de dar acceso al equipo (Félix, Cindy).

### Producción y migraciones
- **Nunca aplicar parches manuales en producción (sed en contenedor, SQL raw sin migración, `prisma generate` en vivo, UPDATE directo a tablas de negocio).** Los parches manuales son efímeros — cualquier restart del servicio los pierde. Si hay urgencia, documentar el parche y regularizarlo vía migración en el siguiente commit.
- **Toda modificación de `schema.prisma` pasa por `prisma migrate dev --name <nombre>` en local** antes de commitearse. Si se aplicó un cambio de schema con SQL raw de emergencia en producción, crear el archivo `migration.sql` con el SQL exacto y registrarlo con `prisma migrate resolve --applied <nombre>` ANTES del siguiente deploy. `startup.mjs` corre `prisma migrate deploy` que es idempotente — si la migración ya está en `_prisma_migrations`, la salta sin re-aplicar el SQL.

### Datos
- **Cliente como entidad:** Notion es source of truth. Cerebro SEO mantiene copia local sincronizada.
- **Tareas y Estrategia:** Notion vía Cerebro. No escribir directo a Notion desde cerebro-seo.
- **Histórico de rankings, audits, backlinks:** Cerebro SEO es source of truth.

### Performance
- **Crawler asíncrono.** Un sitio grande puede tardar minutos. Frontend hace polling.
- **Reportes y análisis con Claude:** asíncronos, encolados en BullMQ.
- **Dashboards renderizan rápido** usando datos pre-calculados, no consultas en tiempo real a APIs externas.

---

## Cuándo PARAR y preguntar

1. Si una decisión va a afectar la estructura del modelo de datos de forma irreversible.
2. Si se va a integrar un proveedor externo no listado en `api_providers.md`.
3. Si una tarea va a costar más de $20 USD en consumo de DataForSEO durante el desarrollo.
4. Si se necesita escribir en Notion (debería pasar por Cerebro).
5. Si el trabajo va a tomar más de un día completo continuo (probable que falte clarificar scope).
6. Si hay conflicto entre lo que dice el spec y lo que pide el usuario en la sesión actual.

---

## Comunicación con Jorge

- **Idioma:** español natural, sin jerga innecesaria.
- **Concisión:** ir al grano. Jorge prefiere prompts copy-paste-ready y batches de cambios.
- **Honestidad técnica:** si algo no es buena idea, decirlo con razones. No ser complaciente.
- **Contexto:** Jorge no es desarrollador full-time pero entiende el stack. No hay que sobre-explicar conceptos básicos, sí explicar trade-offs.

---

## Información operativa

- **Easypanel VPS:** http://76.13.121.6:3000 — credenciales en el password manager.
- **Conexión a Easypanel:** Claude Code conecta vía HTTP API con curl, no SSH.
- **GitHub repo:** `jorgeruiz/cerebro-seo` (privado, bajo cuenta personal `jorgeruiz`). Click Society no usa GitHub Organizations — todos los repos del agency van bajo `jorgeruiz`.
- **Remote URL:** `https://github.com/jorgeruiz/cerebro-seo.git`
- **Subdominio:** `seo.clicksociety.com.mx`.
- **Cerebro:** `cerebro.clicksociety.com.mx` (cuando esté en producción).

---

## Despliegue

### GitHub Actions (automático al pushear a main)
El workflow `.github/workflows/deploy.yml` dispara Easypanel vía webhook. Requiere dos secrets en GitHub:
- `EASYPANEL_DEPLOY_WEB` — webhook URL del servicio cerebro-seo
- `EASYPANEL_DEPLOY_WORKER` — webhook URL del servicio cerebro-seo-worker

Si los secrets no están configurados, el workflow falla con mensaje claro. Para configurarlos: GitHub repo → Settings → Secrets and variables → Actions.

### Despliegue manual (alternativa)
En Easypanel (http://76.13.121.6:3000), ir al servicio y pulsar "Deploy" manualmente.

### Reconciliador de aprobaciones
En el servicio **worker** de Easypanel, la variable `APPROVAL_RECONCILER_DRY_RUN` controla si el reconciliador aplica correcciones:
- `true` (default): solo cuenta y loguea, no escribe en BD.
- `false`: activa las correcciones (mover tareas stuck, crear filas Notion, avisos).

Para activar: cambiar a `APPROVAL_RECONCILER_DRY_RUN=false` en las env vars del servicio worker y redesplegar.

---

## Comandos útiles

```bash
# Setup local (primera vez — con Docker/OrbStack corriendo)
docker compose up -d
npx prisma migrate dev --name init
npm run dev

# Setup git (ya hecho — repo existe en GitHub)
# El repo ya tiene 4 commits. Para clonar en otra máquina:
git clone https://github.com/jorgeruiz/cerebro-seo.git
cp .env.example .env.local  # llenar con credenciales reales

# Trabajo diario
npm run dev
docker compose up -d  # si los servicios no están corriendo

# Crear nueva migración
npx prisma migrate dev --name nombre_descriptivo

# Generar tipos de Prisma
npx prisma generate

# Ver schema de BD
npx prisma studio

# Instalar componente shadcn
npx shadcn@latest add [nombre-componente]

# Ejecutar script de validación DataForSEO
npx tsx scripts/validate-dataforseo.ts

# Lint
npm run lint

# Deploy (Easypanel auto-deploy configurado)
git push origin main
```

---

## Recordatorio final

Este proyecto **NO es un dashboard SEO más**. Es la interfaz ejecutiva del sistema integral de gestión SEO de Click Society. Lo que lo diferencia no son las métricas — es el CONTEXTO: cada dato SEO se muestra junto a la tarea que lo afectaba, la hipótesis que se planteó, y la estrategia del mes que lo priorizó.

Cuando dudes, pregunta:

> ¿Esto que estoy haciendo refuerza la integración Cerebro ↔ Cerebro SEO, o la rompe?

Si la rompe, probablemente estás resolviendo el problema equivocado.
