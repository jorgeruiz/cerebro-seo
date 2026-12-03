export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";

async function handleGet(
  _req: NextRequest,
  { params }: { params: Record<string, string> }
) {
  const report = await prisma.researchReport.findUnique({
    where: { id: params.id },
  });

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  return NextResponse.json({
    ...report,
    apiCost: Number(report.apiCost),
    claudeCost: Number(report.claudeCost),
    createdAt: report.createdAt.toISOString(),
  });
}

export const GET = withAgentAuth(handleGet);
