import { z } from "zod";

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url(),

  // Auth
  NEXTAUTH_SECRET: z.string().min(1),
  NEXTAUTH_URL: z.string().url(),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),

  // Redis
  REDIS_URL: z.string().min(1),

  // DataForSEO
  DATAFORSEO_LOGIN: z.string().min(1),
  DATAFORSEO_PASSWORD: z.string().min(1),

  // Google APIs (PageSpeed solo en Fase 2 crawler)
  GOOGLE_PAGESPEED_API_KEY: z.string().optional(),

  // Anthropic
  ANTHROPIC_API_KEY: z.string().min(1),

  // Notion
  NOTION_API_KEY: z.string().min(1),

  // Cerebro Bridge — URL base de Cerebro web para el cliente HTTP del bridge
  // En producción: https://cerebro.clicksociety.com.mx
  // En dev: http://localhost:3001 (fallback en código si no está definida)
  CEREBRO_API_URL: z.string().url().optional(),
  CEREBRO_INTERNAL_SECRET: z.string().optional(),

  // Storage
  STORAGE_BUCKET: z.string().optional(),
  STORAGE_PROVIDER: z.enum(["r2", "s3"]).optional(),

  // Roles — emails que siempre se promueven a ADMIN en el login.
  // Formato: "jorge@clicksociety.com.mx,otro@clicksociety.com.mx"
  // Si no se define, el rol viene del campo role en la BD (default: EDITOR).
  ADMIN_EMAILS: z.string().optional(),

  // Google Service Token — email del usuario cuyo token OAuth se usa para consultas GSC/GA4.
  // Todos los usuarios del equipo ven los datos con este token compartido.
  GSC_SERVICE_EMAIL: z.string().email().optional(),

  // InsightsAgent — IDs de clientes locales para piloto (separados por coma, sin espacios).
  // Si está definido, el agente solo corre para esos clientes.
  // Si NO está definido, corre para TODOS los clientes con servicio SEO.
  // Ejemplo: "clxyz123abc,clxyz456def,clxyz789ghi"
  INSIGHTS_PILOT_CLIENT_IDS: z.string().optional(),

  // "agent" = planes los crea el agente externo; desactiva análisis→plan y análisis→candidatas.
  // Cualquier otro valor o ausente = flujo legacy (análisis in-app crea planes).
  PLAN_SOURCE: z.enum(["agent", "legacy"]).optional().default("legacy"),

  // Embed token signing — firma tokens de vida corta para embeber reportes en Constructor.
  // Canónico en Bitwarden, sincronizar a .env.local y Easypanel.
  SEO_EMBED_TOKEN_SECRET: z.string().min(1),

  // Internal secret — guard Bearer para endpoints internos (Constructor, Cerebro bridge).
  SEO_INTERNAL_SECRET: z.string().min(1),

  // Agent API — token Bearer para acceso de agentes externos (Grok Bot).
  // Opcional: si no se define, los endpoints /api/agent/* responden 503.
  AGENT_API_TOKEN: z.string().min(32).optional(),

  // Constructor — URL base y secret para el agent chat de cambios.
  CONSTRUCTOR_URL: z.string().url().optional(),
  CONSTRUCTOR_INTERNAL_SECRET: z.string().optional(),

  // Notifications — emails para avisos del reconciliador.
  NOTIFY_JORGE_EMAIL: z.string().email().optional(),
  NOTIFY_FELIX_EMAIL: z.string().email().optional(),

  // Approval reconciler — "false" para activar escrituras, default "true" (dry run).
  APPROVAL_RECONCILER_DRY_RUN: z.string().optional(),
  APPROVAL_STALE_HOURS: z.string().optional(),
  MAX_TASK_ATTEMPTS: z.string().optional(),

  // Node env
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
});

// Durante `npm run build` en Docker las vars de entorno no existen — skip.
// En runtime el contenedor las inyecta y la validación corre normalmente.
export const env =
  process.env.SKIP_ENV_VALIDATION === "1"
    ? (process.env as unknown as z.infer<typeof envSchema>)
    : envSchema.parse(process.env);
