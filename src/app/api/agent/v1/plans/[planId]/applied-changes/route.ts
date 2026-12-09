export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

/**
 * GET /api/agent/v1/plans/{planId}/applied-changes?class=simple
 *
 * Lists applied changes from completed actions.
 * ?class=simple filters to only simple (no-approval) changes.
 */
async function handler(
  req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const planId = params.planId;
  const classFilter = req.nextUrl.searchParams.get("class");

  const tasks = await prisma.planTask.findMany({
    where: {
      planId,
      status: "DONE",
      NOT: { appliedChanges: { equals: Prisma.DbNull } },
    },
    select: {
      id: true,
      title: true,
      actionType: true,
      approvalClass: true,
      appliedChanges: true,
    },
  });

  type AppliedChange = {
    kind: string;
    changeId?: string;
    url: string;
    approvalClass: string;
    approvalSource: string;
    appliedAt: string;
    revertUrl?: string;
  };

  const allChanges: Array<AppliedChange & { taskId: string; taskTitle: string }> = [];

  for (const task of tasks) {
    const changes = task.appliedChanges as AppliedChange[] | null;
    if (!Array.isArray(changes)) continue;

    for (const c of changes) {
      if (classFilter && c.approvalClass !== classFilter) continue;
      allChanges.push({
        ...c,
        taskId: task.id,
        taskTitle: task.title,
      });
    }
  }

  return NextResponse.json({
    planId,
    filter: classFilter,
    changes: allChanges,
    count: allChanges.length,
  });
}

export const GET = withAgentAuth(handler);
