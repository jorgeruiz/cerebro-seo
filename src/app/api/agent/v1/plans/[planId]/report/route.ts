export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { calculatePlanProgress } from "@/lib/plan/progress";

const schema = z.object({
  kind: z.enum(["preliminary", "final"]),
  url: z.string().url().max(500).optional(),
}).strict();

async function handler(
  req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const planId = params.planId;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { kind, url } = parsed.data;

  const plan = await prisma.monthlyPlan.findUnique({
    where: { id: planId },
    select: {
      id: true,
      preliminaryReportAt: true,
      finalReportSentAt: true,
      tasks: { select: { status: true, assignee: true } },
    },
  });

  if (!plan) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  }

  const now = new Date();

  if (kind === "final") {
    // Final report: only allowed when plan is complete
    const progress = calculatePlanProgress(plan.tasks);
    if (!progress.isComplete) {
      return NextResponse.json(
        { error: "PLAN_INCOMPLETE", message: `Plan is ${progress.percent}% complete (${progress.closed}/${progress.total})` },
        { status: 409 }
      );
    }

    // Idempotent: only save once
    if (plan.finalReportSentAt) {
      return NextResponse.json({
        planId,
        kind: "final",
        sentAt: plan.finalReportSentAt.toISOString(),
        alreadySent: true,
      });
    }

    await prisma.monthlyPlan.update({
      where: { id: planId },
      data: { finalReportSentAt: now, ...(url ? { prUrl: url } : {}) },
    });

    return NextResponse.json({
      planId,
      kind: "final",
      sentAt: now.toISOString(),
      alreadySent: false,
    });
  }

  // Preliminary report
  await prisma.monthlyPlan.update({
    where: { id: planId },
    data: { preliminaryReportAt: now },
  });

  return NextResponse.json({
    planId,
    kind: "preliminary",
    sentAt: now.toISOString(),
  });
}

export const POST = withAgentAuth(handler);
