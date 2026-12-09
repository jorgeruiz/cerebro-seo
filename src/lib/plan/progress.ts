/**
 * Plan progress calculation — single source of truth.
 * Used by API routes and AgentPlanView. No duplicates.
 */

export interface TaskStatusSummary {
  status: string;
  assignee: string | null;
}

export interface PlanProgress {
  total: number;
  closed: number;
  percent: number;
  done: number;
  voided: number;
  blocked: number;
  failed: number;
  running: number;
  waitingApproval: number;
  ready: number;
  progressByAssignee: {
    ejecutor: { total: number; closed: number; percent: number };
    felix: { total: number; closed: number; percent: number };
  };
  isComplete: boolean;
}

/**
 * Calcula progreso del plan.
 * closed = DONE + VOIDED. BLOCKED y FAILED no cuentan como cerrados.
 */
export function calculatePlanProgress(tasks: TaskStatusSummary[]): PlanProgress {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === "DONE").length;
  const voided = tasks.filter((t) => t.status === "VOIDED").length;
  const closed = done + voided;
  const blocked = tasks.filter((t) => t.status === "BLOCKED").length;
  const failed = tasks.filter((t) => t.status === "FAILED").length;
  const running = tasks.filter((t) => t.status === "RUNNING").length;
  const waitingApproval = tasks.filter((t) => t.status === "WAITING_HUMAN").length;
  const ready = tasks.filter((t) => t.status === "READY").length;
  const percent = total > 0 ? Math.round((closed / total) * 100) : 0;

  const ejecutorTasks = tasks.filter((t) => (t.assignee ?? "ejecutor") === "ejecutor");
  const felixTasks = tasks.filter((t) => t.assignee === "felix");

  const ejecutorClosed = ejecutorTasks.filter((t) => t.status === "DONE" || t.status === "VOIDED").length;
  const felixClosed = felixTasks.filter((t) => t.status === "DONE" || t.status === "VOIDED").length;

  return {
    total,
    closed,
    percent,
    done,
    voided,
    blocked,
    failed,
    running,
    waitingApproval,
    ready,
    progressByAssignee: {
      ejecutor: {
        total: ejecutorTasks.length,
        closed: ejecutorClosed,
        percent: ejecutorTasks.length > 0 ? Math.round((ejecutorClosed / ejecutorTasks.length) * 100) : 0,
      },
      felix: {
        total: felixTasks.length,
        closed: felixClosed,
        percent: felixTasks.length > 0 ? Math.round((felixClosed / felixTasks.length) * 100) : 0,
      },
    },
    isComplete: total > 0 && closed === total,
  };
}
