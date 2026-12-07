/**
 * POST /api/admin/reset-plan-approval?planId=xxx&secret=ADMIN_SECRET
 *
 * Resets a plan's approval state for testing:
 * - Plan: status → PLANNING, clear approvedBy/approvedAt
 * - Pending tasks: clear approvedBy/approvedAt, status → WAITING_HUMAN,
 *   clear dispatchedAt/notionTaskId/notionTaskUrl, set waitingReason=approval
 * - Done/Voided tasks: untouched
 *
 * Protected by ADMIN_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

const ADMIN_SECRET = process.env.ADMIN_SECRET ?? "";

export async function POST(req: NextRequest) {
  const url = req.nextUrl;
  const planId = url.searchParams.get("planId");
  const secret = url.searchParams.get("secret");

  if (!ADMIN_SECRET || secret !== ADMIN_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!planId) {
    return NextResponse.json({ error: "planId required" }, { status: 400 });
  }

  const plan = await prisma.monthlyPlan.findUnique({
    where: { id: planId },
    select: {
      id: true,
      status: true,
      approvedBy: true,
      tasks: {
        select: { id: true, status: true, approvedBy: true, requiresApproval: true },
      },
    },
  });

  if (!plan) {
    return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  }

  // Reset plan to PLANNING
  await prisma.monthlyPlan.update({
    where: { id: planId },
    data: {
      status: "PLANNING",
      approvedBy: null,
      approvedAt: null,
    },
  });

  // Reset pending tasks (not DONE, not VOIDED)
  const pendingTasks = plan.tasks.filter(
    (t) => t.status !== "DONE" && t.status !== "VOIDED"
  );

  let resetCount = 0;
  for (const task of pendingTasks) {
    await prisma.planTask.update({
      where: { id: task.id },
      data: {
        status: task.requiresApproval ? "WAITING_HUMAN" : "READY",
        waitingReason: task.requiresApproval ? "approval" : null,
        approvedBy: null,
        approvedAt: null,
        dispatchedAt: null,
        notionTaskId: null,
        notionTaskUrl: null,
        claimedBy: null,
        claimedAt: null,
        claimExpiresAt: null,
        lastNotifiedAt: null,
        statusChangedBy: "admin-reset",
        statusChangedAt: new Date(),
      },
    });
    resetCount++;
  }

  return NextResponse.json({
    ok: true,
    planId,
    previousStatus: plan.status,
    previousApprovedBy: plan.approvedBy,
    tasksReset: resetCount,
    tasksDoneKept: plan.tasks.length - resetCount,
  });
}
