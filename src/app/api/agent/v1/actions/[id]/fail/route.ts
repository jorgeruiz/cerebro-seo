export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAgentAuth } from "@/lib/agent-auth";
import { notifyTeam } from "@/lib/notify";

const MAX_ATTEMPTS = Number(process.env.MAX_TASK_ATTEMPTS ?? "2");

const schema = z.object({
  agent: z.string().min(1).max(100),
  reason: z.string().max(2000),
  needsHuman: z.boolean().default(false),
  retryable: z.boolean().default(false),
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

  const { agent, reason, needsHuman, retryable } = parsed.data;
  const now = new Date();

  const task = await prisma.planTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      status: true,
      title: true,
      claimedBy: true,
      attempts: true,
      planId: true,
      plan: { select: { client: { select: { name: true } } } },
    },
  });

  if (!task) {
    return NextResponse.json({ error: "Action not found" }, { status: 404 });
  }

  if (task.status !== "RUNNING") {
    return NextResponse.json(
      { error: "NOT_RUNNING", message: `Action is "${task.status}", expected RUNNING` },
      { status: 409 }
    );
  }

  if (task.claimedBy !== agent) {
    return NextResponse.json(
      { error: "NOT_CLAIMED_BY_YOU", message: `Claimed by "${task.claimedBy}"` },
      { status: 409 }
    );
  }

  const newAttempts = task.attempts + 1;

  // Retryable and under max attempts → back to READY
  if (retryable && newAttempts < MAX_ATTEMPTS) {
    await prisma.planTask.update({
      where: { id: taskId },
      data: {
        status: "READY",
        claimedBy: null,
        claimedAt: null,
        claimExpiresAt: null,
        attempts: newAttempts,
        failureReason: reason,
        statusChangedBy: agent,
        statusChangedAt: now,
      },
    });

    return NextResponse.json({
      id: taskId,
      status: "ready",
      attempts: newAttempts,
      maxAttempts: MAX_ATTEMPTS,
      retried: true,
    });
  }

  // Terminal failure
  const finalStatus = needsHuman ? "WAITING_HUMAN" : "FAILED";
  await prisma.planTask.update({
    where: { id: taskId },
    data: {
      status: finalStatus,
      claimedBy: null,
      claimedAt: null,
      claimExpiresAt: null,
      attempts: newAttempts,
      failureReason: reason,
      waitingReason: needsHuman ? "review" : null,
      statusChangedBy: agent,
      statusChangedAt: now,
    },
  });

  // Notify Felix (+ copia Jorge) about the failure
  await notifyTeam({
    to: ["felix", "jorge"],
    title: `Acción fallida: ${task.title}`,
    body: `${task.plan.client.name}: "${task.title}" falló después de ${newAttempts} intento(s). Razón: ${reason}`,
    url: `${process.env.NEXTAUTH_URL ?? ""}/clientes/${task.planId}/plan-mensual`,
    dedupeKey: `task-fail:${taskId}:${newAttempts}`,
  }).catch(() => {}); // best effort

  return NextResponse.json({
    id: taskId,
    status: finalStatus === "WAITING_HUMAN" ? "waiting_approval" : "failed",
    attempts: newAttempts,
    maxAttempts: MAX_ATTEMPTS,
    retried: false,
    needsHuman,
  });
}

export const POST = withAgentAuth(handler);
