export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

async function handleGet(
  _req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const clientId = params.id;

  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true },
  });
  if (!client) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const reports = await prisma.researchReport.findMany({
    where: { clientId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      domain: true,
      type: true,
      seeds: true,
      country: true,
      language: true,
      data: true,
      apiCost: true,
      claudeCost: true,
      triggeredBy: true,
      createdAt: true,
    },
  });

  return NextResponse.json({
    reports: reports.map((r) => ({
      ...r,
      apiCost: Number(r.apiCost),
      claudeCost: Number(r.claudeCost),
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

export const GET = withAgentAuth(handleGet);
