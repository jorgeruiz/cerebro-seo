export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

// ─── GET /api/agent/v1/approvals?since=ISO ──────────────────────────────────
// Returns plans and their approved actions since the given timestamp.

async function handleGet(req: NextRequest, _ctx: { params: Record<string, string> }) {
  const sinceParam = req.nextUrl.searchParams.get("since");

  let since: Date;
  if (sinceParam) {
    since = new Date(sinceParam);
    if (isNaN(since.getTime())) {
      return NextResponse.json(
        { error: "Invalid 'since' parameter. Use ISO 8601 format." },
        { status: 400 }
      );
    }
  } else {
    // Default: last 24 hours
    since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  }

  // Find tasks approved since the given time
  const approvedTasks = await prisma.planTask.findMany({
    where: {
      approvedAt: { gte: since },
    },
    select: {
      id: true,
      planId: true,
      title: true,
      actionType: true,
      category: true,
      approvedBy: true,
      approvedAt: true,
      plan: {
        select: {
          clientId: true,
          month: true,
          approvedBy: true,
          approvedAt: true,
        },
      },
    },
    orderBy: { approvedAt: "desc" },
  });

  // Group by plan
  const planMap = new Map<
    string,
    {
      planId: string;
      clientId: string;
      month: string;
      planApprovedBy: string | null;
      planApprovedAt: string | null;
      actions: Array<{
        id: string;
        title: string;
        type: string | null;
        category: string;
        approvedBy: string | null;
        approvedAt: string | null;
      }>;
    }
  >();

  for (const t of approvedTasks) {
    let entry = planMap.get(t.planId);
    if (!entry) {
      entry = {
        planId: t.planId,
        clientId: t.plan.clientId,
        month: t.plan.month,
        planApprovedBy: t.plan.approvedBy ?? null,
        planApprovedAt: t.plan.approvedAt?.toISOString() ?? null,
        actions: [],
      };
      planMap.set(t.planId, entry);
    }
    entry.actions.push({
      id: t.id,
      title: t.title,
      type: t.actionType,
      category: t.category,
      approvedBy: t.approvedBy ?? null,
      approvedAt: t.approvedAt?.toISOString() ?? null,
    });
  }

  return NextResponse.json({
    since: since.toISOString(),
    approvals: Array.from(planMap.values()),
  });
}

export const GET = withAgentAuth(handleGet);
