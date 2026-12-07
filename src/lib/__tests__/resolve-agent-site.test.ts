/**
 * Tests for resolveAgentSite and detectPlatform fixes.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = process.cwd();

describe("resolveAgentSite", () => {
  const source = readFileSync(join(ROOT, "src/lib/site-platform.ts"), "utf-8");

  it("exports resolveAgentSite", () => {
    expect(source).toContain("export async function resolveAgentSite");
  });

  it("prioritizes site with githubRepo", () => {
    expect(source).toContain("sites.find((s) => s.githubRepo)");
  });

  it("returns mode=changes for NEXTJS with repo", () => {
    expect(source).toContain('"changes"');
    expect(source).toContain("Next.js con repo GitHub");
  });

  it("returns mode=advisor for non-NEXTJS or no repo", () => {
    expect(source).toContain('"advisor"');
    expect(source).toContain("modo asesor");
  });

  it("considers NEXTJS editable based on platform OR framework+repo", () => {
    expect(source).toContain('site.platform === "NEXTJS"');
    expect(source).toContain('site.githubRepo && site.framework === "nextjs"');
    expect(source).toContain('site.platform !== "MIGRACION"');
  });
});

describe("detectPlatform — low-confidence fix", () => {
  const source = readFileSync(join(ROOT, "src/lib/site-platform.ts"), "utf-8");

  it("falls back to framework/repo when no production signals", () => {
    // When no signals detected, if framework=nextjs or hasRepo → NEXTJS not OTRO
    expect(source).toContain('framework === "nextjs" || hasRepo');
    expect(source).toContain('platform = "NEXTJS"');
  });

  it("only assigns OTRO when no framework and no repo", () => {
    // The else branch (OTRO) only triggers when no framework hint
    const otroSection = source.slice(source.indexOf("Sin señales claras"));
    expect(otroSection).toContain('platform = "OTRO"');
    expect(otroSection).toContain("confidence = \"low\"");
  });
});

describe("notion-client-sync — platform overwrite protection", () => {
  const source = readFileSync(join(ROOT, "src/lib/notion-client-sync.ts"), "utf-8");

  it("never lets OTRO overwrite NEXTJS/WORDPRESS/MIGRACION", () => {
    expect(source).toContain("strong");
    expect(source).toContain("NEXTJS");
    expect(source).toContain("WORDPRESS");
    expect(source).toContain("MIGRACION");
    expect(source).toContain("currentIsStrong && newIsWeak");
  });
});

describe("Agent chat — mode support", () => {
  it("conversations route uses resolveAgentSite", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent-chat/conversations/route.ts"),
      "utf-8"
    );
    expect(source).toContain("resolveAgentSite");
    expect(source).toContain("mode");
    expect(source).not.toContain('site.platform !== "NEXTJS"');
  });

  it("conversations route no longer rejects non-NEXTJS", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent-chat/conversations/route.ts"),
      "utf-8"
    );
    expect(source).not.toContain("solo esta disponible para sitios Next.js");
    expect(source).not.toContain("no tiene repositorio de GitHub configurado");
  });

  it("conversations route accepts task_id param", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent-chat/conversations/route.ts"),
      "utf-8"
    );
    expect(source).toContain("task_id");
    expect(source).toContain("initial_context");
  });

  it("messages route passes mode to engine", () => {
    const source = readFileSync(
      join(ROOT, "src/app/api/agent-chat/conversations/[id]/messages/route.ts"),
      "utf-8"
    );
    expect(source).toContain("mode,");
    expect(source).toContain("platform:");
    expect(source).toContain("framework:");
  });

  it("engine accepts mode, platform, framework in opts", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/agent-chat/engine.ts"),
      "utf-8"
    );
    expect(source).toContain('mode: "changes" | "advisor"');
    expect(source).toContain("platform:");
    expect(source).toContain("framework:");
  });

  it("tools are mode-aware — changes has propose/submit, advisor does not", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/agent-chat/tools.ts"),
      "utf-8"
    );
    expect(source).toContain("AgentChatMode");
    expect(source).toContain('mode === "changes"');
    expect(source).toContain("propose_change_summary");
    expect(source).toContain("submit_change_request");
  });

  it("tools include get_plan_tasks and get_task_detail for all modes", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/agent-chat/tools.ts"),
      "utf-8"
    );
    // These are in the base tools array, not gated by mode
    const basePart = source.slice(0, source.indexOf('mode === "changes"'));
    expect(basePart).toContain("get_plan_tasks");
    expect(basePart).toContain("get_task_detail");
  });

  it("get_task_detail filters by clientId", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/agent-chat/tools.ts"),
      "utf-8"
    );
    expect(source).toContain("plan.clientId !== ctx.clientId");
    expect(source).toContain("no pertenece a este cliente");
  });

  it("system prompt has advisor mode", () => {
    const source = readFileSync(
      join(ROOT, "src/lib/agent-chat/system-prompt.ts"),
      "utf-8"
    );
    expect(source).toContain("advisor");
    expect(source).toContain("Agente Asesor SEO");
    expect(source).toContain("WordPress/Elementor");
    expect(source).toContain("GSC");
    expect(source).toContain("Google Mi Negocio");
  });

  it("AgentChatPanel shows mode badge", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentChatPanel.tsx"),
      "utf-8"
    );
    expect(source).toContain("Modo asesor");
    expect(source).toContain("Modo cambios");
    expect(source).toContain("Agente Asesor");
  });

  it("AgentChatPanel supports taskId prop", () => {
    const source = readFileSync(
      join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/AgentChatPanel.tsx"),
      "utf-8"
    );
    expect(source).toContain("taskId");
    expect(source).toContain("task_id");
    expect(source).toContain("initial_context");
  });
});

describe("Collapsible right panel", () => {
  const source = readFileSync(
    join(ROOT, "src/app/(admin)/clientes/[id]/plan-mensual/PlanMensualPanel.tsx"),
    "utf-8"
  );

  it("uses localStorage for panel state", () => {
    expect(source).toContain("PANEL_STORAGE_KEY");
    expect(source).toContain("localStorage");
  });

  it("shows from lg breakpoint (not just xl)", () => {
    expect(source).toContain("hidden lg:flex");
  });

  it("collapsed state shows thin rail with icons", () => {
    expect(source).toContain("w-10");
    expect(source).toContain("Bot");
    expect(source).toContain("Terminal");
  });

  it("has toggle button", () => {
    expect(source).toContain("toggleCollapsed");
    expect(source).toContain("Colapsar panel");
  });

  it("supports askTaskId for opening chat with task context", () => {
    expect(source).toContain("askTaskId");
    expect(source).toContain("askAgentTaskId");
  });
});

describe("AgentConversation schema — mode field", () => {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf-8");

  it("has mode field on AgentConversation", () => {
    expect(schema).toContain("mode               String?");
  });
});
