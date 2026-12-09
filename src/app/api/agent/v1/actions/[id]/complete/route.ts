export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

const changeSchema = z.object({
  kind: z.enum(["wp", "git"]),
  changeId: z.string().max(200).optional(),
  commitSha: z.string().max(100).optional(),
  prUrl: z.string().url().max(500).optional(),
  url: z.string().max(500),
  approvalClass: z.enum(["simple", "approval"]),
  approvalSource: z.enum(["plan", "notion"]),
  appliedAt: z.string(),
  revertUrl: z.string().max(500).optional(),
}).strict();

const schema = z.object({
  agent: z.string().min(1).max(100),
  url: z.string().url().max(500).optional(),
  note: z.string().max(2000).optional(),
  bitacoraUrl: z.string().url().max(500).optional(),
  prUrl: z.string().url().max(500).optional(),
  changes: z.array(changeSchema).max(50).optional(),
}).strict();

async function handler(
  req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const taskId = params.id;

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

  const { agent, url, note, bitacoraUrl, prUrl, changes } = parsed.data;
  const now = new Date();

  // Check current state
  const task = await prisma.planTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      status: true,
      claimedBy: true,
      resultUrls: true,
      completedById: true,
      planId: true,
    },
  });

  if (!task) {
    return NextResponse.json({ error: "Action not found" }, { status: 404 });
  }

  // Idempotent: already DONE by same agent
  if (task.status === "DONE" && task.completedById === agent) {
    return NextResponse.json({
      id: task.id,
      status: "done",
      resultUrls: task.resultUrls,
      alreadyCompleted: true,
    });
  }

  if (task.status !== "RUNNING") {
    return NextResponse.json(
      { error: "NOT_RUNNING", message: `Action is "${task.status}", expected RUNNING` },
      { status: 409 }
    );
  }

  if (task.claimedBy !== agent) {
    return NextResponse.json(
      { error: "NOT_CLAIMED_BY_YOU", message: `Claimed by "${task.claimedBy}"` },
      { status: 409 }
    );
  }

  // Build resultUrls without duplicates
  const newUrls = [url, bitacoraUrl, prUrl].filter(
    (u): u is string => !!u && !task.resultUrls.includes(u)
  );
  const resultUrls = [...task.resultUrls, ...newUrls];

  const updated = await prisma.planTask.update({
    where: { id: taskId },
    data: {
      status: "DONE",
      resultUrls,
      completedAt: now,
      completedById: agent,
      statusNote: note ?? null,
      statusChangedBy: agent,
      statusChangedAt: now,
      ...(changes && { appliedChanges: changes }),
    },
    select: {
      id: true,
      status: true,
      resultUrls: true,
      completedAt: true,
    },
  });

  // Auto-complete plan if all actions are closed
  const plan = await prisma.monthlyPlan.findUnique({
    where: { id: task.planId },
    select: {
      id: true,
      status: true,
      source: true,
      tasks: { select: { status: true } },
    },
  });
  if (plan && plan.source === "agent") {
    const allClosed = plan.tasks.every(
      (t) => t.status === "DONE" || t.status === "VOIDED"
    );
    if (allClosed && plan.status !== "PUBLISHED") {
      await prisma.monthlyPlan.update({
        where: { id: plan.id },
        data: { status: "PUBLISHED", completedAt: now },
      });
    }
  }

  return NextResponse.json({
    id: updated.id,
    status: "done",
    resultUrls: updated.resultUrls,
    completedAt: updated.completedAt?.toISOString() ?? null,
  });
}

export const POST = withAgentAuth(handler);
