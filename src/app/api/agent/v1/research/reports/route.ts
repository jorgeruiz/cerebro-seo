export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

async function handleGet(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get("clientId");
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") ?? 20), 100);

  const reports = await prisma.researchReport.findMany({
    where: clientId ? { clientId } : {},
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      clientId: true,
      domain: true,
      type: true,
      seeds: true,
      country: true,
      language: true,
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
