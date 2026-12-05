export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

const schema = z.object({
  agent: z.string().min(1).max(100),
  extendMinutes: z.number().int().min(1).max(1440).default(120),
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

  const { agent, extendMinutes } = parsed.data;
  const now = new Date();
  const newExpiry = new Date(now.getTime() + extendMinutes * 60 * 1000);

  const result = await prisma.planTask.updateMany({
    where: {
      id: taskId,
      status: "RUNNING",
      claimedBy: agent,
    },
    data: {
      claimExpiresAt: newExpiry,
    },
  });

  if (result.count === 0) {
    return NextResponse.json(
      { error: "NOT_CLAIMED", message: "Action not claimed by this agent or not RUNNING" },
      { status: 409 }
    );
  }

  return NextResponse.json({
    id: taskId,
    claimExpiresAt: newExpiry.toISOString(),
  });
}

export const POST = withAgentAuth(handler);
