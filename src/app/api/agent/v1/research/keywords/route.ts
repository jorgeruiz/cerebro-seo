export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { dataForSeoProvider } from "@/server/providers/dataforseo";

const schema = z.object({
  seeds: z.array(z.string().min(1)).min(1).max(5),
  country: z.string().default("MX"),
  language: z.string().default("es"),
  clientId: z.string().optional(),
  approved: z.literal(true).describe("Research costs credits. Set approved: true to confirm."),
});

const LOCATION_NAME: Record<string, string> = {
  MX: "Mexico", US: "United States", ES: "Spain", AR: "Argentina", CO: "Colombia",
};
const LANGUAGE_NAME: Record<string, string> = {
  es: "Spanish", en: "English",
};

async function handlePost(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { seeds, country, language, clientId } = parsed.data;
  const locationName = LOCATION_NAME[country] ?? "Mexico";
  const languageName = LANGUAGE_NAME[language] ?? "Spanish";

  try {
    const ideas = await dataForSeoProvider.getKeywordIdeas(
      seeds, { limit: 100, locationName, languageName }, clientId
    );

    const questions = await dataForSeoProvider.getQuestionKeywords(
      seeds, { limit: 80, locationName, languageName }, clientId
    );

    // Persist
    const report = await prisma.researchReport.create({
      data: {
        clientId: clientId ?? null,
        domain: seeds.slice(0, 3).join(" / "),
        type: "keywords",
        seeds,
        country,
        language,
        data: { ideas, questions } as unknown as Parameters<typeof prisma.researchReport.create>[0]["data"]["data"],
        triggeredBy: "agent",
      },
    });

    // Log
    await prisma.jobLog.create({
      data: { jobName: "agent-api:research", status: "success", attempts: 1 },
    });

    return NextResponse.json({
      reportId: report.id,
      ideasCount: ideas.length,
      questionsCount: questions.length,
      createdAt: report.createdAt.toISOString(),
    }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

export const POST = withAgentAuth(handlePost);
