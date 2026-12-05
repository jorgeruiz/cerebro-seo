export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

const schema = z.object({
  agent: z.string().min(1).max(100),
  note: z.string().max(2000).optional(),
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

  const { agent, note } = parsed.data;
  const now = new Date();

  const result = await prisma.planTask.updateMany({
    where: {
      id: taskId,
      status: "RUNNING",
      claimedBy: agent,
    },
    data: {
      status: "READY",
      claimedBy: null,
      claimedAt: null,
      claimExpiresAt: null,
      statusNote: note ?? null,
      statusChangedBy: agent,
      statusChangedAt: now,
    },
  });

  if (result.count === 0) {
    return NextResponse.json(
      { error: "NOT_RUNNING_OR_NOT_CLAIMED", message: "Action not RUNNING or not claimed by this agent" },
      { status: 409 }
    );
  }

  return NextResponse.json({
    id: taskId,
    status: "ready",
    released: true,
  });
}

export const POST = withAgentAuth(handler);
