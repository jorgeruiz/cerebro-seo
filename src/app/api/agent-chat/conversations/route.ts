/**
 * POST /api/agent-chat/conversations — create a new agent chat conversation.
 * REST (not tRPC) because the messages endpoint uses SSE streaming.
 */

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { UserRole } from "@prisma/client";
import { resolveAgentSite } from "@/lib/site-platform";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = (await req.json()) as { client_id?: string; task_id?: string };
  const { client_id: clientId, task_id: taskId } = body;

  if (!clientId) {
    return NextResponse.json(
      { error: "client_id es obligatorio" },
      { status: 400 },
    );
  }

  // Load client
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: {
      id: true,
      cerebroClientId: true,
      name: true,
      domain: true,
    },
  });

  if (!client) {
    return NextResponse.json(
      { error: "Cliente no encontrado" },
      { status: 404 },
    );
  }

  // EDITOR access check
  if (session.user.role !== UserRole.ADMIN) {
    const hasAccess = await prisma.clientUser.findFirst({
      where: {
        clientId,
        email: session.user.email!,
      },
    });
    if (!hasAccess) {
      return NextResponse.json(
        { error: "Sin acceso a este cliente" },
        { status: 403 },
      );
    }
  }

  // Resolve site and mode
  const resolved = await resolveAgentSite(clientId);
  const mode = resolved?.mode ?? "advisor";

  if (!client.cerebroClientId && mode === "changes") {
    return NextResponse.json(
      { error: "Cliente sin ID de Notion (cerebroClientId)" },
      { status: 400 },
    );
  }

  // Find active plan (optional link)
  const activePlan = await prisma.monthlyPlan.findFirst({
    where: { clientId, status: { notIn: ["ARCHIVED"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  // Build initial context from task if provided
  let initialContext: string | null = null;
  if (taskId) {
    const task = await prisma.planTask.findUnique({
      where: { id: taskId },
      select: { title: true, objective: true, actionType: true, targetUrl: true, targetKeyword: true },
    });
    if (task) {
      initialContext = `Tarea: ${task.title}\nTipo: ${task.actionType ?? "general"}\n${task.objective ?? ""}${task.targetUrl ? `\nURL: ${task.targetUrl}` : ""}${task.targetKeyword ? `\nKeyword: ${task.targetKeyword}` : ""}`;
    }
  }

  const conv = await prisma.agentConversation.create({
    data: {
      clientId: client.id,
      notionClientId: client.cerebroClientId ?? "",
      planId: activePlan?.id ?? null,
      userId: session.user.id,
      mode,
      status: "OPEN",
    },
  });

  return NextResponse.json(
    {
      id: conv.id,
      client_id: conv.clientId,
      mode,
      status: conv.status,
      initial_context: initialContext,
      created_at: conv.createdAt.toISOString(),
    },
    { status: 201 },
  );
}
