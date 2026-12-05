export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

const schema = z.object({
  agent: z.string().min(1).max(100),
  leaseMinutes: z.number().int().min(1).max(1440).default(120),
});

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

  const { agent, leaseMinutes } = parsed.data;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + leaseMinutes * 60 * 1000);

  // Atomic claim: only claim if READY, approved, and not claimed (or claim expired)
  const result = await prisma.planTask.updateMany({
    where: {
      id: taskId,
      status: "READY",
      approvedAt: { not: null },
      OR: [
        { claimedBy: null },
        { claimExpiresAt: { lt: now } },
      ],
    },
    data: {
      status: "RUNNING",
      claimedBy: agent,
      claimedAt: now,
      claimExpiresAt: expiresAt,
      statusChangedBy: agent,
      statusChangedAt: now,
    },
  });

  if (result.count === 1) {
    const task = await prisma.planTask.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        status: true,
        claimedBy: true,
        claimedAt: true,
        claimExpiresAt: true,
      },
    });
    return NextResponse.json(task);
  }

  // Check if already claimed by this agent with active lease
  const existing = await prisma.planTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      status: true,
      claimedBy: true,
      claimedAt: true,
      claimExpiresAt: true,
      approvedAt: true,
    },
  });

  if (!existing) {
    return NextResponse.json({ error: "Action not found" }, { status: 404 });
  }

  // Idempotent: same agent, active lease → 200
  if (
    existing.claimedBy === agent &&
    existing.claimExpiresAt &&
    existing.claimExpiresAt > now
  ) {
    return NextResponse.json({
      id: existing.id,
      status: existing.status,
      claimedBy: existing.claimedBy,
      claimedAt: existing.claimedAt?.toISOString() ?? null,
      claimExpiresAt: existing.claimExpiresAt?.toISOString() ?? null,
    });
  }

  // Not approved
  if (!existing.approvedAt) {
    return NextResponse.json(
      { error: "NOT_APPROVED", message: "Action must be approved before claiming" },
      { status: 409 }
    );
  }

  // Claimed by another agent
  if (existing.claimedBy && existing.claimedBy !== agent) {
    return NextResponse.json(
      {
        error: "ALREADY_CLAIMED",
        message: `Claimed by "${existing.claimedBy}" until ${existing.claimExpiresAt?.toISOString()}`,
        claimedBy: existing.claimedBy,
      },
      { status: 409 }
    );
  }

  // Not in READY status
  return NextResponse.json(
    {
      error: "NOT_READY",
      message: `Action is in status "${existing.status}", expected READY`,
      currentStatus: existing.status,
    },
    { status: 409 }
  );
}

export const POST = withAgentAuth(handler);
