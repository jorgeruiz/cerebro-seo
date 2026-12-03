import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notion-direct", async (orig) => {
  const actual = await orig<typeof import("@/lib/notion-direct")>();
  return { ...actual, getClientsFromNotion: vi.fn() };
});
vi.mock("@notionhq/client", () => ({ Client: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    client: {
      findUnique: vi.fn(),
      create: vi.fn().mockResolvedValue({ id: "new1" }),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    site: { create: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/server/jobs/schedulers", () => ({ registerClientJobs: vi.fn() }));
vi.mock("@/server/jobs/queues", () => ({ dataCollectionQueue: { add: vi.fn() } }));

import { normalizeFramework, parseGithubRepo, getClientsFromNotion } from "@/lib/notion-direct";
import { syncClientsFromNotion } from "@/lib/notion-client-sync";
import { prisma } from "@/lib/db";
import { registerClientJobs } from "@/server/jobs/schedulers";
import { dataCollectionQueue } from "@/server/jobs/queues";

const base = {
  notionPageId: "p1", name: "Click Society", domain: "clicksociety.com.mx",
  siteUrl: "https://clicksociety.com.mx", estado: "Activo" as const,
  gscProperty: "https://www.clicksociety.com.mx/", ga4PropertyId: "372902845",
  services: ["seo"], framework: "nextjs", githubRepo: "jorgeruiz/click-society-web",
  vercelProjectId: null,
};

describe("normalizeFramework", () => {
  it.each([["Next.js", "nextjs"], ["Next JS", "nextjs"], ["NEXTJS", "nextjs"], ["WordPress", "wordpress"], ["WP", "wordpress"], ["Shopify", "custom"], ["", null], [undefined, null]])(
    "%s → %s", (raw, expected) => expect(normalizeFramework(raw as string | undefined)).toBe(expected),
  );
});

describe("parseGithubRepo", () => {
  it.each([
    ["https://github.com/jorgeruiz/click-society-web.git", "jorgeruiz/click-society-web"],
    ["github.com/jorgeruiz/quicsa-web/", "jorgeruiz/quicsa-web"],
    ["jorgeruiz/cerebro-seo", "jorgeruiz/cerebro-seo"],
    ["no es repo", null],
  ])("%s → %s", (raw, expected) => expect(parseGithubRepo(raw)).toBe(expected));
});

describe("syncClientsFromNotion", () => {
  beforeEach(() => vi.clearAllMocks());

  it("cliente existente con Site incompleto → llena GSC/GA4/repo, plataforma NEXTJS y encola snapshot", async () => {
    vi.mocked(getClientsFromNotion).mockResolvedValue([base]);
    vi.mocked(prisma.client.findUnique).mockResolvedValue({
      id: "c1", status: "ACTIVE", services: ["seo"], domain: "clicksociety.com.mx",
      sites: [{ id: "s1", url: "https://clicksociety.com.mx", platform: "OTRO", githubRepo: null, gscProperty: null, ga4Property: null, vercelProjectId: null }],
    } as never);

    const r = await syncClientsFromNotion({ deactivateMissing: false });

    const data = vi.mocked(prisma.site.update).mock.calls[0][0].data;
    expect(data).toMatchObject({
      platform: "NEXTJS", gscProperty: base.gscProperty, ga4Property: "372902845", githubRepo: "jorgeruiz/click-society-web",
    });
    expect(dataCollectionQueue.add).toHaveBeenCalledWith("dashboard:snapshot", { clientId: "c1" });
    expect(r.snapshotsQueued).toBe(1);
    expect(prisma.client.updateMany).not.toHaveBeenCalled();
  });

  it("no sobrescribe GSC/GA4/repo locales ya configurados", async () => {
    vi.mocked(getClientsFromNotion).mockResolvedValue([base]);
    vi.mocked(prisma.client.findUnique).mockResolvedValue({
      id: "c1", status: "ACTIVE", services: ["seo"], domain: "x",
      sites: [{ id: "s1", url: "https://clicksociety.com.mx", platform: "NEXTJS", githubRepo: "otro/repo", gscProperty: "sc-domain:clicksociety.com.mx", ga4Property: "1", vercelProjectId: "v" }],
    } as never);

    await syncClientsFromNotion({ deactivateMissing: false });
    const data = vi.mocked(prisma.site.update).mock.calls[0]?.[0].data ?? {};
    expect(data).not.toHaveProperty("gscProperty");
    expect(data).not.toHaveProperty("ga4Property");
    expect(data).not.toHaveProperty("githubRepo");
    expect(dataCollectionQueue.add).not.toHaveBeenCalled();
  });

  it("cliente existente sin Site → se crea el Site", async () => {
    vi.mocked(getClientsFromNotion).mockResolvedValue([base]);
    vi.mocked(prisma.client.findUnique).mockResolvedValue({ id: "c1", status: "ACTIVE", services: ["seo"], domain: "x", sites: [] } as never);

    const r = await syncClientsFromNotion({ deactivateMissing: false });
    expect(prisma.site.create).toHaveBeenCalledWith({ data: expect.objectContaining({ clientId: "c1", platform: "NEXTJS", gscProperty: base.gscProperty }) });
    expect(r.sitesCreated).toBe(1);
  });

  it("cliente nuevo activo → registra jobs", async () => {
    vi.mocked(getClientsFromNotion).mockResolvedValue([base]);
    vi.mocked(prisma.client.findUnique).mockResolvedValue(null);

    await syncClientsFromNotion({ deactivateMissing: true });
    expect(registerClientJobs).toHaveBeenCalledWith("new1", ["seo"]);
    expect(prisma.client.updateMany).toHaveBeenCalled();
  });

  it("Notion vacío → lanza error y no desactiva nada", async () => {
    vi.mocked(getClientsFromNotion).mockResolvedValue([]);
    await expect(syncClientsFromNotion({ deactivateMissing: true })).rejects.toThrow();
    expect(prisma.client.updateMany).not.toHaveBeenCalled();
  });
});
