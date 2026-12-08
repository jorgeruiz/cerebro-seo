export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { PlanTaskStatus } from "@prisma/client";
import { reassignTask } from "@/lib/plan/reassign";

const patchSchema = z.object({
  status: z.enum(["pending", "in_progress", "blocked", "waiting_approval", "done", "skipped"]).optional(),
  assignee: z.enum(["ejecutor", "felix"]).optional(),
  note: z.string().max(2000).optional(),
  url: z.string().url().max(500).optional(),
  steps: z.array(z.string().max(1000)).max(20).optional(),
}).strict();

const STATUS_MAP: Record<string, PlanTaskStatus> = {
  pending: "READY",
  in_progress: "RUNNING",
  blocked: "BLOCKED",
  waiting_approval: "WAITING_HUMAN",
  done: "DONE",
  skipped: "VOIDED",
};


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

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    // Check for unrecognized keys
    const issues = parsed.error.issues;
    const unrecognized = issues
      .filter((i) => i.code === "unrecognized_keys")
      .flatMap((i) => (i as z.ZodIssue & { keys: string[] }).keys ?? []);

    if (unrecognized.length > 0) {
      return NextResponse.json(
        { error: "Unrecognized fields", unknownFields: unrecognized },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: "Validation failed", details: fieldErrors },
      { status: 400 }
    );
  }

  const { status, assignee, note, url, steps } = parsed.data;

  // Must have at least status or assignee
  if (!status && !assignee) {
    return NextResponse.json(
      { error: "At least status or assignee is required" },
      { status: 400 }
    );
  }

  // blocked and skipped require a note
  if ((status === "blocked" || status === "skipped") && !note) {
    return NextResponse.json(
      { error: `Status "${status}" requires a note` },
      { status: 400 }
    );
  }

  // Handle reassignment first if requested
  let reassignResult = null;
  if (assignee) {
    reassignResult = await reassignTask({
      taskId,
      newAssignee: assignee,
      changedBy: "agent",
    });

    if (!reassignResult.ok) {
      const statusCode = reassignResult.errorCode === "TASK_NOT_FOUND" ? 404 :
                         reassignResult.errorCode === "TASK_CLAIMED" ? 409 : 409;
      return NextResponse.json(
        { error: reassignResult.errorCode ?? "REASSIGN_FAILED", message: reassignResult.error },
        { status: statusCode }
      );
    }
  }

  // If no status change requested, return the reassignment result
  if (!status) {
    const task = await prisma.planTask.findUnique({
      where: { id: taskId },
      select: {
        id: true, status: true, assignee: true, resultUrls: true,
        statusNote: true, statusChangedBy: true, statusChangedAt: true,
        completedAt: true, agentSteps: true, reassignedBy: true,
        reassignedAt: true, notionTaskUrl: true,
      },
    });

    if (!task) {
      return NextResponse.json({ error: "Action not found" }, { status: 404 });
    }

    return NextResponse.json({
      id: task.id,
      status: Object.entries(STATUS_MAP).find(([, v]) => v === task.status)?.[0] ?? task.status.toLowerCase(),
      assignee: task.assignee ?? "ejecutor",
      resultUrls: task.resultUrls,
      note: task.statusNote,
      reassignedBy: task.reassignedBy,
      reassignedAt: task.reassignedAt?.toISOString() ?? null,
      notionTaskUrl: task.notionTaskUrl,
    });
  }

  // Verify task exists for status change
  const task = await prisma.planTask.findUnique({
    where: { id: taskId },
    select: { id: true, status: true, resultUrls: true, planId: true, approvedAt: true, claimedBy: true, claimExpiresAt: true, statusNote: true },
  });
  if (!task) {
    return NextResponse.json({ error: "Action not found" }, { status: 404 });
  }

  // Block unapproved actions from being moved to in_progress or done
  if ((status === "in_progress" || status === "done") && !task.approvedAt) {
    return NextResponse.json(
      { error: "NOT_APPROVED", message: "Action must be approved before it can be progressed" },
      { status: 409 }
    );
  }

  const newStatus = STATUS_MAP[status];
  const resultUrls = url ? [...task.resultUrls, url] : task.resultUrls;
  const now = new Date();

  // Only update statusNote if note was explicitly provided
  const noteUpdate = note !== undefined ? { statusNote: note } : {};

  const updated = await prisma.planTask.update({
    where: { id: taskId },
    data: {
      status: newStatus,
      resultUrls,
      ...noteUpdate,
      statusChangedBy: "agent",
      statusChangedAt: now,
      ...(status === "blocked" && { blockedReason: note }),
      ...(status === "skipped" && { voidReason: note }),
      ...(status === "done" && { completedAt: now, completedById: "agent" }),
      ...(steps && { agentSteps: steps }),
    },
    select: {
      id: true,
      status: true,
      assignee: true,
      resultUrls: true,
      statusNote: true,
      statusChangedBy: true,
      statusChangedAt: true,
      completedAt: true,
      agentSteps: true,
      reassignedBy: true,
      reassignedAt: true,
      notionTaskUrl: true,
    },
  });

  // Auto-complete plan if all actions are closed
  if (status === "done" || status === "skipped") {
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
  }

  return NextResponse.json({
    id: updated.id,
    status,
    assignee: updated.assignee ?? "ejecutor",
    resultUrls: updated.resultUrls,
    note: updated.statusNote,
    changedBy: updated.statusChangedBy,
    changedAt: updated.statusChangedAt?.toISOString() ?? null,
    completedAt: updated.completedAt?.toISOString() ?? null,
    steps: updated.agentSteps ?? null,
    reassignedBy: updated.reassignedBy,
    reassignedAt: updated.reassignedAt?.toISOString() ?? null,
    notionTaskUrl: updated.notionTaskUrl,
  });
}

export const PATCH = withAgentAuth(handler);
